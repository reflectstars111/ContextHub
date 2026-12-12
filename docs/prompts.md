# 提示词仓库开发说明

## 数据和兼容性

提示词包沿用 `.contextpack`，标记为 `library.source.kind = "contexthub_prompt_v1"`。一个仓库只有一段对话和一条 user 消息，不携带代码或检查点。正文存于消息的 content，标签存于对话的 tags。版本说明、私有草稿、权限、Fork、贡献和删除都沿用原仓库机制。试填值不进入这些对象。

首次启动时 Store 为 packages 增加可空的 prompt_meta 列，旧对话保持原样。创建、发布和合并在更新当前版本的同一事务内写入标签及正文前 200 字的摘要。搜索只匹配当前版本，先检查可见性和筛选条件，再限制结果数。升级时同时更新服务端与静态文件。

## Hub 接口

写请求沿用登录会话和 `X-CSRF-Token`，本地连接器模式不提供这些接口。

- `POST /api/prompts` 接受 JSON 对象，返回 201 和仓库详情。title 和 content 必填，长度分别不超过 200 和 100000 个字符。description 最多 2000 个字符。tags 可选，不区分大小写去重校验。visibility 默认 private，亦可显式设为 public。相同所有者、可见性和快照沿用仓库去重行为。
- `GET /api/packages?kind=prompt&mine=1&q=审查&tag=Python` 查询提示词。mine、q 和 tag 可选。列表项的 prompt 包含 tags 和 excerpt，updated_at 来自当前版本。kind=conversation 仅列出普通对话，省略 kind 保留原有的全类型查询。
- `GET /api/packages/{id}?version={version_id}` 读取固定版本，省略 version 得到最新版。发布仍使用原有 draft、preview、versions 接口。恢复旧版时，将旧版标题、说明、标签和正文写入基于最新版本的草稿，保留当前身份信息和编辑记录。保存时核对 base_version、expected_visibility 和 draft_revision。

新建请求示例

```json
{
  "title": "检查边界条件",
  "description": "提交前检查空值和越界行为",
  "content": "请检查以下 {{语言}} 代码的边界条件并列出最小复现用例。\n{{代码}}",
  "tags": ["测试", "审查"]
}
```

## 收藏和热门榜

提示词卡片和详情页都可收藏或取消收藏。登录后选择「我的收藏」查看仍有权访问的仓库。一个账号对同一仓库只计一次，修改版本不清空收藏。页面展示总数，不公开收藏者名单。

- `POST /api/packages/{id}/star` 接收 `{"starred":true}` 或 `{"starred":false}`。重复设置同一状态不会更改计数或刷新收藏时间。
- `GET /api/packages?kind=prompt&starred=1` 只列出本人收藏。可搭配 `sort=stars` 按总收藏数排序，或用 `sort=hot` 查看本周热门。
- 热门榜只显示公开提示词。按最近七天内收藏且仍保留收藏的非作者账号数降序排列，排除零票。相同时先比较总收藏数，再比较最新版本时间。

## 对比两个模型

打开固定版本，填写模板后点「对比模型」。将同一份输入用于两个模型，粘贴回答，添加必须包含、不能出现、JSON 格式等检查项。每一行是一个区分大小写的固定字符串。自动检查只统计满足约束的数量，质量可另给 1–5 分。导出的结果包含输入、原始回答和评分，保存在本地。重新导入时页面检查仓库 ID 和版本 ID，按规则重新计算通过数。文件本身未经签名，导入后请核对输入。

也可以点「导出测试用例」，在安装了 ctx 0.13.0 或更新版本的终端运行以下命令。把 MODEL_A 和 MODEL_B 替换为本机服务已提供的两个模型名。

```bash
ctx eval case.json --model MODEL_A --model MODEL_B --output result.json
```

该命令依次向本机 `127.0.0.1:11434/v1/chat/completions` 发送同一条 user 消息，记录回答及耗时。用 `--port` 选择其他端口。请先确认本机服务如何处理数据，服务自身可能转发请求。命令不安装模型、不接受用例指定的网络地址、不覆盖现有文件。两次均成功后，在原版本的「对比模型」中导入 result.json。切换版本或刷新前请保存结果。

## 验证

在项目根目录运行 `python -m unittest tests.test_prompts -v`。浏览器验收脚本需要可选的 Python Playwright 和 Chromium，运行 `python scripts/verify_prompts_web.py`。使用已安装的 Chrome 时可在 PowerShell 中先设置 `$env:CHROME_CHANNEL = 'chrome'`。脚本使用临时 Hub 和合成内容，验证剪贴板、版本比较、恢复、草稿冲突、筛选、对话提取和移动端布局。
