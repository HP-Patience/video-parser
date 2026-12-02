"""Smoke test for the embedded full task app."""
import os
import subprocess
import sys
import time
import uuid
from urllib.parse import urljoin
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def main():
    port = '15101'
    env = dict(os.environ, VIDEO_PARSER_OPEN_BROWSER='0', PYTHONPATH=os.path.join(ROOT, 'backend'))
    python = os.path.join(ROOT, '.venv', 'Scripts', 'python.exe')
    server = subprocess.Popen([
        python, '-m', 'uvicorn', 'video_parser.web.app:app',
        '--host', '127.0.0.1', '--port', port, '--no-access-log',
    ], cwd=ROOT, env=env)
    try:
        for _ in range(80):
            try:
                with urlopen(f'http://127.0.0.1:{port}/health', timeout=1):
                    break
            except OSError:
                time.sleep(.15)
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            page = browser.new_page(viewport={'width': 1366, 'height': 900})
            page.goto(f'http://127.0.0.1:{port}/?page=todo')
            iframe = page.locator('.todo-app-frame')
            expect(iframe).to_be_visible()
            app = page.frame_locator('.todo-app-frame')
            expect(app.locator('#tb-name')).to_have_text('今天')
            app.locator('.kb-col, .task-row').first.wait_for()
            if app.locator('.kb-col').count():
                app.locator('[data-act="more"]').click()
                app.locator('.menu-icons button').first.click()
            expect(app.locator('.task-row').first).to_be_visible()
            assert app.locator('.task-row').count() >= 1
            for view_id in ('smart:calendar', 'smart:matrix', 'smart:pomodoro', 'smart:stats', 'smart:assistant'):
                expect(app.locator(f'.p-item[data-view="{view_id}"]')).to_have_count(1)
            expect(app.locator('.rail-item[title="习惯打卡"]')).to_have_count(0)
            expect(app.locator('.rail-item[title="倒数纪念日"]')).to_have_count(0)
            assert app.get_by_text('奖励', exact=True).count() == 0
            removed_state = app.locator('body').evaluate("""() => ({
                habits: Object.prototype.hasOwnProperty.call(window.DIDA.S.state, 'habits'),
                countdowns: Object.prototype.hasOwnProperty.call(window.DIDA.S.state, 'countdowns')
            })""")
            assert removed_state == {'habits': False, 'countdowns': False}

            app.locator('.p-item[data-view="smart:calendar"]').click()
            expect(app.locator('.cal-grid .cal-cell')).to_have_count(42)
            app.locator('[data-act="today"]').click()
            app.locator('.p-item[data-view="smart:matrix"]').click()
            expect(app.locator('.mx-quad')).to_have_count(4)
            app.locator('[data-act="today"]').click()
            app.locator('.p-item[data-view="smart:pomodoro"]').click()
            app.locator('[data-bind]').first.click()
            expect(app.locator('.bind-panel')).to_be_visible()
            expect(app.locator('.bind-panel [data-tab], .bind-panel [data-h]')).to_have_count(0)
            app.locator('body').evaluate("""() => {
                document.querySelector('.bind-panel')?.remove();
                window.DIDA.setView({ type: 'smart', id: 'today' });
            }""")

            app.locator('.p-more').first.dispatch_event('click')
            assert app.get_by_text('经验倍率', exact=True).count() == 0
            page.keyboard.press('Escape')

            title = '完整应用验证-' + uuid.uuid4().hex[:8]
            app.locator('#qa-input').fill(title)
            app.locator('#qa-input').press('Enter')
            expect(app.get_by_text(title, exact=True)).to_be_visible()
            expect(app.locator(f'.task-row:has-text("{title}")')).to_have_count(1)
            app.locator(f'.task-row:has-text("{title}")').first.click(button='right')
            expect(app.locator('.menu').last).to_be_visible()
            expect(app.get_by_text('复制链接', exact=True)).to_have_count(0)
            page.keyboard.press('Escape')

            drag_info = app.locator('body').evaluate("""() => {
                const groups = [...document.querySelectorAll('.rows')];
                const index = groups.findIndex((group) => group.querySelectorAll('.task-row').length >= 2);
                const rows = [...groups[index].querySelectorAll('.task-row')].slice(0, 2);
                return {
                    groupIndex: index,
                    ids: rows.map((row) => row.dataset.id),
                    projectIds: rows.map((row) => window.DIDA.S.task(row.dataset.id).projectId)
                };
            }""")
            drag_group = app.locator('.rows').nth(drag_info['groupIndex'])
            drag_rows = drag_group.locator('.task-row')
            first_box = drag_rows.nth(0).bounding_box()
            second_box = drag_rows.nth(1).bounding_box()
            page.mouse.move(first_box['x'] + first_box['width'] * 0.45, first_box['y'] + first_box['height'] / 2)
            page.mouse.down()
            page.mouse.move(
                second_box['x'] + second_box['width'] * 0.45,
                second_box['y'] + second_box['height'] * 0.8,
                steps=12,
            )
            page.mouse.up()
            page.wait_for_timeout(800)
            reordered_ids = drag_group.locator('.task-row').evaluate_all(
                '(rows) => rows.slice(0, 2).map((row) => row.dataset.id)'
            )
            drag_state = app.locator('body').evaluate("""() => ({
                sortMode: window.DIDA.S.settings.sortMode,
                dragSurface: !!document.querySelector('.task-drag-surface'),
                slot: !!document.querySelector('.task-drag-slot'),
                ghost: !!document.querySelector('.task-drag-ghost')
            })""")
            assert reordered_ids == [drag_info['ids'][1], drag_info['ids'][0]], {
                'before': drag_info['ids'],
                'after': reordered_ids,
                **drag_state,
            }

            page.reload()
            expect(iframe).to_be_visible()
            app.locator('.task-row').first.wait_for()
            persisted_ids = app.locator('.rows').nth(drag_info['groupIndex']).locator('.task-row').evaluate_all(
                '(rows) => rows.slice(0, 2).map((row) => row.dataset.id)'
            )
            assert persisted_ids == reordered_ids

            app.locator(f'.task-row:has-text("{title}")').first.click(button='right')
            app.get_by_text('放弃', exact=True).click()
            page.wait_for_timeout(500)
            abandoned_state = app.locator('body').evaluate("""() => {
                const task = window.DIDA.S.state.tasks.find((item) => item.title.startsWith('完整应用验证-'));
                return { abandoned: task.abandoned, completed: task.completedTime };
            }""")
            assert abandoned_state == {'abandoned': True, 'completed': None}
            app.locator('body').evaluate("() => window.DIDA.setView({ type: 'smart', id: 'abandoned' })")
            expect(app.locator(f'.task-row:has-text("{title}")')).to_have_count(1)
            app.locator('body').evaluate("() => window.DIDA.setView({ type: 'smart', id: 'completed' })")
            expect(app.locator(f'.task-row:has-text("{title}")')).to_have_count(0)
            app.locator('body').evaluate("() => window.DIDA.setView({ type: 'smart', id: 'abandoned' })")
            app.locator(f'.task-row:has-text("{title}")').first.click(button='right')
            app.get_by_text('恢复任务', exact=True).click()
            page.wait_for_timeout(300)
            restored_state = app.locator('body').evaluate("""() => {
                const task = window.DIDA.S.state.tasks.find((item) => item.title.startsWith('完整应用验证-'));
                return { abandoned: task.abandoned, status: task.status };
            }""")
            assert restored_state == {'abandoned': False, 'status': 0}

            app.locator('body').evaluate("() => window.DIDA.setView({ type: 'smart', id: 'stats' })")
            expect(app.locator('.stats-page')).to_be_visible()
            expect(app.locator('.stats-kpi')).to_have_count(4)
            expect(app.locator('.stats-trend-day')).to_have_count(7)
            app.locator('.stats-periods [data-period="30"]').click()
            expect(app.locator('.stats-trend-day')).to_have_count(30)
            app.locator('.stats-periods [data-period="all"]').click()
            expect(app.locator('.stats-trend-day')).to_have_count(12)

            app.locator('body').evaluate("() => window.DIDA.setView({ type: 'smart', id: 'assistant' })")
            expect(app.locator('.assistant-page')).to_be_visible()
            expect(app.locator('.assistant-message.assistant')).to_have_count(1)
            assistant_input = app.locator('[data-input]')
            assistant_input.fill('今天怎么安排')
            assistant_input.press('Enter')
            expect(app.locator('.assistant-message.user')).to_have_count(1)
            expect(app.locator('.assistant-message.assistant')).to_have_count(2)
            assistant_title = '助手验证-' + uuid.uuid4().hex[:8]
            assistant_input.fill(f'新增 明天下午3点 {assistant_title} #助手 !!')
            assistant_input.press('Enter')
            expect(app.get_by_text(assistant_title, exact=True)).to_be_visible()
            assistant_saved = app.locator('body').evaluate("""() => {
                return window.DIDA.S.state.tasks
                    .filter((item) => item.title.includes('助手验证-') || (item.tags || []).includes('助手'))
                    .map((item) => ({ title: item.title, priority: item.priority, tags: item.tags }));
            }""")
            assert len(assistant_saved) == 1, assistant_saved
            assert assistant_saved[0]['priority'] == 2, assistant_saved
            assert assistant_saved[0]['tags'] == ['助手'], assistant_saved
            app.locator('body').evaluate("() => window.DIDA.setView({ type: 'smart', id: 'today' })")

            app.locator('[data-act="more"]').click()
            app.locator('.menu-icons button').nth(1).click()
            expect(app.locator('.kb-col').first).to_be_visible()
            assert app.locator('.kb-col').count() >= 3
            expect(app.locator(f'.kb-card:has-text("{title}")')).to_have_count(1)

            emptied_project = app.locator('body').evaluate("""async () => {
                const S = window.DIDA.S;
                const source = S.addProject(`空列验证-${Date.now()}`, '#4772FA');
                const task = S.addTask({ title: `空列任务-${Date.now()}`, projectId: source.id });
                S.moveToProject(task.id, S.inboxId());
                await S.save();
                window.DIDA.refreshAll();
                return source.id;
            }""")
            emptied_column = app.locator(f'.kb-col[data-col="{emptied_project}"]')
            expect(emptied_column).to_be_visible()
            expect(emptied_column.locator('.cnt')).to_have_text('0')

            page.wait_for_timeout(100)
            addbar = app.locator('#addbar').evaluate('el => el.getBoundingClientRect().toJSON()')
            tools = app.locator('#view-tools').evaluate('el => el.getBoundingClientRect().toJSON()')
            kanban = app.locator('.kanban').evaluate('el => el.getBoundingClientRect().toJSON()')
            columns = app.locator('.kb-col').all()
            last = columns[-1].evaluate('el => el.getBoundingClientRect().toJSON()')
            panel_box = app.locator('#panel').evaluate('el => el.getBoundingClientRect().toJSON()')
            assert panel_box['width'] > 0
            assert addbar['x'] >= panel_box['x'] + panel_box['width'] - 1
            assert abs((addbar['y'] + addbar['height'] / 2) - (tools['y'] + tools['height'] / 2)) <= 5
            assert last['x'] + last['width'] >= kanban['x'] + kanban['width'] - 26

            app.locator(f'.kb-card:has-text("{title}")').click()
            expect(app.locator('#detail-card')).to_be_visible()
            app.locator('#detail-card [data-act="more"]').last.click()
            expect(app.locator('.menu').last).to_be_visible()
            expect(app.get_by_text('复制链接', exact=True)).to_have_count(0)
            page.keyboard.press('Escape')

            app.locator('[data-act="display"]').click()
            expect(app.locator('.display-modal [data-s="popover"]')).to_have_class('on')
            app.locator('.display-modal [data-s="sidebar"]').click()
            page.wait_for_timeout(500)
            page.reload()
            expect(iframe).to_be_visible()
            app.locator('.kb-col, .task-row').first.wait_for()
            app.locator('[data-act="display"]').click()
            expect(app.locator('.display-modal [data-s="sidebar"]')).to_have_class('on')
            app.locator('.display-modal [data-s="popover"]').click()
            page.wait_for_timeout(500)

            page.wait_for_timeout(800)
            iframe_url = iframe.get_attribute('src')
            state = page.request.get(urljoin(iframe_url, 'api/state')).json()
            saved = next(task for task in state['tasks'] if task['title'] == title)
            assert saved['status'] == 0
            assert state['settings']['sortMode'] == 'manual'
            saved_by_id = {task['id']: task for task in state['tasks']}
            assert [saved_by_id[task_id]['projectId'] for task_id in drag_info['ids']] == drag_info['projectIds']

            for action in ('display', 'sort', 'more'):
                expect(app.locator(f'[data-act="{action}"]').first).to_be_attached()
            assert app.locator('[data-act="rpg"]').count() == 0
            assert app.locator('[data-view="smart:player"]').count() == 0
            assert app.locator('[data-view="smart:reward"]').count() == 0
            assert app.locator('.rpg-chip').count() == 0

            outer_theme = page.evaluate('document.documentElement.dataset.theme')
            if outer_theme != 'dark':
                page.get_by_role('button', name='切换到深色主题').click()
            expect(page.frame_locator('.todo-app-frame').locator('body')).to_have_attribute('data-theme', 'dark')
            if outer_theme != 'dark':
                page.get_by_role('button', name='切换到浅色主题').click()
                expect(page.frame_locator('.todo-app-frame').locator('body')).to_have_attribute('data-theme', 'light')

            page.set_viewport_size({'width': 390, 'height': 844})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == '__main__':
    main()
