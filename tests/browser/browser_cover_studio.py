"""Cover editor UI with held image responses; no paid calls or archive writes."""
import base64
import io
import unittest

from PIL import Image
from playwright.sync_api import expect
from tests.browser import browser_product_improvements as harness


class CoverStudioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        harness.ProductImprovementsBrowserTests.setUpClass()

    @classmethod
    def tearDownClass(cls):
        harness.ProductImprovementsBrowserTests.tearDownClass()

    def test_auto_plan_is_opt_in_and_reused_for_both_modes(self):
        fixture = harness.ProductImprovementsBrowserTests('test_settings_cross_tab_updates')
        fixture.service_workers = 'allow'
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        fixture.with_media = True
        page = fixture.page
        planner = {'source': 'summary', 'model': 'vision', 'base_url': 'https://fixture.invalid/v1', 'configured': True, 'local': False}
        page.route('**/cover/references?*', lambda r: r.fulfill(json={'references': [{'time': 5, 'caption': '片段'}],
                   'default_time': 5, 'planner': planner}))
        page.route('**/image/settings', lambda r: r.fulfill(json={'configured': True, 'base_url': 'https://image.invalid/v1', 'model': 'image'}))
        chosen = {'title': '矩阵变换', 'caption': '看懂空间的变化', 'time': 8}
        stream = io.BytesIO()
        Image.new('RGB', (320, 180), 'blue').save(stream, 'JPEG')
        calls = []
        def respond(route):
            calls.append(route.request.post_data_json)
            route.fulfill(json={**chosen, 'crop': 0.9} if route.request.url.endswith('/plan') else
                          {**chosen, 'image': base64.b64encode(stream.getvalue()).decode()})
        page.route('**/cover/plan', respond)
        page.route('**/cover/generate', respond)
        page.goto(fixture.url + '?project=' + harness.PROJECT_ID, wait_until='networkidle')
        page.get_by_role('tab', name='图像生成').click()
        studio = page.locator('.cover-controls')
        expect(studio).to_contain_text('内容摘要')
        generate = studio.get_by_role('button', name='生成封面', exact=True)
        expect(generate).to_be_disabled()
        self.assertEqual(calls, [])
        studio.get_by_role('checkbox').check()
        generate.click()
        preview = page.get_by_role('img', name='封面预览')
        expect(preview).to_be_visible()
        expect(studio.get_by_label('封面标题')).to_have_value('矩阵变换')
        expect(page.get_by_role('slider', name='画面取景')).to_have_value('90')
        self.assertEqual(calls[0]['source'], 'summary')
        studio.get_by_role('radio', name='AI 生图').click()
        studio.get_by_role('checkbox').check()
        generate.click()
        expect(preview).to_be_visible()
        self.assertEqual(len(calls), 3)
        expect(page.get_by_role('slider', name='画面取景')).to_have_value('50')
        for data in calls[1:]:
            self.assertNotIn('crop', data)
            self.assertEqual({key: data[key] for key in chosen}, chosen)
        self.assertEqual(calls[2]['model'], 'image')

    def test_reference_edits_and_modes_preserve_separate_previews(self):
        fixture = harness.ProductImprovementsBrowserTests('test_settings_cross_tab_updates')
        # Playwright's service-worker blocker tries to access the sandboxed loader's opaque origin.
        fixture.service_workers = 'allow'
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        fixture.with_media = True
        page = fixture.page
        pending = []
        frames = [{'time': i, 'caption': f'片段 {i}'} for i in (4, 5, 6)]
        page.route('**/cover/references?*', lambda r: r.fulfill(json={'references': frames, 'default_time': 5}))
        page.route('**/image/settings', lambda r: r.fulfill(json={'configured': True, 'key_saved': True,
                   'base_url': 'https://fixture.invalid/v1', 'model': 'image-test'}))
        page.route('**/cover/generate', lambda r: pending.append(r))
        page.goto(fixture.url + '?project=' + harness.PROJECT_ID, wait_until='networkidle')
        page.get_by_role('tab', name='图像生成').click()
        caption = page.get_by_label('字幕摘录')
        expect(caption).to_have_value('片段 5')
        caption.fill('自定义摘录')
        page.get_by_role('button', name='0:06').click()
        expect(caption).to_have_value('片段 6')
        page.get_by_role('button', name='0:05').click()
        expect(caption).to_have_value('自定义摘录')
        generate = page.get_by_role('button', name='生成封面', exact=True)
        preview = page.get_by_role('img', name='封面预览')
        for mode, color in [('local', 'red'), ('ai', 'blue')]:
            if mode == 'ai':
                page.get_by_role('radio', name='AI 生图').click()
                expect(preview).to_have_count(0)
                expect(generate).to_be_disabled()
                page.locator('.cover-consent input').check()
            generate.click()
            dots = page.frame_locator('.cover-generating iframe').locator('.dot')
            expect(dots).to_have_count(400)
            route = pending.pop()
            body = route.request.post_data_json
            self.assertEqual((body['mode'], body['caption'], body['time']), (mode, '自定义摘录', 5))
            image = Image.new('RGB', (640, 360), color)
            image.paste('yellow', (0, 0, 320, 360))
            stream = io.BytesIO()
            image.save(stream, 'JPEG')
            route.fulfill(json={'image': base64.b64encode(stream.getvalue()).decode(), 'time': 5, 'caption': body['caption']})
            expect(preview).to_be_visible()
            self.assertEqual(preview.evaluate('async e=>{await e.decode();return [e.naturalWidth,e.naturalHeight]}'), [1600, 900])
            if mode == 'local':
                original = preview.get_attribute('src')
                page.get_by_role('slider', name='画面取景').press('End')
                adjusted = preview.get_attribute('src')
                self.assertNotEqual(original, adjusted)
        page.get_by_role('radio', name='代码生成').click()
        self.assertEqual(preview.get_attribute('src'), adjusted)
        self.assertEqual(pending, [])
