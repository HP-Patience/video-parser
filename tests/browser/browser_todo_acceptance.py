"""Final todo regressions. Use VIDEO_PARSER_TEST_OUTPUT to retain review screenshots."""
import os
from pathlib import Path
import unittest

from playwright.sync_api import expect

if __package__:
    from .browser_todo_p1 import TodoBrowserCase
else:
    from browser_todo_p1 import TodoBrowserCase


class TodoAcceptance(TodoBrowserCase):
    def capture(self, name):
        if folder := os.environ.get('VIDEO_PARSER_TEST_OUTPUT'):
            self.page.screenshot(path=Path(folder) / f'todo-{name}.png', animations='disabled')

    def save_and_reload(self, action):
        p = self.page
        with p.expect_response(lambda r: r.request.method == 'PUT' and r.url.endswith('/api/state')) as saved:
            action()
        self.assertTrue(saved.value.ok)
        p.reload(wait_until='networkidle')

    def test_lifecycle(self):
        p = self.page
        p.emulate_media(reduced_motion='reduce')
        p.locator('#qa-input').fill('验收初稿')
        self.save_and_reload(lambda: p.locator('#qa-input').press('Enter'))
        row = p.locator('.task-row').filter(has_text='验收初稿')
        task_id = row.get_attribute('data-id')
        row.locator('.task-title').click()
        self.save_and_reload(lambda: p.locator('.dc-title').fill('验收定稿'))
        task = p.locator(f'.task-row[data-id="{task_id}"]')
        expect(task.locator('.task-title')).to_have_text('验收定稿')
        self.save_and_reload(task.locator('[data-check]').click)
        p.locator('[data-completed-toggle]').click()
        expect(task.locator('[data-check]')).to_have_attribute('aria-pressed', 'true')
        self.save_and_reload(task.locator('[data-check]').click)
        expect(task.locator('[data-check]')).to_have_attribute('aria-pressed', 'false')
        task.locator('.task-title').click()
        p.locator('#detail-card [data-act="more"]').click()
        p.locator('.menu').get_by_text('删除', exact=True).click()
        self.save_and_reload(p.locator('[data-yes]').click)
        expect(task).to_have_count(0)
        p.get_by_role('button', name='归档与恢复').click()
        p.locator('[data-view="smart:trash"]').click()
        expect(task).to_contain_text('验收定稿')
        task.click(button='right')
        self.save_and_reload(p.get_by_text('恢复', exact=True).click)
        expect(task.locator('.task-title')).to_have_text('验收定稿')

    def test_repeat(self):
        p = self.page
        task_id, due, tomorrow = p.evaluate('''async () => {
            const {S, refreshAll} = DIDA;
            const today = new Date(); today.setHours(23,45,0,0);
            const t = S.addTask({title:'每日验收', dueDate:+today, startDate:+today, allDay:false,
                repeat:{freq:'DAILY'}, reminders:[{id:'early', at:+today-900000}]});
            refreshAll(); await S.save();
            return [t.id, +today, today.setDate(today.getDate()+1)];
        }''')
        self.save_and_reload(p.locator(f'[data-id="{task_id}"] [data-check]').click)
        p.locator('[data-section="week-ahead"]').click()
        expect(p.locator(f'[data-id="{task_id}"]')).to_contain_text('明天 23:45')
        active, history = p.evaluate('DIDA.S.state.tasks.filter(t => t.title === "每日验收").sort((a,b)=>a.status-b.status)')
        self.assertEqual((history['status'], history['dueDate'], history['repeat'], history['reminders']), (2, due, None, []))
        self.assertEqual((active['status'], active['startDate'], active['dueDate']), (0, tomorrow, tomorrow))
        self.assertEqual(active['reminders'][0]['at'], tomorrow - 900000)

    def test_reduced_motion_board(self):
        p = self.page
        p.emulate_media(reduced_motion='reduce')
        p.set_viewport_size({'width': 1440, 'height': 900})
        p.locator('#tb-actions [data-act="more"]').click()
        p.get_by_title('看板视图').click()
        task_id = p.locator('.kb-card').filter(has_text='晨跑').get_attribute('data-id')
        card = p.locator(f'.kb-card[data-id="{task_id}"]')
        for group, target in [('project', 'p_study'), ('priority', '3'), ('date', 'tomorrow')]:
            p.locator(f'[data-g="{group}"]').click()
            col = p.locator(f'[data-col="{target}"]')
            src = card.locator('.kb-title').bounding_box()
            dest = col.bounding_box()
            p.mouse.move(src['x']+8, src['y']+8)
            p.mouse.down()
            p.mouse.move(dest['x']+65, dest['y']+70, steps=15)
            p.mouse.up()
            expect(col.locator(f'[data-id="{task_id}"]')).to_be_visible()
            expect(p.locator('.task-drag-slot, .task-drag-ghost')).to_have_count(0)
        self.assertTrue(p.evaluate('DIDA.S.save()'))
        p.reload(wait_until='networkidle')
        saved = p.evaluate('id => DIDA.S.task(id)', task_id)
        self.assertEqual((saved['projectId'], saved['priority']), ('p_study', 3))
        expect(card.locator('.date')).to_have_text('明天 07:00')
        card.click()
        expect(p.locator('.dc-title')).to_have_value('晨跑 3 公里')
        p.keyboard.press('Escape')
        expect(p.locator('#detail-card')).to_be_hidden()

    def test_detail_breakpoint(self):
        p = self.page
        p.set_viewport_size({'width': 1180, 'height': 820})
        card = p.locator('#detail-card')
        for mode in ('sidebar', 'popover'):
            p.get_by_title('显示设置').click()
            p.locator(f'.display-modal [data-s="{mode}"]').click()
            p.keyboard.press('Escape')
            p.locator('.task-title').first.click()
            expect(card).to_have_css('position', 'fixed' if mode == 'popover' else 'static')
            expect(card).to_be_in_viewport(ratio=1)
            self.capture(mode)
            if mode == 'sidebar':
                p.set_viewport_size({'width': 1179, 'height': 820})
                expect(card).to_have_css('position', 'fixed')
                p.set_viewport_size({'width': 1180, 'height': 820})
                expect(card).to_have_css('position', 'static')
            p.keyboard.press('Escape')

    def test_desktop_views(self):
        p = self.page
        p.set_viewport_size({'width': 1440, 'height': 900})
        for theme in ('light', 'dark'):
            p.goto(p.url.split('?')[0] + '?theme=' + theme, wait_until='networkidle')
            expect(p.locator('body')).to_have_attribute('data-theme', theme)
            p.locator('.task-rail').click()
            for view, selector, count in [('list', '.task-row:visible', 8), ('kanban', '.kb-col', 4),
                                          ('calendar', '.cal-cell', 42), ('matrix', '.mx-quad', 4)]:
                if view in ('list', 'kanban'):
                    p.locator('#tb-actions [data-act="more"]').click()
                    p.get_by_title('列表视图' if view == 'list' else '看板视图').click()
                else:
                    p.locator(f'[data-view="smart:{view}"]').click()
                expect(p.locator(selector)).to_have_count(count)
                self.capture(f'{theme}-{view}')
                self.assertTrue(p.locator(selector).evaluate_all('''items => items.every((item, i) => {
                    const a = item.getBoundingClientRect();
                    return a.left >= 0 && a.right <= innerWidth && a.bottom <= innerHeight &&
                        items.slice(0,i).every(other => {
                            const b = other.getBoundingClientRect();
                            return a.left >= b.right || a.top >= b.bottom || a.right <= b.left || a.bottom <= b.top;
                        });
                })'''), (theme, view))

    def test_theme_contrast(self):
        p = self.page
        for theme in ('light', 'dark'):
            p.goto(p.url.split('?')[0] + '?theme=' + theme, wait_until='networkidle')
            for selector, minimum in [('.task-title', 4.5), ('.task-meta .date', 4.5), ('.task-meta-list', 4.5),
                                      ('.prio-flag path', 3), ('#tb-actions button', 3),
                                      ('[data-section="overdue"] span:nth-child(2)', 4.5)]:
                ratios = p.locator(selector + ':visible').evaluate_all(r'''elements => {
                    function luminance(color) {
                        const channels = color.match(/\d+/g).slice(0,3).map(v => v/255)
                            .map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
                        return channels[0]*.2126 + channels[1]*.7152 + channels[2]*.0722;
                    }
                    const bg = luminance(getComputedStyle(document.body).backgroundColor);
                    return elements.map(el => {
                        const style = getComputedStyle(el);
                        const fg = luminance(el.matches('path') ? style.fill : style.color);
                        return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);
                    });
                }''')
                with self.subTest(theme=theme, selector=selector):
                    self.assertGreaterEqual(min(ratios), minimum)


if __name__ == '__main__':
    unittest.main()
