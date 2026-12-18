"""P0 smoke checks for the embedded todo experience."""
import os
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[2]


def check_boundaries(page):
    result = page.evaluate('''async () => {
        const {renderList} = await import('/js/views/list.js');
        const {S, view} = window.DIDA;
        const original = S.state.tasks;
        const day = new Date();
        day.setHours(0,0,0,0);
        const next = new Date(day);
        next.setDate(day.getDate()+8);
        const box = document.createElement('div');
        const render = searchQuery => renderList(box, {view, searchQuery, collapsedSections:new Set()});
        try {
            S.state.tasks = [+day-1, +day, +next-1, +next].map((dueDate,i) => ({
                id:String(i), title:'边界'+i, dueDate, allDay:true, status:0, tags:[]
            }));
            render('边界');
            const groups = [...box.querySelectorAll('.list-section')].map(g =>
                [g.dataset.group, g.querySelector('.s-count').textContent, g.querySelector('.task-title').textContent]);
            render('边界0');
            const single = box.querySelectorAll('.list-section').length;
            render('不存在');
            return [groups, single, box.innerText || box.textContent];
        } finally { S.state.tasks = original; }
    }''')
    assert result == [[['overdue', '1', '边界0'], ['today', '1', '边界1'], ['week-ahead', '1', '边界2']],
                      1, '没有匹配的任务'], result


def check_empty_board(page):
    page.locator('[data-view="smart:inbox"]').click()
    page.locator('#tb-actions [data-act="more"]').click()
    page.get_by_title('看板视图').click()
    for group in ('tag', 'priority', 'date', 'project'):
        page.locator(f'[data-g="{group}"]').click()
        expect(page.locator('.kb-col')).to_have_count(0)
        expect(page.locator('.kb-empty')).to_be_visible()
    page.locator('.kb-empty button').click()
    expect(page.locator('#qa-input')).to_be_focused()
    page.locator('#qa-input').fill('空看板新建')
    page.locator('#qa-input').press('Enter')
    expect(page.locator('.kb-card')).to_contain_text('空看板新建')
    assert page.evaluate('window.DIDA.S.save()')


def check_batch(page):
    ids = page.evaluate('''() => {
        const {S, refreshAll} = window.DIDA;
        const due = new Date();
        due.setDate(due.getDate() - 4);
        due.setHours(15, 35, 0, 0);
        const a = S.addTask({title:'批量 A', dueDate:+due, allDay:false, content:'保留', tags:['测试'],
            repeat:{freq:'DAILY'}, reminders:[{id:'alarm', at:+due-900000}]});
        const b = S.addTask({title:'批量 B', dueDate:+due});
        const child = S.addTask({title:'子项', parentId:a.id});
        refreshAll();
        return [a.id,b.id,child.id];
    }''')

    def tasks():
        return page.evaluate('ids => ids.map(id => window.DIDA.S.task(id))', ids)

    def submit(action, label=None):
        page.locator('[data-act="select"]').click()
        for key in ids[:2]:
            page.locator(f'[data-id="{key}"] .select-check').check()
        expect(page.locator('.batch-count')).to_have_text('已选 2 项')
        with page.expect_response(lambda r: r.request.method == 'PUT') as saved:
            page.locator(f'[data-batch-action="{action}"]').click()
            if label:
                page.locator('.menu-item').filter(has_text=label).click()
            else:
                page.locator('[data-yes]').click()
        assert saved.value.ok

    page.evaluate('window.DIDA.S.save()')
    submit('date', '顺延到今天')
    assert page.locator('[data-group="today"] .task-title').count() == 8
    submit('priority', '紧急且重要')
    submit('move', '学习')
    submit('date', '顺延到明天')
    page.reload(wait_until='networkidle')
    a, b, child = tasks()
    assert child['parentId'] == a['id'] and a['repeat'] == {'freq': 'DAILY'}
    assert (a['title'], a['content'], a['tags']) == ('批量 A', '保留', ['测试'])
    assert all(t['priority'] == 3 and t['projectId'] == 'p_study' and t['status'] == 0 for t in (a,b))
    assert a['dueDate'] - a['reminders'][0]['at'] == 900000
    assert a['dueDate'] - b['dueDate'] == (15*60+35)*60000 and b['allDay'] and not a['allDay']
    page.locator('[data-section="week-ahead"]').click()
    submit('date', '移除日期')
    assert all(t['dueDate'] is None and not t['reminders'] for t in tasks()[:2])
    page.locator('[data-view="project:p_study"]').click()
    submit('delete')
    page.reload(wait_until='networkidle')
    page.get_by_role('button', name='归档与恢复').click()
    page.locator('[data-view="smart:trash"]').click()
    expect(page.locator('[data-act="select"]')).to_have_count(0)
    expect(page.locator('.task-row')).to_have_count(2)
    page.locator(f'[data-id="{ids[0]}"]').click(button='right')
    page.get_by_text('恢复', exact=True).click()
    assert page.evaluate('window.DIDA.S.save()')
    page.reload(wait_until='networkidle')
    a, b, child = tasks()
    assert not a['deleted'] and b['deleted'] and child['parentId'] == a['id']


def check_dates(page):
    page.set_viewport_size({'width': 2000, 'height': 900})
    page.locator('[data-g="date"]').click()
    card = page.locator('[data-col="today"] .kb-card').filter(has_text='晨跑')
    key = card.get_attribute('data-id')
    read = lambda: page.evaluate('id => window.DIDA.S.task(id)', key)
    original = read()
    def drag(target):
        src = page.locator(f'.kb-card[data-id="{key}"]').bounding_box()
        dest = page.locator(f'[data-col="{target}"]').bounding_box()
        page.mouse.move(src['x']+60, src['y']+20)
        page.mouse.down()
        page.mouse.move(dest['x']+60, dest['y']+70, steps=15)
        page.mouse.up()
        expect(page.locator('.task-drag-ghost')).to_have_count(0)
    for target in ('overdue', 'week', 'later'):
        drag(target)
        expect(page.locator('.menu [data-ok]')).to_be_visible()
        page.keyboard.press('Escape')
        assert read() == original
    drag('tomorrow')
    assert page.evaluate('ts => new Date(ts).getHours()', read()['dueDate']) == 7
    expect(page.locator(f'[data-col="tomorrow"] [data-id="{key}"]')).to_have_count(1)
    drag('today')
    assert read()['dueDate'] == original['dueDate']
    drag('overdue')
    page.locator('.menu [data-nav="-1"]').click()
    page.locator('.menu [data-day]').nth(10).click()
    page.locator('.menu [data-ok]').click()
    expect(page.locator(f'[data-col="overdue"] [data-id="{key}"]')).to_have_count(1)


@contextmanager
def todo_server():
    with tempfile.TemporaryDirectory() as data_dir:
        env = dict(os.environ, DIDA_DATA_DIR=data_dir, DIDA_PORT='0')
        server = subprocess.Popen(['node', 'server.js'], cwd=ROOT / 'todo_app', env=env)
        try:
            for _ in range(80):
                if (Path(data_dir) / 'port.txt').exists():
                    break
                time.sleep(.05)
            port = int((Path(data_dir) / 'port.txt').read_text())
            yield f'http://127.0.0.1:{port}/'
        finally:
            server.terminate()
            server.wait(timeout=10)


def main():
    with todo_server() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={'width': 1366, 'height': 850})
        page.set_default_timeout(3500)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
        page.goto(url, wait_until='networkidle')

        groups = page.locator('.list-section').evaluate_all(
            '(sections) => sections.map(section => section.dataset.group)'
        )
        assert groups[:2] == ['overdue', 'today'], groups
        expect(page.locator('#tb-count')).to_have_text('6')
        week = page.locator('.list-section[data-group="week-ahead"]')
        expect(week.locator('.rows')).to_be_hidden()

        initial = page.evaluate('window.DIDA.S.state.tasks.map(t => [t.id, t.dueDate])')
        check_boundaries(page)
        check_empty_board(page)
        page.locator('.rail-item.task-rail').click()
        check_batch(page)

        page.locator('.rail-item.task-rail').click()
        page.locator('[data-act="more"]').click()
        page.locator('.menu-icons button').nth(1).click()
        expect(page.locator('.kb-col')).to_have_count(4)

        kanban = page.locator('.kanban')
        for width in (1440, 1180, 768, 390):
            page.set_viewport_size({'width': width, 'height': 844})
            assert page.locator('.kb-col').first.bounding_box()['width'] >= 260
            assert page.locator('#addbar-wrap').evaluate('el => el.scrollWidth <= el.clientWidth')
            assert page.locator('.kb-card').evaluate_all('xs => xs.every(x => x.scrollWidth <= x.clientWidth)')
        assert kanban.evaluate('element => element.scrollWidth > element.clientWidth')
        kanban.evaluate('el => el.scrollLeft = el.scrollWidth')
        expect(page.locator('.kb-col').last).to_be_in_viewport()
        expect(page.locator('[data-g="date"]')).to_be_in_viewport()
        page.locator('.kb-col').last.locator('.kb-card').first.click()
        expect(page.locator('#detail-card')).to_be_visible()
        page.keyboard.press('Escape')
        page.locator('#tb-actions [data-act="more"]').click()
        page.get_by_text('显示空列', exact=True).click()
        assert page.evaluate('window.DIDA.S.save()')
        page.reload(wait_until='networkidle')
        expect(page.locator('.kb-col')).to_have_count(6)
        check_dates(page)
        assert page.evaluate('window.DIDA.S.save()')
        backup = page.request.get(page.url + 'api/backups').json()['backups'][-1]
        restored = page.request.post(page.url + 'api/backups/restore', data={'name': backup['name']})
        assert restored.ok
        page.reload(wait_until='networkidle')
        assert page.evaluate('window.DIDA.S.state.tasks.map(t => [t.id, t.dueDate])') == initial
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
