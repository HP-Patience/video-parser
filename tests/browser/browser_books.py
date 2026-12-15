"""Production-build smoke test. Run with paths to the EPUB and three-page PDF samples."""
import os
import re
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


def main(epub, pdf):
    with tempfile.TemporaryDirectory() as directory, socket.socket() as port_probe:
        port_probe.bind(('127.0.0.1', 0))
        port = port_probe.getsockname()[1]
        port_probe.close()
        base = f'http://127.0.0.1:{port}'
        env = dict(os.environ, PUBLIC=directory, XDG_DATA_HOME=directory,
                   VIDEO_LIBRARY_ROOT=str(Path(directory) / 'videos'), VIDEO_PARSER_OPEN_BROWSER='0')
        server = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'video_parser.web.app:app',
                                   '--host', '127.0.0.1', '--port', str(port), '--no-access-log'], env=env)
        try:
            for _ in range(80):
                try:
                    with urlopen(base + '/health', timeout=1):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError('Server exited') from None
                    time.sleep(.15)
            else:
                raise RuntimeError('Server did not start')
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch()
                context = browser.new_context(viewport={'width': 1280, 'height': 900})
                context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(base + '/') else route.abort())
                urls, errors = [], []
                context.on('request', lambda request: urls.append(request.url))
                page = context.new_page()
                page.on('pageerror', lambda error: errors.append(str(error)))
                for fixture, is_pdf in [(epub, False), (pdf, True)]:
                    page.goto(base + '/?page=books')
                    expect(page.get_by_role('button', name='导入书籍')).to_be_enabled()
                    page.get_by_label('选择 EPUB 或 PDF').set_input_files(fixture)
                    card = page.get_by_role('button', name=f'{Path(fixture).stem} ({Path(fixture).suffix[1:].upper()})', exact=True)
                    back = page.get_by_role('button', name='返回书架')
                    next_page = page.get_by_role('button', name='下一页')
                    expect(next_page).to_be_enabled()
                    book = next(row['id'] for row in page.request.get(base + '/api/workspace/books').json()
                                if row['name'] == Path(fixture).name)
                    expect(page.get_by_role('heading', name=Path(fixture).name)).to_have_count(0)
                    expect(page.get_by_text('暂无笔记', exact=True)).to_have_count(0)
                    toolbar = page.locator('.books-shelf > .books-tools')
                    expect(toolbar.get_by_role('button', name='下一页')).to_be_visible()
                    assert toolbar.bounding_box()['x'] >= back.bounding_box()['x'] + back.bounding_box()['width']
                    label = page.locator('.books-position')
                    if is_pdf:
                        expect(label).to_have_text('1 / 3')
                        assert page.locator('canvas').evaluate('el => el.getContext("2d").getImageData(0, 0, el.width, el.height).data.some((x, i) => i % 4 === 0 && x < 128)')
                        canvas = page.locator('.books-pdf canvas')
                        original = canvas.evaluate('el => el.getBoundingClientRect().width')
                        zoom = toolbar.get_by_role('spinbutton', name='缩放')
                        zoom.fill('275')
                        zoom.press('Enter')
                        expect(next_page).to_be_enabled()
                        assert canvas.evaluate('el => el.getBoundingClientRect().width') > original * 2.7
                        expect(label).to_have_text('1 / 3')
                    else:
                        page.get_by_label('目录', exact=True).select_option(index=1)
                        expect(next_page).to_be_enabled()
                    page.get_by_label('笔记内容').fill('读书笔记')
                    page.get_by_role('button', name='保存笔记').click()
                    expect(page.get_by_text('读书笔记', exact=True)).to_be_visible()
                    with page.expect_response(lambda response: response.url.endswith('/progress') and response.ok):
                        next_page.click()
                    if is_pdf:
                        expect(label).to_have_text('2 / 3')
                    expected = page.request.get(f'{base}/api/workspace/books/{book}').json()
                    assert expected['position'] != expected['notes'][0]['position']
                    back.click()
                    expect(card).to_be_visible()
                    progress = card.locator('.books-card-progress')
                    expect(progress).to_have_text('67%' if is_pdf else re.compile(r'^[1-9]\d?%$'), timeout=3000)
                    saved_percent = progress.inner_text()
                    details_button = card.locator('..').get_by_role('button', name='书籍详情')
                    page.get_by_role('searchbox').hover()
                    details_icon = details_button.locator('svg')
                    expect(details_icon).to_have_css('opacity', '0')
                    card.locator('.books-cover').hover()
                    expect(details_icon).to_have_css('opacity', '1')
                    progress.hover()
                    expect(details_icon).to_have_css('opacity', '1')
                    details_button.hover()
                    expect(details_icon).to_have_css('opacity', '1')
                    expect(details_button).to_have_css('border-top-width', '0px')
                    page.get_by_role('searchbox').hover()
                    expect(details_icon).to_have_css('opacity', '0')
                    card.focus()
                    page.keyboard.press('Tab')
                    expect(details_button).to_be_focused()
                    expect(details_icon).to_have_css('opacity', '1')
                    details_button.click()
                    details = page.get_by_role('dialog', name='书籍详情')
                    expect(details).to_be_visible()
                    expect(details.get_by_text('元数据', exact=True)).to_be_visible()
                    expect(details.get_by_text('阅读记录', exact=True)).to_be_visible()
                    for action in ('编辑书籍', '云同步', '更多操作', '合并统计', '删除统计'):
                        button = details.get_by_role('button', name=action, exact=True)
                        expect(button).to_be_visible(timeout=3000)
                        expect(button).to_be_disabled()
                    for field in ('更新日期', '添加日期', '标签', '系列编号', '阅读时长', '已读页数', '最近阅读'):
                        expect(details.get_by_text(field, exact=True)).to_be_visible()
                    expect(details.get_by_text('待接入', exact=True)).to_have_count(8)
                    if is_pdf:
                        expect(details.get_by_text('3', exact=True)).to_be_visible()
                    else:
                        expect(details.get_by_text('阅读样本', exact=True)).to_be_visible()
                    expect(back).to_have_count(0)
                    page.keyboard.press('Escape')
                    expect(details).to_have_count(0)
                    expect(details_button).to_be_focused()
                    expect(page.get_by_label('书库', exact=True)).to_have_count(0)
                    add = page.get_by_role('button', name='导入书籍')
                    add_box = add.bounding_box()
                    cover_box = card.locator('.books-cover').bounding_box()
                    assert add_box['x'] > cover_box['x']
                    assert all(abs(add_box[key] - cover_box[key]) < 2 for key in ('width', 'height', 'y')), (add_box, cover_box)
                    if is_pdf:
                        expect(card.locator('img')).to_be_visible()
                        expect(card.locator('img')).to_have_js_property('complete', True)
                        assert card.locator('img').evaluate('img => img.naturalWidth > 0')
                    search = page.get_by_role('searchbox')
                    search.fill('no matching book')
                    expect(card).to_have_count(0)
                    search.clear()
                    if os.getenv('BOOK_TEST_SCREENSHOTS'):
                        if is_pdf:
                            expect(card.locator('img')).to_be_visible()
                        page.screenshot(path=Path(os.environ['BOOK_TEST_SCREENSHOTS']) / 'books-shelf.png')
                    page.reload()
                    expect(progress).to_have_text(saved_percent)
                    card.click()
                    expect(next_page).to_be_enabled()
                    if is_pdf:
                        expect(label).to_have_text('2 / 3')
                    with page.expect_response(lambda response: response.url.endswith('/progress') and response.ok):
                        page.get_by_role('button', name='跳回笔记 1').click()
                    saved = page.request.get(f'{base}/api/workspace/books/{book}').json()
                    assert saved['position'] == expected['notes'][0]['position'], saved
                    if is_pdf:
                        expect(label).to_have_text('1 / 3')
                assert not errors, errors
                assert all(url.startswith((base + '/', 'blob:', 'data:')) for url in urls), urls
                assert any(url.endswith('/pdf.worker.mjs') for url in urls), urls
                assert any('/cmaps/' in url for url in urls), urls
                output = os.getenv('BOOK_TEST_SCREENSHOTS')
                if output:
                    page.screenshot(path=Path(output) / 'books-desktop.png')
                page.set_viewport_size({'width': 390, 'height': 844})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                assert page.locator('.books-notes').bounding_box()['y'] > page.locator('.books-document').bounding_box()['y']
                if output:
                    page.screenshot(path=Path(output) / 'books-mobile.png', full_page=True)
                back.click()
                expect(card).to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                details_button.click()
                delete_book = details.get_by_role('button', name='删除书籍')
                expect(delete_book).to_be_enabled()
                page.once('dialog', lambda confirmation: confirmation.dismiss())
                delete_book.click()
                expect(details).to_be_visible()
                page.once('dialog', lambda confirmation: confirmation.accept())
                delete_book.click()
                expect(details).to_have_count(0)
                expect(card).to_have_count(0)
                page.reload()
                expect(page.get_by_role('button', name=f'{Path(epub).stem} (EPUB)', exact=True)).to_be_visible()
                expect(card).to_have_count(0)
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == '__main__':
    main(*sys.argv[1:])
    print('PASS: EPUB and PDF import, offline rendering, resume and note jump')
