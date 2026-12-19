"""Task readability, detail actions and keyboard-only workflows."""
import re
import unittest

from playwright.sync_api import expect

if __package__:
    from .browser_todo_p1 import TodoBrowserCase
else:
    from browser_todo_p1 import TodoBrowserCase


class TodoP2(TodoBrowserCase):
    def tab_to(self, locator, limit=60):
        for _ in range(limit):
            if locator.count() and locator.evaluate('el => el === document.activeElement'):
                self.assertTrue(locator.evaluate('el => getComputedStyle(el).outlineStyle !== "none"'))
                return
            self.page.keyboard.press('Tab')
        self.fail(f'Cannot tab to {locator}')

    def test_task_layout(self):
        p = self.page
        p.evaluate('''() => {
            const {S, refreshAll} = DIDA;
            const dueDate = new Date().setHours(13, 45, 0, 0);
            const t = S.addTask({title:'整理访谈' + 'abcdefghij'.repeat(10) + '最后一段',
                priority:3, pinnedTime:1, content:'备注正文', repeat:{freq:'DAILY'},
                projectId:'p_work', dueDate, allDay:false, reminders:[{at:dueDate - 900000}]});
            S.addTask({title:'分段', parentId:t.id, status:2});
            S.addTask({title:'初稿', parentId:t.id});
            refreshAll();
        }''')
        row = p.locator('.task-row').filter(has_text='最后一段')
        expect(row.locator('.task-meta')).to_contain_text('13:45')
        expect(row.locator('.task-meta')).to_contain_text('工作')
        expect(row.locator('.prio-flag.p3')).to_be_visible()
        expect(row.locator('.sub-count')).to_have_text('1/2')
        for label in ('备注', '重复', '提醒'):
            self.assertTrue(row.get_by_title(label, exact=True).is_visible(), label)
        for width in (1440, 1180, 390):
            p.set_viewport_size({'width': width, 'height': 844})
            result = row.evaluate('''row => {
                const boxes = ['.task-title', '.task-meta', '.task-sub', '.row-more'].map(s => row.querySelector(s));
                const [title, meta, sub, more] = boxes.map(x => x.getBoundingClientRect());
                const rect = row.getBoundingClientRect();
                return [boxes.every(x => x.scrollWidth <= x.clientWidth + 1 && x.scrollHeight <= x.clientHeight + 1),
                    meta.top <= title.top + 1 && meta.left > title.left,
                    sub.top >= meta.bottom && sub.bottom <= rect.bottom,
                    more.right <= rect.right && meta.right <= rect.right];
            }''')
            self.assertTrue(all(result), (width, result))
            height = p.locator('.task-row').filter(has_text='晨跑').first.bounding_box()['height']
            self.assertTrue(36 <= height <= (88 if width == 390 else 48), (width, height))

    def test_task_header_aligns_with_sidebar_top(self):
        p = self.page
        sidebar_row_top = p.locator('#panel-nav .p-item').first.bounding_box()['y']
        header_content_top = p.locator('.tb-inner').bounding_box()['y']
        self.assertLessEqual(abs(sidebar_row_top - header_content_top), 1,
                             (sidebar_row_top, header_content_top))

    def test_sidebar_groups_do_not_add_large_gap(self):
        p = self.page
        projects = p.locator('#panel-nav [data-group="projects"]')
        tags = p.locator('#panel-nav [data-group="tags"]')
        projects_bottom = projects.bounding_box()['y'] + projects.bounding_box()['height']
        tags_top = tags.bounding_box()['y']
        self.assertLessEqual(tags_top - projects_bottom, 1,
                             (projects_bottom, tags_top))

    def test_rail_can_collapse_and_restore(self):
        p = self.page
        rail = p.locator('#rail')
        toggle = p.locator('#tb-panel-slot [data-act="rail-toggle"]')
        title = p.locator('#tb-name')
        expanded_width = rail.bounding_box()['width']

        expect(toggle).to_be_visible()
        expect(p.locator('#rail [data-act="rail-toggle"]')).to_have_count(0)
        self.assertEqual(toggle.locator('svg path').count(), 2)
        self.assertLessEqual(toggle.bounding_box()['x'] + toggle.bounding_box()['width'], title.bounding_box()['x'])

        toggle.click()
        expect(rail).to_have_class(re.compile(r'\bcollapsed\b'))
        toggle = p.locator('#tb-panel-slot [data-act="rail-toggle"][aria-label="展开主导航"]')
        expect(toggle).to_be_visible()
        p.wait_for_function('''() => document.querySelector('#rail').getBoundingClientRect().width < 1''')

        toggle.click()
        expect(rail).not_to_have_class(re.compile(r'\bcollapsed\b'))
        expect(p.locator('#rail [data-act="rail-toggle"]')).to_have_count(0)
        p.wait_for_function(
            '''width => Math.abs(document.querySelector('#rail').getBoundingClientRect().width - width) <= 1''',
            arg=expanded_width
        )

    def test_panel_collapse_uses_rail_easing(self):
        p = self.page
        panel = p.locator('#panel')
        toggle = p.locator('.tb-panel-toggle')

        def width_transition(locator):
            return locator.evaluate('''el => {
                const style = getComputedStyle(el);
                const timing = style.transitionTimingFunction;
                return [
                    style.transitionProperty.split(',')[0],
                    style.transitionDuration.split(',')[0],
                    timing.slice(0, timing.indexOf(')') + 1)
                ];
            }''')

        expected = width_transition(p.locator('#rail'))
        self.assertEqual(expected, ['width', '0.18s', 'cubic-bezier(0, 0, 0.58, 1)'])
        self.assertEqual(width_transition(panel), expected)

        toggle.click()
        expect(panel).to_have_class(re.compile(r'\bcollapsed\b'))
        expect(panel).to_have_css('display', 'flex')
        self.assertEqual(width_transition(panel), expected)

        toggle.click()
        expect(panel).not_to_have_class(re.compile(r'\bcollapsed\b'))
        self.assertEqual(width_transition(panel), expected)

    def test_sidebar_title_height(self):
        p = self.page
        p.evaluate('DIDA.S.settings.detailStyle = "sidebar"')
        p.locator('.task-row').filter(has_text='写产品').first.click()
        expect(p.locator('#detail-card')).to_have_css('width', '420px')
        self.assertLess(p.locator('.dc-title').bounding_box()['height'], 40)

    def test_panel_toggle_preserves_open_detail(self):
        p = self.page
        for style in ('sidebar', 'popover'):
            p.evaluate('style => { DIDA.S.settings.detailStyle = style; DIDA.refreshAll(); }', style)
            p.locator('.task-row').filter(has_text='写产品').first.click()
            card = p.locator('#detail-card')
            expect(card).to_be_visible()
            title = card.locator('.dc-title').input_value()

            p.locator('.tb-panel-toggle').click()
            expect(card).to_be_visible()
            expect(card.locator('.dc-title')).to_have_value(title)
            p.locator('.tb-panel-toggle').click()
            expect(card).to_be_visible()
            expect(card.locator('.dc-title')).to_have_value(title)

            card.locator('[data-act="close"]').click()

    def test_detail_close_uses_width_transition(self):
        p = self.page
        p.evaluate('style => { DIDA.S.settings.detailStyle = style; DIDA.refreshAll(); }', 'sidebar')
        p.locator('.task-row').filter(has_text='写产品').first.click()
        card = p.locator('#detail-card')
        transition = card.evaluate('el => getComputedStyle(el).transitionProperty')
        self.assertIn('width', transition)
        card.locator('[data-act="close"]').click()
        expect(card).to_have_class(re.compile(r'\bclosing\b'))
        expect(card).not_to_have_class(re.compile(r'\bhidden\b'))
        expect(card).to_be_hidden()

    def test_mobile_check_visibility(self):
        p = self.page
        p.set_viewport_size({'width': 390, 'height': 844})
        p.locator('.task-row').filter(has_text='写产品').first.click()
        checks = p.locator('#detail-card .check:not(.done)')
        expect(checks).to_have_count(3)
        for check in checks.all():
            self.assertNotEqual(check.evaluate('el => getComputedStyle(el,"::before").borderColor'),
                                'rgba(0, 0, 0, 0)')

    def test_detail_menu(self):
        p = self.page
        card = p.locator('#detail-card')
        for width, style, popover in [(1440, 'sidebar', False), (1180, 'popover', True), (390, 'sidebar', True)]:
            p.set_viewport_size({'width': width, 'height': 844})
            p.evaluate('style => DIDA.S.settings.detailStyle = style', style)
            p.locator('.task-row').filter(has_text='晨跑').first.click()
            more = card.locator('[data-act="more"]')
            self.assertEqual(more.count(), 1)
            self.assertEqual(card.evaluate('el => el.classList.contains("popover")'), popover)
            for action in ('[data-act="close"]', '[data-prop="priority"]', '[data-prop="reminder"]'):
                expect(card.locator('.dc-top ' + action)).to_be_in_viewport(ratio=1)
            more.click()
            for label in ('创建副本', '打印', '导出', '删除'):
                expect(p.locator('.menu').get_by_text(label, exact=True)).to_be_in_viewport(ratio=1)
            p.keyboard.press('Escape')
            expect(p.locator('.menu')).to_have_count(0)
            expect(card).to_be_visible()
            card.locator('[data-act="close"]').click()
            expect(card).to_be_hidden()

    def test_keyboard(self):
        p = self.page
        key = p.keyboard.press
        p.emulate_media(reduced_motion='reduce')
        calendar = p.locator('#rail [data-view="smart:calendar"]')
        self.tab_to(calendar)
        key('Enter')
        expect(calendar).to_have_attribute('aria-current', 'page')
        key('Shift+Tab')
        expect(p.locator('.task-rail')).to_be_focused()
        key('Space')
        plan = p.locator('[data-view="smart:week"] .p-name')
        self.tab_to(plan)
        key('Enter')
        expect(p.locator('#tb-name')).to_have_text('计划')
        expect(plan).to_have_attribute('aria-current', 'page')
        select = p.locator('#tb-actions [data-act="select"]')
        self.tab_to(select)
        key('Enter')
        self.tab_to(p.locator('.select-check').first)
        key('Space')
        expect(p.locator('.batch-count')).to_have_text('已选 1 项')
        key('Escape')
        expect(select).to_be_focused()
        head = p.locator('[data-section]').first
        self.tab_to(head)
        key('Space')
        expect(head).to_have_attribute('aria-expanded', 'false')
        key('Enter')
        row = p.locator('.task-row').first
        title = row.locator('.task-title')
        task_id = row.get_attribute('data-id')
        self.tab_to(title)
        key('Enter')
        expect(p.locator('#detail-card')).to_be_visible()
        more = p.locator('#detail-card [data-act="more"]')
        self.tab_to(more, 6)
        key('Space')
        expect(p.locator('.menu-item').first).to_be_focused()
        self.tab_to(p.locator('.menu-item').filter(has_text='开始专注'), 7)
        key('Enter')
        expect(p.locator('.menu').last.locator('.menu-item').first).to_be_focused()
        key('Escape')
        expect(more).to_be_focused()
        key('Escape')
        expect(title).to_be_focused()
        key('Shift+Tab')
        expect(row.locator('[data-check]')).to_be_focused()
        key('Space')
        self.assertEqual(p.evaluate('id => DIDA.S.task(id).status', task_id), 2)
        expect(p.locator('#detail-card')).to_be_hidden()

    def test_mobile_panel_and_targets(self):
        p = self.page
        p.set_viewport_size({'width': 390, 'height': 844})
        toggle = p.locator('.tb-panel-toggle')
        self.tab_to(toggle, 10)
        p.keyboard.press('Enter')
        self.assertTrue(p.evaluate('document.activeElement.closest("#panel") !== null'))
        p.keyboard.press('Escape')
        expect(toggle).to_be_focused()
        expect(p.locator('#panel-backdrop')).to_be_hidden()
        row = p.locator('.task-row').first
        for control in ('[data-check]', '.row-more'):
            box = row.locator(control).bounding_box()
            self.assertGreaterEqual(min(box['width'], box['height']), 36)
        p.locator('#tb-actions [data-act="more"]').click()
        p.get_by_title('看板视图').click()
        self.tab_to(p.locator('.kb-title').first)
        p.keyboard.press('Space')
        expect(p.locator('.dc-title')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.locator('.kb-title').first).to_be_focused()


if __name__ == '__main__':
    unittest.main()
