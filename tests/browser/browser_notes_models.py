"""Exercise the personal-notes AI sidebar without submitting personal data to a model."""
import re
import unittest
from urllib.parse import urlsplit

from playwright.sync_api import expect

from tests.browser import browser_ux_improvements as ux


class NotesModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        class Fixture(ux.fixture_type()):
            def route(self, route):
                url = urlsplit(route.request.url)
                path = url.path
                if url.hostname == '127.0.0.1' and url.port == self.server.server_port and '/note-' in path:
                    if route.request.method == 'GET' and path.endswith('/note-coach'):
                        return route.fulfill(json={'conversation': self.coach})
                    if route.request.method == 'POST':
                        body = route.request.post_data_json
                        self.calls.append((path.split('/note-')[1], body))
                        if path.endswith('/note-coach'):
                            self.coach = {'id': 'b' * 32, 'agent': body.get('agent'), 'note_id': body.get('note_id'), 'messages': []}
                            return route.fulfill(json={'conversation': self.coach})
                        return route.fulfill(json={'state': 'completed', 'message': '完成', 'result': {}})
                return super().route(route)

        cls.Fixture = Fixture
        Fixture.setUpClass()

    @classmethod
    def tearDownClass(cls):
        cls.Fixture.tearDownClass()

    def setUp(self):
        self.f = self.Fixture('test_settings_cross_tab_updates')
        self.f.setUp()
        self.addCleanup(self.f.tearDown)
        self.f.calls = []
        self.f.coach = {'id': 'a' * 32, 'agent': {'engine': 'api', 'model': '', 'effort': ''},
                        'messages': [{'id': '1', 'question': '旧问题', 'answer': '旧回答'}]}
        self.page = self.f.page
        self.page.set_default_timeout(5000)
        self.notes = self.page.locator('.notes-page')
        self.coach = self.notes.locator('.notes-ai-panel .note-coach')

    def test_notes_ai_sidebar_quotes_a_note_and_keeps_model_controls(self):
        self.f.parse()
        self.page.get_by_role('button', name='个人笔记', exact=True).click()
        expect(self.page.locator('.notes-ai-panel')).to_be_visible()
        expect(self.page.get_by_role('tab', name='学习教练', exact=True)).to_be_visible()
        expect(self.page.get_by_role('tab', name='单个笔记分析', exact=True)).to_be_visible()
        self.coach.get_by_role('combobox', name='引擎与模型').click()
        self.page.get_by_role('option', name='Codex fixture', exact=True).click()
        self.page.get_by_role('tab', name='单个笔记分析', exact=True).click()
        expect(self.notes.get_by_text('请从笔记的更多菜单中引用一条笔记。', exact=True)).to_have_count(1)
        expect(self.notes.get_by_text('从左侧笔记的更多菜单中引用一条笔记后，就可以在这里分析它。', exact=True)).to_have_count(0)
        empty_single = self.notes.locator('.notes-ai-panel .note-coach')
        expect(empty_single.get_by_role('textbox')).to_be_visible()
        expect(empty_single.get_by_role('textbox')).to_be_disabled()
        expect(empty_single.get_by_role('textbox')).to_have_attribute('placeholder', '问这条笔记：哪里需要修正？下一步该怎么练？')
        expect(empty_single.get_by_role('combobox', name='引擎与模型')).to_be_visible()
        expect(empty_single.get_by_role('button', name='发送笔记分析问题')).to_be_disabled()
        expect(empty_single.get_by_text('旧问题', exact=True)).to_have_count(0)
        self.page.get_by_role('tab', name='学习教练', exact=True).click()
        self.page.locator('.timestamp-notes-list li').first.get_by_role('button', name=re.compile('更多操作')).click()
        self.page.get_by_role('button', name='引用到 AI 对话', exact=True).click()
        expect(self.page.locator('.notes-ai-quote')).to_be_visible()
        expect(self.page.get_by_role('tab', name='单个笔记分析', exact=True)).to_have_attribute('aria-selected', 'true')
        expect(self.page.get_by_role('button', name='分析此条', exact=True)).to_have_count(0)
        single = self.notes.locator('.notes-ai-panel .note-coach')
        single.get_by_role('textbox').fill('这条笔记哪里需要修正？')
        with self.page.expect_response('**/ask-task'):
            single.get_by_role('button', name='发送笔记分析问题').click()
        self.assertEqual(self.f.calls[-1][1].get('note_id'), '1' * 32)
        self.page.get_by_role('tab', name='学习教练', exact=True).click()
        expect(self.coach.get_by_role('combobox', name='引擎与模型')).to_be_visible()
        self.coach.get_by_role('button', name='推理强度').click()
        self.page.get_by_role('button', name='High', exact=True).click()
        self.page.keyboard.press('Escape')
        self.coach.get_by_role('textbox').fill('如何练习？')
        with self.page.expect_response('**/ask-task'):
            self.coach.get_by_role('button', name='发送教练问题').click()
        self.assertEqual(self.f.calls[-1][0], 'coach/' + 'b' * 32 + '/ask-task')
        self.assertEqual(self.f.calls[-1][1].get('agent'), {'engine': 'codex', 'model': 'codex-fixture', 'effort': 'high'})

    def test_direct_open_can_pick_a_model_without_opening_chat(self):
        self.page.goto(self.f.url + '?page=notes')
        self.coach.get_by_role('combobox', name='引擎与模型').click()
        self.page.get_by_role('option', name='Claude Code fixture', exact=True).click()
        model = self.coach.get_by_role('combobox', name='引擎与模型')
        expect(model).to_contain_text('Claude Code fixture')
        for width in (1440, 390):
            self.page.set_viewport_size({'width': width, 'height': 900})
            picker = model.bounding_box()
            send = self.coach.get_by_role('button', name='发送教练问题').bounding_box()
            if picker['width'] > 0:
                self.assertAlmostEqual(picker['y'] + picker['height']/2, send['y'] + send['height']/2, delta=2)
            self.assertLessEqual(send['x'] + send['width'], width)
            self.notes.screenshot(path=str(self.f.output / f'notes-model-{width}.png'))

    def test_sidebar_uses_viewport_height_internal_scroll_and_bottom_resizer(self):
        self.page.goto(self.f.url + '?page=notes')
        panel = self.notes.locator('.notes-ai-panel')
        resizer = self.notes.get_by_role('separator', name='调整 AI 面板高度')
        expect(resizer).to_be_visible()
        panel_box = panel.bounding_box()
        self.assertLessEqual(panel_box['y'] + panel_box['height'], self.page.evaluate('innerHeight') - 12)
        self.assertLess(panel_box['height'], 760)
        tabs = self.notes.locator('.notes-ai-tabs button')
        self.assertEqual(tabs.first.evaluate('e => getComputedStyle(e).borderRadius'), '0px')
        before = resizer.get_attribute('aria-valuenow')
        resizer.focus()
        self.page.keyboard.press('ArrowDown')
        self.assertGreater(float(resizer.get_attribute('aria-valuenow')), float(before))
        list_panel = self.notes.locator('.notes-list-rail')
        list_resizer = self.notes.get_by_role('separator', name='调整个人笔记面板高度')
        expect(list_resizer).to_be_visible()
        list_box = list_panel.bounding_box()
        self.assertLessEqual(list_box['y'] + list_box['height'], self.page.evaluate('innerHeight') - 12)
        self.assertLess(list_box['height'], 760)
