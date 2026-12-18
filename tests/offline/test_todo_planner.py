import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from fastapi.testclient import TestClient
from video_parser.core.paths import ROOT
from video_parser.services import ai_analysis, ai_settings, todo_app
from video_parser.web.app import app


class TodoPlannerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.data = Path(temp.name)
        self.file = self.data / 'store.json'
        self.file.write_text(json.dumps({'rev': 1, 'tasks': [], 'projects': [
            {'id': 'inbox', 'name': '收集箱', 'isInbox': True}]}), encoding='utf8')
        self.enterContext(patch.object(todo_app, 'DATA_DIR', self.data))
        self.client = TestClient(app, base_url='http://127.0.0.1:15001', client=('127.0.0.1', 1234))
        self.enterContext(patch.object(ai_settings, 'current', return_value={
            'base_url': 'http://127.0.0.1:8888/v1', 'model': 'test', 'api_key': '', 'provider': 'custom'}))

    def cli(self, action, payload=None, ok=True):
        run = subprocess.run([sys.executable, '-X', 'utf8', 'cli.py', '--json', 'todo', action, '-'],
                             cwd=ROOT, input=json.dumps(payload or {}), capture_output=True, encoding='utf8',
                             env=dict(os.environ, VIDEO_PARSER_TODO_DIR=str(self.data)), timeout=30)
        self.assertEqual(run.returncode, 0 if ok else 1, run.stderr)
        return json.loads(run.stdout)

    def ask(self, output, **body):
        with patch.object(ai_analysis, 'call_model', return_value=(json.dumps(output), {})):
            return self.client.post('/api/workspace/todo/plan', json={
                'text': '帮我安排课程', 'mode': 'plan', 'model': 'test', 'endpoint': 'http://127.0.0.1:8888/v1', **body})

    def test_batch_atomicity_and_task_lifecycle(self):
        self.cli('apply', {'actions': [{'op': 'add', 'title': 'A'}, {'op': 'add', 'title': 'B', 'priority': 4}]}, False)
        self.assertEqual(self.cli('list')['tasks'], [])
        result = self.cli('apply', {'rev': 1, 'actions': [
            {'op': 'project.add', 'name': '学习', 'ref': 'course'},
            {'op': 'add', 'title': '复习', 'projectId': '$course', 'ref': 'root', 'tags': ['数学']},
            {'op': 'add', 'title': '做题', 'parentId': '$root', 'due': '2027-02-02T18:30', 'remind': [15]}]})
        project, root, child = result['results']
        self.assertEqual(child['projectId'], project['id'])
        self.assertEqual(child['dueDate'] - child['reminders'][0]['at'], 900000)
        self.cli('done', {'id': child['id']})
        self.assertEqual(self.cli('get', {'id': root['id']})['results'][0]['status'], 2)
        self.cli('reopen', {'id': root['id']})
        self.cli('tag.rename', {'name': '数学', 'newName': '高数'})
        self.cli('delete', {'id': root['id']})
        self.cli('restore', {'id': root['id']})
        self.assertEqual(self.cli('get', {'id': root['id']})['results'][0]['tags'], ['高数'])
        self.cli('apply', {'rev': 1, 'actions': [{'op': 'add', 'title': '过期'}]}, False)
        self.assertEqual(len(self.cli('list')['tasks']), 2)

    def test_concurrent_cli_and_invalid_dates(self):
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda i: self.cli('add', {'title': str(i)}), range(4)))
        self.cli('add', {'title': 'bad', 'due': '2027-02-30'}, False)
        self.assertEqual(len(self.cli('list')['tasks']), 4)

    def test_plan_requires_real_reason_and_explicit_review(self):
        reply = self.ask({'actions': [{'op': 'add', 'title': '复述', 'due': '2027-01-01', 'minutes': 20}]})
        self.assertEqual(reply.status_code, 200, reply.text)
        task = self.cli('list')['tasks'][0]
        change = {'actions': [{'op': 'update', 'id': task['id'], 'due': '2027-01-03'}]}
        self.assertTrue(self.ask(change, text='没做完，重排').json()['question'])
        self.assertEqual(self.cli('list')['tasks'][0]['dueDate'], task['dueDate'])
        self.assertEqual(self.ask(change, reason='加班').status_code, 200)
        self.assertEqual(self.cli('history')['events'][-1]['reason'], '加班')
        self.assertEqual(self.ask({'profile': '不应生效'}).status_code, 400)
        self.assertEqual(self.cli('context')['profile'], '')
        self.assertEqual(self.ask({'profile': '晚间预留缓冲', 'summary': '反复超时'}, mode='review', text='复盘').status_code, 200)
        self.assertEqual(self.cli('context')['profile'], '晚间预留缓冲')
        self.assertEqual(len(self.cli('list')['tasks']), 1)

    def test_model_cannot_purge_or_call_unapproved_provider(self):
        self.assertEqual(self.ask({'actions': [{'op': 'purge', 'id': 'inbox'}]}).status_code, 400)
        self.assertEqual(self.ask({}, endpoint='https://example.com').status_code, 409)
        self.assertEqual(self.cli('context')['rev'], 1)

    def test_review_rejects_embedded_changes_and_external_opt_in_is_required(self):
        self.cli('add', {'title': '保留原任务', 'content': '原始备注', 'priority': 2})
        before = self.cli('list')
        change = {'op': 'update', 'id': before['tasks'][0]['id'], 'title': '未经同意的修改'}
        reply = self.ask({'summary': '复盘', 'profile': '提前安排', 'actions': [change]}, mode='review')
        self.assertEqual(reply.status_code, 400, reply.text)
        endpoint = 'https://example.invalid/v1'
        with patch.object(ai_settings, 'current', return_value={'provider': 'custom', 'model': 'test',
                          'base_url': endpoint, 'api_key': 'fixture'}), patch.object(ai_analysis, 'call_model') as model:
            reply = self.client.post('/api/workspace/todo/plan', json={
                'text': '规划课程', 'mode': 'plan', 'model': 'test', 'endpoint': endpoint, 'consent': False})
            self.assertEqual(reply.status_code, 400, reply.text)
            self.assertIn('同意', reply.json()['detail'])
            model.assert_not_called()
        after = self.cli('list')
        for key in ('tasks', 'profile', 'rev'):
            self.assertEqual(after[key], before[key])

    def test_review_counts_early_changes_and_excludes_private_focus_notes(self):
        from video_parser.services import todo_planning
        early = {'id': 'a', 'from': {'dueDate': 1000, 'status': 0},
                 'to': {'dueDate': 5000, 'status': 0}, 'reason': '临时开会'}
        completed = {'id': 'b', 'from': {'status': 0}, 'to': {'status': 2, 'completedTime': 5000}}
        history = {'events': [early, completed] + [{'id': str(i), 'to': {'status': 0}} for i in range(100)],
                   'focus': [{'taskId': 'a', 'duration': 25, 'note': '私人笔记'}]}
        result = todo_planning.review_evidence(history)
        self.assertEqual(result['completed'], 1)
        self.assertEqual(result['postponed'], 1)
        self.assertEqual(result['focusMinutes'], 25)
        self.assertIn('临时开会', str(result))
        self.assertNotIn('私人笔记', str(result))

    def test_reset_keeps_settings_and_inbox_only(self):
        self.cli('add', {'title': '案例任务'})
        self.cli('apply', {'actions': [{'op': 'project.add', 'name': '案例清单'}, {'op': 'tag.add', 'name': '案例标签'}]})
        result = self.cli('reset', {'confirm': True})
        self.assertTrue(result['cleared'])
        state = self.cli('list')
        self.assertEqual(state['tasks'], [])
        self.assertEqual([project['id'] for project in state['projects']], ['inbox'])
        self.assertEqual(state['tags'], [])
