"""Conversation switching and /clear use synthetic sessions, never real model jobs."""
import unittest
from playwright.sync_api import expect
from tests.browser import browser_chat_ime as ime


class ChatClearContextTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        ime.ChatIMEBrowserTests.setUpClass()

    @classmethod
    def tearDownClass(cls):
        ime.ChatIMEBrowserTests.tearDownClass()

    def setUp(self):
        self.h = ime.ChatIMEBrowserTests()
        self.h.setUp()
        self.addCleanup(self.h.tearDown)
        self.page = self.h.page
        self.page.set_default_timeout(4000)
        first = self.h.f.session('f' * 32, '第一份对话')
        first.update(title_generated=True, messages=[{'id': 'm1', 'question': '旧问题', 'answer': '旧回答', 'position': 0, 'created_at': ''}])
        self.h.f.sessions = [first, self.h.f.session('e' * 32, '第二份对话')]
        self.field = self.h.learn()
        self.trigger = self.page.get_by_role('button', name='选择或新建对话', exact=True)
        self.menu = self.page.get_by_role('region', name='当前视频的对话')

    def test_title_switcher_creates_from_footer_and_keeps_old_draft(self):
        expect(self.page.locator('.conversation-ball')).to_have_count(0, timeout=1000)
        expect(self.trigger).to_have_text('第一份对话')
        self.field.fill('尚未发送的草稿')
        self.trigger.click()
        expect(self.trigger).to_have_attribute('aria-expanded', 'true')
        expect(self.menu.get_by_role('button').last).to_have_text('新建对话')
        self.assertAlmostEqual(self.menu.bounding_box()['x'], self.trigger.bounding_box()['x'], delta=1)
        self.page.keyboard.press('Escape')
        expect(self.menu).to_be_hidden()
        self.trigger.click()
        self.menu.get_by_role('button', name='新建对话', exact=True).click()
        expect(self.trigger).to_have_text('新对话')
        expect(self.menu).to_be_hidden()
        expect(self.field).to_have_value('')
        expect(self.field).to_be_focused()
        self.trigger.click()
        self.menu.get_by_text('第一份对话').click()
        expect(self.field).to_have_value('尚未发送的草稿')
        expect(self.page.locator('.ai-chat-answer')).to_contain_text('旧回答')

    def test_clear_starts_separate_conversation_without_sending_or_erasing_history(self):
        self.field.fill('/clear')
        self.field.press('Enter')
        expect(self.field).to_have_value('', timeout=2000)
        expect(self.page.locator('.ai-chat-answer')).to_have_count(0)
        self.assertEqual(len(self.h.f.sessions), 3)
        self.assertEqual(self.h.asks(), [])
        self.page.reload()
        self.h.chat()
        expect(self.trigger).to_have_text('新对话')
        self.trigger.click()
        self.menu.get_by_text('第一份对话').click()
        expect(self.field).to_have_value('')
        expect(self.page.locator('.ai-chat-answer')).to_contain_text('旧回答')

    def test_failed_creation_keeps_command_for_retry(self):
        self.page.route('**/projects/*/conversations', lambda route: route.fulfill(status=409, json={'detail': '创建失败'}), times=1)
        self.field.fill('/clear')
        self.page.get_by_role('button', name='提问', exact=True).click()
        expect(self.page.locator('.ai-chat-failure')).to_contain_text('创建失败')
        expect(self.field).to_have_value('/clear')
        expect(self.trigger).to_have_text('第一份对话')
        self.field.press('Enter')
        expect(self.trigger).to_have_text('新对话')

    def test_pending_creation_blocks_duplicate_commands(self):
        held = []
        self.page.route('**/projects/*/conversations', lambda route: held.append(route))
        self.field.fill('/')
        self.page.get_by_role('option').filter(has_text='/clear').click()
        expect(self.field).to_be_disabled()
        expect(self.trigger).to_be_disabled()
        self.assertEqual(len(held), 1)
        held[0].fulfill(json={'conversation': self.h.f.session('d' * 32, '新对话')})
        expect(self.field).to_be_enabled()
        expect(self.trigger).to_have_text('新对话')
