"""Offline end-to-end checks using an isolated todo server and a model double."""
from datetime import date, timedelta
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from playwright.sync_api import expect
from tests.browser import browser_product_improvements as harness
from video_parser.services import todo_app, ai_settings, ai_analysis
from video_parser.web.app import app


class PlannerBrowserTests(unittest.TestCase):
    def test_planner(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        data = Path(temp)
        (data / 'store.json').write_text('{"rev":1,"tasks":[]}', encoding='utf8')
        self.enterContext(patch.multiple(todo_app, DATA_DIR=data, PORT_FILE=data / 'port.txt', LOG_FILE=data / 'server.log'))
        self.addCleanup(todo_app.stop)
        url = todo_app.entry_url()
        self.enterContext(patch.object(ai_settings, 'current', return_value={
            'base_url': 'http://127.0.0.1:8888/v1', 'model': 'test', 'api_key': '', 'provider': 'custom'}))
        fixture = harness.ProductImprovementsBrowserTests
        fixture.setUpClass()
        self.addCleanup(fixture.tearDownClass)
        test = fixture('test_settings_cross_tab_updates')
        test.setUp()
        test.ai.update(base_url='http://127.0.0.1:8888/v1', model='test')
        self.addCleanup(test.tearDown)
        page = test.page
        client = TestClient(app, base_url='http://127.0.0.1:15001', client=('127.0.0.1', 1234))
        self.addCleanup(client.close)
        output = {}

        def workspace(route):
            path = route.request.url.split('/api/')[-1]
            with patch.object(ai_analysis, 'call_model', return_value=(json.dumps(output), {})):
                response = client.request(route.request.method, '/api/' + path, json=route.request.post_data_json)
            route.fulfill(status=response.status_code, json=response.json())

        test.context.route(url + '**', lambda route: route.continue_())
        page.route('**/api/workspace/todo/*', workspace)
        page.goto(fixture.url + '/?page=todo', wait_until='networkidle')
        frame = page.frame_locator('.todo-app-frame')
        expect(frame.locator('#tb-name')).to_have_text('今天')
        expect(page.locator('.todo-planner')).to_have_count(0)
        manual = test.context.new_page()
        manual.goto(url, wait_until='networkidle')

        def add_manual(title):
            manual.reload(wait_until='networkidle')
            manual.locator('#qa-input').fill(title)
            with manual.expect_response(lambda r: r.request.method == 'PUT') as saved:
                manual.locator('#qa-input').press('Enter')
            self.assertTrue(saved.value.ok)
            expect(manual.get_by_text(title, exact=True)).to_be_visible()
            self.assertEqual(todo_app.command('history', {})['events'][-1]['source'], 'manual')

        settings_url = fixture.url + '/?page=settings&settings_section=ai'
        page.goto(settings_url, wait_until='networkidle')
        expect(page.get_by_role('heading', name='待办规划')).to_be_visible()
        field = page.get_by_label('规划要求', exact=True)
        expect(field).to_be_visible(timeout=3000)
        today = date.today()
        output.update(actions=[{'op': 'project.add', 'name': '复习计划', 'ref': 'study'},
                               {'op': 'add', 'title': '复述公式', 'projectId': '$study', 'due': today.isoformat()}])
        field.fill('帮我复习')
        field.press('Enter')
        expect(page.locator('.todo-plan-result')).to_contain_text('复述公式')
        task = todo_app.command('context', {})['tasks'][0]
        manual.reload(wait_until='networkidle')
        expect(manual.locator('[data-group="today"] .task-title')).to_have_text('复述公式')
        manual.locator(f'[data-view="project:{task["projectId"]}"]').click()
        expect(manual.locator('.task-title')).to_have_text('复述公式')
        manual.locator('[data-view="smart:calendar"]').click()
        expect(manual.locator('.cal-cell.today .cal-event')).to_have_text('复述公式')
        manual.locator('.task-rail').click()
        self.assertTrue(manual.evaluate('DIDA.S.save()'))
        output.update(actions=[{'op': 'update', 'id': task['id'], 'due': (today + timedelta(days=1)).isoformat()}])
        field.fill('没做完，重新安排')
        field.press('Enter')
        answer = page.get_by_label('补充说明', exact=True)
        expect(answer).to_be_visible()
        add_manual('等待补充时手动添加')
        answer.fill('临时开会', timeout=3000)
        answer.press('Enter')
        expect(answer).to_have_count(0)
        self.assertEqual(todo_app.command('history', {})['events'][-1]['reason'], '临时开会')
        output.clear()
        output.update(summary='留出缓冲', profile='晚间留空')
        before = todo_app.command('list', {})['tasks']
        page.get_by_role('button', name='复盘', exact=True).click()
        page.get_by_role('button', name='开始复盘', exact=True).click()
        expect(page.get_by_text('晚间留空', exact=False)).to_be_visible()
        self.assertEqual(todo_app.command('list', {})['tasks'], before)
        for width in (390, 1366):
            page.set_viewport_size({'width': width, 'height': 850})
            planner = page.locator('.todo-planner-settings')
            planner.screenshot(path=str(fixture.output / f'todo-plan-{width}.png'), animations='disabled')
            self.assertTrue(planner.evaluate('e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth'))
            self.assertGreater(field.bounding_box()['width'], 180)
            self.assertTrue(planner.evaluate('''e => {
                const review = e.querySelector('[aria-pressed=true]').getBoundingClientRect();
                const period = e.querySelector('select').getBoundingClientRect();
                return review.right <= period.left || review.bottom <= period.top;
            }'''))
        page.get_by_role('button', name='AI 安排', exact=True).click()
        output.clear()
        field.fill('返回无效计划')
        field.press('Enter')
        expect(page.locator('.todo-plan-result[role="alert"]')).to_be_visible()
        add_manual('规划失败后手动添加')
        test.ai.update(local=False, base_url='https://example.invalid/v1')
        page.goto(settings_url, wait_until='networkidle')
        field.fill('尚未同意外部服务')
        expect(page.locator('.todo-planner input[type=checkbox]')).not_to_be_checked()
        expect(page.get_by_role('button', name='写入待办')).to_be_disabled()
        add_manual('未授权时手动添加')
        manual.close()
        page.goto(fixture.url + '/?page=todo', wait_until='networkidle')
        frame.locator('[data-section="week-ahead"]').click()
        expect(frame.get_by_text('复述公式', exact=True).first).to_be_visible()
        expect(page.locator('.todo-page .todo-planner')).to_have_count(0)
        frame.locator('#qa-input').fill('尚未提交的草稿')
        todo_app.command('add', {'title': '外部新增', 'due': today.isoformat()})
        frame.locator('#qa-input').blur()
        expect(frame.get_by_text('外部新增', exact=True).first).to_be_visible()
        expect(frame.locator('#qa-input')).to_have_value('尚未提交的草稿')
        frame.locator('#qa-input').press('Enter')
        page.frames[-1].evaluate('() => window.DIDA.S.save()')
        self.assertEqual(todo_app.command('history', {})['events'][-1]['source'], 'manual')
        self.assertEqual(todo_app.command('context', {})['profile'], '晚间留空')
        self.assertFalse(test.errors, test.errors)
