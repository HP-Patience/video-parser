"""The Q&A list owns its scrolling; the composer stays at the rail's bottom edge.

Synthetic sessions only: no model call, workspace write or download leaves this fixture.
"""
import os
from pathlib import Path
import unittest
from playwright.sync_api import expect
from tests.browser import browser_ux_improvements as ux

GEOMETRY = '''() => {
  const log = document.querySelector('.ai-chat-log');
  const form = document.querySelector('#study-panel-chat .ai-chat-form');
  const body = document.querySelector('.study-sidebar-body');
  const box = element => { const value = element.getBoundingClientRect(); return { top: value.top, bottom: value.bottom, height: value.height }; };
  return {
    aligned: document.querySelector('.study-sidebar').hasAttribute('data-aligned'),
    log: box(log), form: box(form), body: box(body),
    logOverflowY: getComputedStyle(log).overflowY,
    logClient: log.clientHeight, logScroll: log.scrollHeight, logTop: log.scrollTop,
    lastItemBottom: log.lastElementChild.getBoundingClientRect().bottom,
    bodyTop: body.scrollTop,
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  };
}'''


class ChatComposerLayoutTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.Fixture = ux.fixture_type()
        cls.Fixture.setUpClass()

    @classmethod
    def tearDownClass(cls):
        cls.Fixture.tearDownClass()

    def setUp(self):
        self.f = self.Fixture('test_settings_cross_tab_updates')
        self.f.setUp()
        self.page = self.f.page
        self.page.goto(self.f.url)
        self.page.get_by_role('textbox', name='视频链接或分享文本').fill(self.f.parsed()['source_url'])
        self.page.get_by_role('button', name='解析视频', exact=True).click()
        expect(self.page.locator('.preview-panel video')).to_be_visible()
        self.page.get_by_role('button', name='视频学习', exact=True).click()
        self.page.get_by_role('tab', name='AI 对话', exact=True).click()
        expect(self.page.locator('.ai-chat-log > li')).to_have_count(3)

    def tearDown(self):
        self.f.tearDown()

    def geometry(self):
        return self.page.evaluate(GEOMETRY)

    def assert_composer_at_bottom(self, data):
        self.assertGreaterEqual(data['form']['top'], data['log']['bottom'] - 1, data)
        self.assertAlmostEqual(data['form']['bottom'], data['body']['bottom'], delta=1, msg=data)

    def test_message_list_scrolls_under_a_pinned_composer(self):
        out = Path(os.environ.get('VIDEO_PARSER_TEST_OUTPUT', '.local/chat-composer'))
        out.mkdir(parents=True, exist_ok=True)
        data = self.geometry()
        self.assertTrue(data['aligned'], data)
        self.assertIn(data['logOverflowY'], ('auto', 'scroll'), data)
        self.assertGreater(data['logScroll'], data['logClient'], data)
        self.assertGreaterEqual(data['logTop'] + data['logClient'], data['logScroll'] - 1, data)
        self.assertLessEqual(data['lastItemBottom'], data['log']['bottom'] + 1, data)
        self.assertLess(data['bodyTop'], 2, data)
        self.assert_composer_at_bottom(data)
        self.page.locator('.study-sidebar').screenshot(path=str(out / 'chat-composer-1440.png'))
        # Narrow layouts scroll the shared sidebar body instead; the composer is still visible by default.
        for width in (1024, 390, 280):
            self.page.set_viewport_size({'width': width, 'height': 900})
            self.page.get_by_role('tab', name='章节', exact=True).click()
            self.page.get_by_role('tab', name='AI 对话', exact=True).click()
            data = self.geometry()
            self.assertFalse(data['aligned'], (width, data))
            self.assertFalse(data['horizontalOverflow'], (width, data))
            self.assertEqual(data['logOverflowY'], 'visible', (width, data))
            self.assertEqual(data['logTop'], 0, (width, data))
            self.assert_composer_at_bottom(data)
            heading = self.page.get_by_role('button', name='选择或新建对话', exact=True).bounding_box()
            self.assertGreaterEqual(heading['y'], data['body']['top'] - 1, (width, data))
            self.assertLessEqual(heading['y'] + heading['height'], data['form']['top'], (width, data))
            self.assertGreaterEqual(data['form']['top'], data['body']['top'] - 1, (width, data))
        self.page.set_viewport_size({'width': 1440, 'height': 1000})

    def test_wheel_scrolls_messages_then_page_at_bottom(self):
        self.page.set_viewport_size({'width': 1440, 'height': 740})
        log = self.page.locator('#study-panel-chat .ai-chat-log')
        log.hover()
        log.evaluate('e => { e.scrollTop = 0; }')
        start = self.page.evaluate('scrollY')
        self.assertGreater(self.page.evaluate('document.documentElement.scrollHeight - innerHeight'), start)
        self.page.mouse.wheel(0, 150)
        self.page.wait_for_function("document.querySelector('.ai-chat-log').scrollTop > 0", timeout=2000)
        self.assertEqual(self.page.evaluate('scrollY'), start)
        log.evaluate('e => { e.scrollTop = e.scrollHeight; }')
        self.page.mouse.wheel(0, 150)
        self.page.wait_for_function('y => scrollY > y', arg=start, timeout=2000)

    def test_composer_tools_and_counter_are_contextual(self):
        form = self.page.locator('#study-panel-chat .ai-chat-form')
        field = form.locator('textarea')
        expect(form.get_by_text('0 / 2000')).to_be_hidden()
        expect(form.get_by_role('button', name='清空上下文')).to_have_count(0)
        more = form.get_by_role('button', name='更多操作')
        field.fill('前后'); field.press('ArrowLeft')
        more.click()
        expect(form.get_by_role('button', name='添加图片')).to_be_visible()
        anchor = more.bounding_box()
        tools = form.locator('.ai-chat-tools').bounding_box()
        self.assertAlmostEqual(tools['x'], anchor['x'], delta=1)
        self.assertAlmostEqual(tools['y'] + tools['height'], anchor['y'] - 6, delta=1)
        form.get_by_role('button', name='插入当前时间').click()
        expect(field).to_be_focused()
        self.assertRegex(field.input_value(), r'^前\[[\d:]+\] 后$')
        more.click(); self.page.keyboard.press('Escape')
        expect(form.get_by_role('button', name='添加图片')).to_be_hidden()
        field.fill('字' * 1900)
        expect(form.get_by_text('1900 / 2000')).to_be_visible()

    def test_returning_to_the_chat_tab_shows_the_latest_answer(self):
        self.page.locator('.ai-chat-log').evaluate('log => { log.scrollTop = 0; }')
        self.assertLess(self.page.locator('.ai-chat-log').evaluate('log => log.scrollTop'), 2)
        self.page.get_by_role('tab', name='章节', exact=True).click()
        self.page.get_by_role('tab', name='AI 对话', exact=True).click()
        self.page.wait_for_function("() => { const log = document.querySelector('.ai-chat-log'); return Math.abs(log.scrollTop + log.clientHeight - log.scrollHeight) <= 1; }")
        data = self.geometry()
        self.assertLessEqual(data['lastItemBottom'], data['log']['bottom'] + 1, data)
        self.assert_composer_at_bottom(data)

    def test_model_and_submit_share_the_bottom_row(self):
        model = self.page.locator('#study-panel-chat').get_by_label('引擎与模型').bounding_box()
        submit = self.page.get_by_role('button', name='提问', exact=True).bounding_box()
        self.assertEqual(submit['width'], submit['height'])
        self.assertAlmostEqual(model['y'] + model['height'] / 2, submit['y'] + submit['height'] / 2, delta=2)
        self.assertLessEqual(model['x'] + model['width'], submit['x'])

    def test_chat_pickers_open_on_screen_without_moving_the_composer(self):
        panel = self.page.locator('#study-panel-chat')
        model = panel.get_by_label('引擎与模型')
        model.select_option('codex|codex-fixture')
        before = model.bounding_box()
        model.click()
        selected = model.locator('option:checked')
        expect(selected).to_be_in_viewport(ratio=1, timeout=2000)
        option = selected.bounding_box()
        self.assertAlmostEqual(option['x'], before['x'], delta=10)
        self.assertLessEqual(option['y'] + option['height'], before['y'])
        self.assertEqual(model.bounding_box(), before)
        self.page.keyboard.press('Escape')
        expect(model).to_be_focused()
        trigger = panel.get_by_role('button', name='推理强度', exact=True)
        expect(trigger).to_be_visible(timeout=2000)
        before = trigger.bounding_box()
        trigger.click()
        slider = panel.get_by_role('slider', name='推理强度')
        expect(slider).to_be_in_viewport(ratio=1)
        popup = panel.locator('.effort-popup').bounding_box()
        self.assertAlmostEqual(popup['x'] + popup['width'] / 2, before['x'] + before['width'] / 2, delta=1)
        self.assertAlmostEqual(popup['y'] + popup['height'], before['y'] - 6, delta=1)
        self.assertEqual(trigger.bounding_box(), before)
        expect(panel.locator('.effort-scale button')).to_have_text(['Low', 'High'], timeout=1500)
        panel.get_by_role('button', name='High', exact=True).click()
        expect(trigger).to_have_text('深度')
        slider.press('ArrowLeft')
        expect(trigger).to_have_text('简单')
        panel.get_by_role('button', name='默认', exact=True).click()
        expect(trigger).to_have_text('默认')
        self.page.keyboard.press('Escape')
        expect(slider).to_be_hidden()
        expect(trigger).to_be_focused()
        model.select_option('api|')
        expect(trigger).to_have_count(0)
