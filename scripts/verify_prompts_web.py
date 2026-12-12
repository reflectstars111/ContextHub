"""Browser acceptance for prompt creation, reuse, versioning and extraction."""
import os
import json
import re
from pathlib import Path
import sys
import tempfile

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT))
from contexthub.package import build_package
from scripts.verify_web import service, upload, CONVERSATION, CONTENT
from scripts.verify_versions_web import api, preview, save, version_ids
from playwright.sync_api import sync_playwright, expect


def main():
    errors = []
    template = '请审查 {{语言}} 代码，使用 {{语言}} 给出修改示例。\n\n{{代码}}'
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        root = Path(temp)
        browser = playwright.chromium.launch(channel=os.getenv('CHROME_CHANNEL'))
        with service(root / 'hub') as (_, url):
            page = browser.new_page(permissions=['clipboard-read', 'clipboard-write'])
            page.set_default_timeout(12000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(url + '/?view=prompts')
            expect(page.locator('.starter-card')).to_have_count(3)
            for width in (320, 390, 768, 1280):
                page.set_viewport_size({'width': width, 'height': 800})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.click('[data-starter="review"]')
            expect(page.locator('#auth-dialog')).to_be_visible()
            page.click('#register-tab')
            page.fill('#username', 'alice')
            page.fill('#password', 'synthetic-password-123')
            page.click('#auth-submit')
            expect(page.locator('#prompt-title')).to_have_value('审查代码变更')
            expect(page.locator('#prompt-content')).to_have_value(re.compile('.*审查.*'))
            page.click('[data-close="prompt-dialog"]')
            page.click('[data-view="library"]')
            expect(page.locator('#package-count')).to_have_text('0')
            page.click('#new-prompt-home')
            page.click('[data-example="review"]')
            expect(page.locator('#prompt-content')).to_have_value(re.compile('.*审查.*'))
            page.fill('#prompt-title', '审查代码变更')
            page.fill('#prompt-description', '检查提交前的改动并给出修复示例')
            page.fill('#prompt-content', template)
            page.fill('#prompt-tags', '审查,开发')
            page.click('#create-prompt')
            expect(page.locator('#repository-visibility')).to_have_text('私有')
            ident, first = version_ids(page)
            path = '/api/packages/' + ident
            inputs = page.locator('.prompt-variables textarea')
            expect(inputs).to_have_count(2)
            assert page.locator('.prompt-preview').bounding_box()['x'] > inputs.first.bounding_box()['x']
            inputs.first.fill('Python')
            expect(page.locator('#copy-prompt')).to_be_disabled()
            value = 'print("<script>$& {{语言}}</script>")'
            inputs.last.fill(value)
            page.click('#copy-prompt')
            expect(page.locator('#prompt-workbench')).to_contain_text('已复制到剪贴板')
            assert page.evaluate('navigator.clipboard.readText()').replace('\r\n', '\n') == template.replace('{{语言}}', 'Python').replace('{{代码}}', value)
            assert value not in str(api(page, url, path))
            assert not page.locator('.prompt-output script').count()
            compare = page.locator('#prompt-workbench').get_by_text('对比模型', exact=True)
            compare.click()
            page.fill('#eval-required', 'code')
            page.check('#eval-json')
            for i, model in enumerate(('Alpha', 'Beta')):
                side = page.locator('.eval-side').nth(i)
                side.locator('input').fill(model)
                side.locator('textarea').fill('{"code": 42}' if i == 0 else 'plain')
            expect(page.locator('#eval-summary')).to_contain_text('模型 A')
            with page.expect_download() as saved:
                page.click('#eval-save')
            report = json.loads(saved.value.path().read_bytes())
            assert report['version_id'] == first and report['results'][0]['passed'] == 2
            assert value in report['input']
            with page.expect_download() as exported:
                page.click('#eval-task')
            assert 'results' not in json.loads(exported.value.path().read_bytes())
            report['results'][0]['passed'] = 0
            imported = root / 'result.json'
            imported.write_text(json.dumps(report), encoding='utf8')
            page.once('dialog', lambda dialog: dialog.accept())
            page.locator('#eval-file').set_input_files(imported)
            expect(page.locator('#eval-status')).to_contain_text('重新计算')
            expect(page.locator('.eval-result').first).to_contain_text('2/2')
            report['version_id'] = 'wrong'
            imported.write_text(json.dumps(report), encoding='utf8')
            page.locator('#eval-file').set_input_files(imported)
            expect(page.locator('#eval-status')).to_contain_text('同一版本')
            page.set_viewport_size({'width': 320, 'height': 820})
            assert page.locator('#evaluation-dialog').evaluate('el => el.scrollWidth <= el.clientWidth')
            page.keyboard.press('Escape')
            for width in (1280, 390, 320):
                page.set_viewport_size({'width': width, 'height': 820})
                if os.getenv('PROMPT_SCREENSHOTS'):
                    page.screenshot(path=os.path.join(os.environ['PROMPT_SCREENSHOTS'], f'reader-{width}.png'), full_page=True)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
            page.set_viewport_size({'width': 1280, 'height': 820})
            page.click('#edit-package')
            page.fill('#draft-prompt-content', '第二版 {{代码}}')
            page.fill('#draft-prompt-tags', '测试')
            page.click('#save-private-draft')
            expect(page.locator('#draft-autosave-status')).to_contain_text('草稿已保存')
            page.reload()
            page.click('#restore-draft')
            expect(page.locator('#draft-prompt-content')).to_have_value('第二版 {{代码}}')
            preview(page, '简化变量')
            expect(page.locator('#draft-comparison del').first).to_be_visible()
            expect(page.locator('#draft-comparison ins').first).to_be_visible()
            assert page.locator('#draft-comparison .diff-message .diff-before pre').first.text_content() == template
            save(page, 2)
            page.select_option('#version-select', first)
            expect(page.locator('#version-position')).to_have_text('历史版本')
            page.click('#restore-prompt')
            expect(page.locator('#draft-prompt-content')).to_have_value(template)
            preview(page, '恢复第一版')
            save(page, 3)
            page.click('#edit-package')
            page.fill('#draft-prompt-content', '需要保留的未发布内容')
            page.click('#save-private-draft')
            expect(page.locator('#draft-autosave-status')).to_contain_text('草稿已保存')
            page.click('#reader-back')
            page.click('.prompt-card .card-title')
            page.select_option('#version-select', first)
            page.click('#restore-prompt')
            expect(page.locator('#status')).to_contain_text('已有私有草稿')
            page.click('#restore-draft')
            expect(page.locator('#draft-prompt-content')).to_have_value('需要保留的未发布内容')
            page.once('dialog', lambda dialog: dialog.accept())
            page.click('#discard-draft')
            expect(page.locator('#draft-panel')).not_to_be_visible()
            page.click('#compare-versions')
            expect(page.locator('#version-comparison')).to_contain_text('第二版')
            page.click('#reader-back')
            expect(page.locator('.prompt-card')).to_have_count(1)
            page.locator('.prompt-card .platform-badge').first.click()
            expect(page.locator('#prompt-tag-filter')).to_be_visible()
            page.fill('#prompt-search', '不存在的关键词')
            page.press('#prompt-search', 'Enter')
            expect(page.locator('#prompt-list')).to_contain_text('没有匹配的提示词')
            page.get_by_text('清空筛选', exact=True).click()
            expect(page.locator('.prompt-card')).to_have_count(1)
            page.click('.prompt-card .prompt-favorite')
            expect(page.locator('.prompt-favorite:visible')).to_have_attribute('aria-pressed', 'true')
            page.select_option('#prompt-scope', 'starred')
            expect(page.locator('.prompt-card')).to_have_count(1)
            page.click('.prompt-card .card-title')
            expect(page.locator('#prompt-star button')).to_have_attribute('aria-pressed', 'true')
            page.click('#prompt-star button')
            expect(page.locator('#prompt-star button')).to_have_attribute('aria-pressed', 'false')
            page.click('#reader-back')
            expect(page.locator('#prompt-list')).to_contain_text('没有匹配的收藏')
            page.select_option('#prompt-sort', 'hot')
            expect(page.locator('#prompt-ranking')).to_be_visible()
            page.get_by_text('清空筛选', exact=True).click()
            page.click('[data-view="library"]')
            pack = root / 'source.contextpack'
            pack.write_bytes(build_package([CONVERSATION], '合成对话'))
            upload(page, pack, 'private')
            page.get_by_text('存为提示词', exact=True).click()
            expect(page.locator('#prompt-content')).to_have_value(CONTENT)
            page.fill('#prompt-title', '提取的消息')
            page.click('#create-prompt')
            expect(page.locator('#prompt-workbench .prompt-output')).to_have_text(CONTENT)
            page.click('#reader-back')
            expect(page.locator('.prompt-card')).to_have_count(2)
            for width in (1280, 390, 320):
                page.set_viewport_size({'width': width, 'height': 820})
                if os.getenv('PROMPT_SCREENSHOTS'):
                    page.screenshot(path=os.path.join(os.environ['PROMPT_SCREENSHOTS'], f'list-{width}.png'), full_page=True)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
            assert not errors, errors
        browser.close()
    print('Prompt browser checks passed')


if __name__ == '__main__':
    main()
