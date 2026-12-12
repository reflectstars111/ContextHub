"""A prompt is one versioned repository with the same ACLs as a package."""
import copy
import unittest

from contexthub.package import read_package
from contexthub.store import Store
from tests import test_server as helpers


class PromptTests(unittest.TestCase):
    setUp = helpers.ServerTests.setUp
    tearDown = helpers.ServerTests.tearDown
    request = helpers.ServerTests.request
    register = helpers.ServerTests.register
    payload = {'title': '审查', 'description': '提交前检查', 'tags': ['Python', '开发'],
               'content': '请检查 {{代码}}\n保留换行。'}

    def create(self, **changes):
        status, detail = self.request('POST', '/api/prompts', {**self.payload, **changes})
        self.assertEqual(status, 201, detail)
        return detail

    def catalog(self, query='', auth=True):
        status, result = self.request('GET', '/api/packages?kind=prompt' + query, auth=auth)
        self.assertEqual(status, 200, result)
        return result['packages']

    def test_private_catalog_and_matching(self):
        self.assertEqual(self.request('POST', '/api/prompts', self.payload, auth=False)[0], 401)
        self.register()
        self.assertEqual(self.request('POST', '/api/prompts', self.payload,
                                      headers={'X-CSRF-Token': 'invalid'})[0], 403)
        item = self.create()
        self.assertEqual(item['visibility'], 'private')
        self.assertEqual(item['version']['number'], 1)
        self.assertEqual(self.request('POST', '/api/packages', helpers.sample_pack())[0], 201)
        self.assertEqual(len(self.request('GET', '/api/packages?kind=conversation')[1]['packages']), 1)
        for query in ('', '&q=保留换行', '&q=PYTHON', '&q=提交前', '&tag=python&mine=1', '&tag=开发'):
            self.assertEqual([row['id'] for row in self.catalog(query)], [item['id']])
            self.assertEqual(self.catalog(query, auth=False), [])
        self.assertEqual(self.catalog('&tag=py'), [])
        self.register('bob')
        self.assertEqual(self.catalog(), [])
        self.assertEqual(self.request('GET', '/api/packages/' + item['id'])[0], 404)

    def test_invalid_input_never_published(self):
        self.register()
        for invalid in ({'content': ' \n'}, {'title': ' '}, {'content': 1}, {'content': 'x' * 100001},
                        {'tags': ['one', 'ONE']}, {'tags': ['a,b']}, {'tags': ['a' * 33]},
                        {'tags': [str(i) for i in range(13)]}, {'tags': 'abc'}, {'visibility': 'typo'}):
            self.assertEqual(self.request('POST', '/api/prompts', {**self.payload, **invalid})[0], 422)
        self.assertEqual(self.catalog(), [])
        for query in ('kind=bad', 'kind=prompt&kind=conversation', 'mine=abc', 'tag=开发'):
            self.assertEqual(self.request('GET', '/api/packages?' + query)[0], 422)

    def test_revision_fork_download_and_reimport(self):
        self.register()
        item = self.create(visibility='public')
        path = '/api/packages/' + item['id']
        first = item['version']['id']
        conversations = copy.deepcopy(item['conversations'])
        conversations[0]['messages'][0]['content'] = '第二版'
        conversations[0]['tags'] = ['更新']
        payload = {'conversations': conversations, 'message': '修改内容和标签',
                   'base_version': first, 'expected_visibility': 'public'}
        self.assertEqual(self.request('POST', path + '/preview', payload)[0], 200)
        self.assertEqual(self.catalog()[0]['prompt']['tags'], ['Python', '开发'])
        status, second = self.request('POST', path + '/versions', payload)
        self.assertEqual(status, 201, second)
        self.assertEqual(second['version']['parent_id'], first)
        self.assertEqual(self.catalog('&tag=开发'), [])
        self.assertEqual(self.catalog('&q=保留换行'), [])
        self.assertEqual(self.catalog('&tag=更新', auth=False)[0]['prompt']['excerpt'], '第二版')
        self.assertEqual(Store(self.tmp.name).list_packages(kind='prompt')[0]['prompt']['tags'], ['更新'])
        conversations[0]['messages'][0]['content'] = '并发修改'
        self.assertEqual(self.request('POST', path + '/versions', payload)[0], 409)
        blob = self.request('GET', path + '/download?version=' + first)[1]
        self.assertEqual(read_package(blob)['conversations'], item['conversations'])
        self.register('bob')
        self.assertEqual(self.catalog('&mine=1'), [])
        status, fork = self.request('POST', path + '/fork', {'version_id': first})
        self.assertEqual(status, 201, fork)
        self.assertEqual(fork['upstream']['version_id'], first)
        self.assertEqual(self.catalog('&mine=1')[0]['prompt']['tags'], self.payload['tags'])
        self.assertEqual(self.request('DELETE', '/api/packages/' + fork['id'])[0], 200)
        self.assertEqual(self.catalog('&mine=1'), [])
        self.assertEqual(self.request('POST', '/api/packages', blob)[0], 201)
        self.assertEqual(self.catalog('&mine=1')[0]['prompt']['excerpt'], self.payload['content'])

    def test_stars_rank_only_recent_public_non_owner_support(self):
        self.register()
        alice = self.cookie, self.csrf
        item = self.create(visibility='public')
        private = self.create()
        path = '/api/packages/' + item['id']
        star = path + '/star'
        self.assertEqual(self.request('POST', star, {'starred': True}, auth=False)[0], 401)
        self.assertEqual(self.request('POST', star, {'starred': 'true'})[0], 422)
        self.assertEqual(self.request('POST', star, {'starred': True})[1]['stars'], 1)
        self.assertEqual(self.catalog('&sort=hot'), [])
        self.register('bob')
        bob = self.cookie, self.csrf
        self.assertEqual(self.request('POST', '/api/packages/' + private['id'] + '/star', {'starred': True})[0], 404)
        for _ in range(2):
            self.assertEqual(self.request('POST', star, {'starred': True})[1], {'stars': 2, 'starred': True})
        self.assertEqual(self.catalog('&sort=hot', auth=False)[0]['weekly_stars'], 1)
        self.assertFalse(self.catalog('&sort=stars', auth=False)[0]['starred'])
        self.assertTrue(self.request('GET', path)[1]['starred'])
        self.assertEqual(self.catalog('&starred=1')[0]['id'], item['id'])
        self.assertEqual(self.catalog('&starred=1', auth=False), [])
        with self.server.store.db() as db:
            db.execute('UPDATE prompt_stars SET starred_at=0')
        self.assertEqual(self.catalog('&sort=hot'), [])
        self.assertEqual(self.request('POST', star, {'starred': False})[1]['stars'], 1)
        self.assertEqual(self.catalog('&starred=1'), [])
        self.request('POST', star, {'starred': True})
        self.cookie, self.csrf = alice
        self.assertEqual(self.request('POST', path + '/visibility', {
            'visibility': 'private', 'base_version': item['head_version_id']})[0], 200)
        self.cookie, self.csrf = bob
        self.assertEqual(self.catalog('&starred=1'), [])
        self.assertEqual(self.catalog('&sort=hot'), [])

    def test_public_contribution_updates_prompt_catalog(self):
        self.register()
        alice = self.cookie, self.csrf
        original = self.create(visibility='public')
        self.register('bob')
        status, fork = self.request('POST', '/api/packages/' + original['id'] + '/fork', {
            'version_id': original['version']['id'], 'visibility': 'public'})
        self.assertEqual(status, 201, fork)
        source = '/api/packages/' + fork['id']
        conversation = fork['conversations'][0]
        conversation['tags'] = ['审阅']
        conversation['messages'][0]['content'] = '改进的模板 {{代码}}'
        status, changed = self.request('POST', source + '/versions', {
            'base_version': fork['version']['id'], 'message': '补充审阅说明', 'conversations': [conversation]})
        self.assertEqual(status, 201, changed)
        status, proposal = self.request('POST', source + '/contributions', {
            'title': '更新模板', 'source_version_id': changed['version']['id']})
        self.assertEqual(status, 201, proposal)
        self.cookie, self.csrf = alice
        path = '/api/contributions/' + proposal['id']
        status, result = self.request('POST', path + '/check', {'expected_target_version_id': original['version']['id']})
        self.assertEqual(status, 200, result)
        check = result['check']
        status, result = self.request('POST', path + '/merge', {
            'check_id': check['id'], 'candidate_oid': check['candidate_oid']})
        self.assertEqual(status, 200, result)
        self.assertEqual(self.catalog('&mine=1&tag=开发'), [])
        merged = self.catalog('&mine=1&tag=审阅')[0]
        self.assertEqual(merged['id'], original['id'])
        self.assertEqual(merged['version_count'], 2)
        self.assertEqual(merged['prompt']['excerpt'], '改进的模板 {{代码}}')

    def test_invalid_revision_does_not_replace_head(self):
        self.register()
        item = self.create()
        path = '/api/packages/' + item['id']
        conversations = item['conversations']
        payload = {'conversations': conversations, 'message': '无效编辑', 'base_version': item['version']['id']}
        for messages in ([], [{'id': 'template', 'role': 'user', 'content': ' '}],
                         [{'id': 'template', 'role': 'assistant', 'content': '回复'}]):
            conversations[0]['messages'] = messages
            for suffix in ('/preview', '/versions'):
                self.assertEqual(self.request('POST', path + suffix, payload)[0], 422)
        self.assertEqual(self.catalog()[0]['head_version_id'], item['version']['id'])
