"""Regression checks for the task-center information architecture."""
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
URL = os.environ.get('FRONTEND_LAYOUT_URL', 'http://127.0.0.1:15001')


def main():
    project_id = 'a' * 32
    jobs = [
        {'id': '1' * 32, 'kind': 'video', 'state': 'running', 'phase': 'downloading', 'title': '运行中的项目'},
        {'id': '2' * 32, 'kind': 'subtitles', 'state': 'partial', 'phase': 'completed', 'title': '部分完成的字幕', 'project_id': project_id,
         'subjects': [{'part': 3, 'title': '第三集', 'project_id': project_id}], 'file_names': ['P3.srt']},
        {'id': '3' * 32, 'kind': 'analysis', 'state': 'failed', 'phase': 'failed', 'title': '失败的分析', 'project_id': project_id},
        {'id': '4' * 32, 'kind': 'video', 'state': 'completed', 'phase': 'completed', 'title': '已完成的项目'},
    ]
    config = {'platforms': [], 'ai_configured': True, 'media_ready': True, 'subtitles_ready': True, 'transcription_ready': True}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 900})
        page = context.new_page()
        page.set_default_timeout(10000)

        def route_api(route):
            path = urlsplit(route.request.url).path.split('/api/workspace', 1)[-1]
            if path == '/config':
                route.fulfill(json=config)
            elif path == '/tasks':
                route.fulfill(json={'jobs': jobs})
            elif path == '/projects':
                route.fulfill(json={'projects': []})
            elif path == '/transcriptions/sources':
                route.fulfill(json={'sources': []})
            elif path == '/accounts':
                route.fulfill(json={'storage': '', 'platforms': []})
            elif path == '/folders':
                route.fulfill(json={'folders': []})
            elif path == '/ai/settings':
                route.fulfill(json={'configured': True, 'provider': 'mock', 'model': 'mock'})
            elif path == '/ai/agents':
                route.fulfill(json={'permission': 'mock', 'engines': []})
            else:
                route.fulfill(status=200, json={})

        context.route('**/api/workspace/**', route_api)
        try:
            page.goto(URL, wait_until='networkidle')
            page.locator('.app-sidebar .nav-button').nth(2).click()
            expect(page.locator('.task-center')).to_be_visible()
            expect(page.locator('.task-filters').get_by_role('button', name='\u9700\u8981\u5904\u7406 2', exact=True)).to_be_visible()
            expect(page.locator('.task-filters').get_by_role('button', name='\u8fd0\u884c\u4e2d 1', exact=True)).to_be_visible()
            expect(page.locator('.task-filters').get_by_role('button', name='\u5386\u53f2\u8bb0\u5f55 1', exact=True)).to_be_visible()
            search = page.get_by_role('region', name='字幕语义检索', exact=True)
            expect(search).not_to_be_visible()
            expect(page.locator('.task-section[data-task-group="attention"] .task-list > li')).to_have_count(2)
            expect(page.locator('.task-section[data-task-group="running"] .task-list > li')).to_have_count(1)
            expect(page.locator('.task-section[data-task-group="history"] .task-list > li')).to_have_count(1)
            expect(page.get_by_role('button', name='\u91cd\u8bd5\u672a\u5b8c\u6210\u5206\u96c6')).to_be_visible()
            page.locator('.app-sidebar .nav-button').nth(3).click()
            expect(page.get_by_role('heading', name='视频学习', exact=True)).to_be_visible()
            expect(search).not_to_be_visible()
            page.get_by_role('button', name='视频工作台', exact=True).click()
            page.get_by_role('tab', name='字幕检索', exact=True).click()
            expect(search).to_be_visible()
            expect(search.get_by_role('combobox', name='检索项目')).to_be_visible()
            page.locator('.app-sidebar .nav-button').nth(2).click()
            expect(search).not_to_be_visible()
            expect(page.locator('.task-summary')).to_have_count(0)
            expect(page.locator('.task-filter-tool')).to_be_visible()
            expect(page.locator('.task-kinds')).to_be_hidden()
            expect(page.locator('.task-advanced-filters')).to_be_hidden()
        finally:
            context.unroute_all(behavior='ignoreErrors')
            browser.close()


if __name__ == '__main__':
    main()
