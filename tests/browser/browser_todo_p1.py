"""Navigation, global search and calendar checks against disposable todo stores."""
import unittest

from playwright.sync_api import expect, sync_playwright

if __package__:
    from .browser_todo_p0 import todo_server
else:
    from browser_todo_p0 import todo_server


class TodoBrowserCase(unittest.TestCase):
    def setUp(self):
        url = self.enterContext(todo_server())
        browser = self.enterContext(sync_playwright()).chromium.launch()
        self.addCleanup(browser.close)
        self.page = browser.new_page(viewport={'width': 1366, 'height': 850})
        self.page.set_default_timeout(3000)
        self.errors = []
        self.page.on('pageerror', lambda err: self.errors.append(str(err)))
        self.page.on('console', lambda msg: self.errors.append(msg.text) if msg.type == 'error' else None)
        self.page.goto(url, wait_until='networkidle')

    def tearDown(self):
        self.assertFalse(self.errors)


class TodoP1(TodoBrowserCase):
    def test_sidebar_groups_use_compact_empty_states(self):
        p = self.page
        state = p.evaluate('''() => {
            const {S, refreshAll} = window.DIDA;
            S.state.tasks = [];
            S.state.projects = S.state.projects.filter((project) => project.isInbox);
            S.state.tags = [];
            S.state.filters = [];
            refreshAll();
            return {
                projects: document.querySelector('[data-group="projects"] .p-group-body').textContent.trim(),
                tags: document.querySelector('[data-group="tags"] .p-group-body').textContent.trim(),
                filters: document.querySelector('[data-group="filters"] .p-group-body').textContent.trim(),
                hints: document.querySelectorAll('.p-hint').length
            };
        }''')
        self.assertEqual(state, {
            'projects': '暂无清单',
            'tags': '暂无标签',
            'filters': '暂无过滤器',
            'hints': 0
        })

    def test_task_list_does_not_expand_subtasks(self):
        p = self.page
        parent_id = p.evaluate('''() => {
            const {S, refreshAll} = window.DIDA;
            const parent = S.addTask({title: '列表父任务', dueDate: Date.now()});
            S.addTask({title: '列表子任务', parentId: parent.id});
            refreshAll();
            return parent.id;
        }''')

        p.locator(f'.task-row[data-id="{parent_id}"]').click()
        expect(p.locator('.task-row.selected .task-children')).to_have_count(0)
        expect(p.locator('#detail-card')).to_contain_text('列表子任务')
        expect(p.locator('#detail-card')).to_contain_text('子任务')

    def test_display(self):
        p = self.page
        for key in ('smart:today', 'project:p_work', 'tag:重要', 'filter:f1', 'smart:today'):
            p.locator(f'.p-item[data-view="{key}"]').click()
            p.get_by_title('显示设置', exact=True).click()
            expect(p.locator('.display-modal')).to_be_visible()
            p.keyboard.press('Escape')
            p.locator('#tb-actions [data-act="more"]').click()
            for label in ('显示设置', '显示详细'):
                self.assertEqual(p.locator('.menu').get_by_text(label, exact=True).count(), 0, label)
            if key == 'smart:today' and not p.locator('.kanban').count():
                p.get_by_title('看板视图').click()
                expect(p.locator('.kanban')).to_be_visible()
            else:
                p.keyboard.press('Escape')
        self.assertFalse(p.evaluate('"showDetail" in DIDA.S.settings'))

    def test_add_input_has_no_blue_focus_outline(self):
        input_ = self.page.locator('#qa-input')
        input_.focus()
        expect(input_).to_have_css('outline-style', 'none')

    def test_task_inputs_have_no_blue_focus_border(self):
        p = self.page
        p.locator('.task-row').filter(has_text='写产品').first.click()
        title = p.locator('#detail-card .dc-title')
        title.focus()
        expect(title).to_have_css('outline-style', 'none')
        p.locator('#detail-card [data-md="edit"]').click()
        editor = p.locator('#detail-card .md-editor')
        editor.focus()
        expect(editor).to_have_css('outline-style', 'none')
        self.assertNotEqual(editor.evaluate('el => getComputedStyle(el).borderColor'), 'rgb(71, 114, 250)')

    def test_navigation(self):
        p = self.page
        self.assertTrue(p.locator('[data-view="smart:week"]').is_visible())
        p.locator('[data-view="smart:week"]').click()
        expect(p.locator('#tb-name')).to_have_text('计划')
        expect(p.locator('#content')).to_contain_text('周会')
        expect(p.locator('#content')).not_to_contain_text('报销单')
        p.locator('#tb-actions [data-act="more"]').click()
        p.locator('.menu').get_by_text('所有', exact=True).click()
        expect(p.locator('#content')).to_contain_text('报销单')
        p.keyboard.press('Control+k')
        labels = p.locator('#palette .palette-item').filter(has_text='前往').locator('span:nth-child(2)')
        self.assertCountEqual(labels.all_text_contents(), ['收集箱', '今天', '计划', '所有', '日历', '四象限',
                                                         '番茄专注', '统计', '已完成', '已放弃', '垃圾桶'])
        p.locator('.palette-input').fill('计划')
        p.keyboard.press('Enter')
        expect(p.locator('#tb-name')).to_have_text('计划')

    def test_non_task_views_hide_task_panel(self):
        p = self.page
        for view_id in ('calendar', 'matrix', 'pomodoro', 'stats'):
            p.locator(f'.rail-item[data-view="smart:{view_id}"]').click()
            expect(p.locator('#panel')).to_be_hidden()
            expect(p.locator('.tb-panel-toggle')).to_have_count(0)

        p.locator('.rail-item.task-rail').click()
        expect(p.locator('#panel')).to_be_visible()
        expect(p.locator('.tb-panel-toggle')).to_have_count(1)

    def test_archive(self):
        p = self.page
        p.evaluate('''() => {
            DIDA.S.addTask({title:'放弃测试', status:2, abandoned:true});
            DIDA.S.addTask({title:'删除测试', deleted:true});
            DIDA.refreshAll();
        }''')
        toggle = p.get_by_role('button', name='归档与恢复')
        self.assertTrue(toggle.is_visible())
        expect(toggle).to_have_attribute('aria-expanded', 'false')
        toggle.click()
        for key, count in [('abandoned', 1), ('completed', 3), ('trash', 1)]:
            item = p.locator(f'.p-item[data-view="smart:{key}"]')
            expect(item.locator('.p-count')).to_have_text(str(count))
            item.click()
            expect(p.locator('.task-row')).to_have_count(count)
            if key == 'abandoned':
                p.locator('.task-row').click(button='right')
                p.get_by_text('恢复任务', exact=True).click()
                expect(p.locator('.task-row')).to_have_count(0)
        p.locator('#tb-actions [data-act="more"]').click()
        p.get_by_text('清空垃圾桶', exact=True).click()
        p.locator('[data-yes]').click()
        expect(p.locator('.task-row')).to_have_count(0)
        p.set_viewport_size({'width': 390, 'height': 844})
        panel = p.locator('.tb-panel-toggle')
        panel.click()
        p.keyboard.press('Escape')
        expect(panel).to_have_attribute('aria-expanded', 'false')
        panel.click()
        p.locator('[data-view="smart:today"]').click()
        expect(p.locator('#panel-backdrop')).to_be_hidden()
        p.locator('.task-row').first.click()
        expect(p.locator('#detail-card')).to_be_visible()

    def test_search(self):
        p = self.page
        p.locator('[data-view="filter:f1"]').click()
        search = p.locator('[data-act="search"]')
        self.assertTrue(search.is_visible())
        search.click()
        field = p.locator('.search-panel input')
        expect(field).to_be_focused()
        field.fill('站会同步')
        for text in ('已完成', '工作', '今天', '09:00'):
            expect(p.locator('.sc-body [data-task]')).to_contain_text(text)
        field.press('Enter')
        expect(p.locator('.dc-title')).to_have_value('站会同步进展')
        p.keyboard.press('Escape')
        expect(p.locator('#tb-name')).to_have_text('高优先级未安排')
        p.set_viewport_size({'width': 390, 'height': 844})
        for key, query, result, name in [('Control+f', '工作', 'proj', '工作'), ('/', '重要', 'tag', '#重要')]:
            p.keyboard.press(key)
            field.fill(query)
            p.locator(f'.sc-body [data-{result}]').click()
            expect(p.locator('#tb-name')).to_contain_text(name)
            p.get_by_role('button', name='返回原视图').click()
            expect(p.locator('#tb-name')).to_have_text('高优先级未安排')
        search.click()
        field.fill('没有这条记录98765')
        expect(p.locator('.sc-body')).to_contain_text('没有匹配')
        field.press('Escape')
        expect(p.locator('.search-panel')).to_have_count(0)

    def test_agenda(self):
        p = self.page
        p.clock.set_fixed_time('2026-12-30T12:00:00')
        p.reload(wait_until='networkidle')
        p.evaluate('''() => {
            const {S} = DIDA;
            S.state.tasks = [];
            const add = (d, title, opts) => S.addTask({title, dueDate:+new Date(2026,11,d), ...opts});
            add(29,'昨天'); add(30,'全天任务'); add(30,'另一项'); add(30,'第三项');
            add(30,'月历溢出',{status:2}); add(30,'放弃',{status:2,abandoned:true});
            add(30,'已删除',{deleted:true}); add(30,'子任务',{parentId:'x'});
            add(36,'跨年',{allDay:false,dueDate:+new Date(2027,0,5,23,59)});
            add(37,'第八天'); add(60,'下次安排');
            DIDA.refreshAll();
        }''')
        p.locator('[data-view="smart:calendar"]').click()
        self.assertTrue(p.get_by_role('button', name='日程', exact=True).is_visible())
        p.get_by_role('button', name='日程', exact=True).click()
        expect(p.locator('.ag-row')).to_have_count(5)
        expect(p.locator('.agenda')).to_contain_text('23:59')
        expect(p.locator('.agenda')).to_contain_text('跨年')
        p.locator('[data-nav="1"]').click()
        expect(p.locator('.ag-row')).to_contain_text('第八天')
        self.assertIn(p.locator('#tb-count').inner_text(), ('', '1'))
        p.locator('[data-act="search"]').click()
        p.locator('.search-panel input').fill('工作')
        p.locator('.sc-body [data-proj]').click()
        p.get_by_role('button', name='返回原视图').click()
        expect(p.locator('.ag-row')).to_contain_text('第八天')
        p.locator('[data-nav="1"]').click()
        p.get_by_role('button', name='下次安排', exact=False).click()
        expect(p.locator('.ag-row')).to_contain_text('下次安排')
        p.locator('[data-today]').click()
        p.set_viewport_size({'width': 390, 'height': 844})
        p.get_by_role('button', name='月历', exact=True).click()
        expect(p.locator('.cal-cell')).to_have_count(42)
        p.locator('.cal-cell.today .cal-more').click()
        expect(p.locator('.ag-day').first.locator('.ag-row')).to_have_count(4)
        p.get_by_text('月历溢出', exact=True).click()
        expect(p.locator('.dc-title')).to_have_value('月历溢出')
        p.keyboard.press('Escape')
        self.assertTrue(p.locator('#content').evaluate('el => el.scrollWidth <= el.clientWidth'))
        p.get_by_role('button', name='月历', exact=True).click()
        p.locator('.cal-cell:not(.other) .cal-day').get_by_text('31', exact=True).click()
        expect(p.locator('.ag-day').first).to_contain_text('暂无安排')


if __name__ == '__main__':
    unittest.main()
