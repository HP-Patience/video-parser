"""Smoke test for the embedded full task app."""
import os
import subprocess
import sys
import time
import uuid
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
            if app.locator('.kb-col').count():
                app.locator('[data-act="more"]').click()
                app.locator('.menu-icons button').first.click()
            expect(app.locator('.task-row').first).to_be_visible()
            assert app.locator('.task-row').count() >= 16
            for title in ('日历', '四象限', '习惯打卡', '滴答助手', '倒数纪念日', '番茄专注', '奖励（金币兑换）'):
                expect(app.locator(f'.rail-item[title="{title}"]')).to_have_count(1)

            title = '完整应用验证-' + uuid.uuid4().hex[:8]
            app.locator('#qa-input').fill(title)
            app.locator('#qa-input').press('Enter')
            expect(app.get_by_text(title, exact=True)).to_be_visible()
            expect(app.locator(f'.task-row:has-text("{title}")')).to_have_count(1)

            app.locator('[data-act="more"]').click()
            app.locator('.menu-icons button').nth(1).click()
            expect(app.locator('.kb-col').first).to_be_visible()
            assert app.locator('.kb-col').count() >= 3
            expect(app.locator(f'.kb-card:has-text("{title}")')).to_have_count(1)
            app.locator(f'.kb-card:has-text("{title}")').click()
            expect(app.locator('#detail-card')).to_be_visible()

            page.wait_for_timeout(800)
            iframe_url = iframe.get_attribute('src')
            state = page.request.get(iframe_url + 'api/state').json()
            saved = next(task for task in state['tasks'] if task['title'] == title)
            assert saved['status'] == 0

            for action in ('display', 'sort', 'more', 'rpg'):
                expect(app.locator(f'[data-act="{action}"]').first).to_be_attached()

            page.set_viewport_size({'width': 390, 'height': 844})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == '__main__':
    main()
