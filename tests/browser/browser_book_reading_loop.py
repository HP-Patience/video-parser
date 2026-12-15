"""Browser acceptance for the local book reading loop."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

from playwright.sync_api import expect, sync_playwright


def epub_bytes():
    files = {
        'META-INF/container.xml': '''<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>''',
        'OEBPS/content.opf': '''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">book-reading-loop</dc:identifier>
    <dc:title>Reading Loop Fixture</dc:title>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2026-12-08T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="chapter-1" href="text/chapter-1.xhtml" media-type="application/xhtml+xml"/>
    <item id="chapter-2" href="text/chapter-2.xhtml" media-type="application/xhtml+xml"/>
    <item id="style" href="style.css" media-type="text/css"/>
  </manifest>
  <spine><itemref idref="chapter-1"/><itemref idref="chapter-2"/></spine>
</package>''',
        'OEBPS/nav.xhtml': '''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Contents</title></head><body><nav epub:type="toc"><ol>
<li><a href="text/chapter-1.xhtml">Chapter One</a></li>
<li><a href="text/chapter-2.xhtml">Chapter Two</a></li>
</ol></nav></body></html>''',
        'OEBPS/text/chapter-1.xhtml': '''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter One</title>
<link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body><h1>Chapter One</h1><p>This is the first readable chapter in the EPUB reading loop fixture.</p>
<p>It has enough text to verify that restored typography reaches the actual rendered document.</p></body></html>''',
        'OEBPS/text/chapter-2.xhtml': '''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter Two</title>
<link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body><h1>Chapter Two</h1><p>The second chapter gives the reader another position for bookmarks and notes.</p>
<p>Navigation back to chapter one must update the service-side reading position.</p></body></html>''',
        'OEBPS/style.css': 'html, body { margin: 0; padding: 0; } body { line-height: 1.55; }',
    }
    import io
    output = io.BytesIO()
    with ZipFile(output, 'w') as archive:
        mimetype = ZipInfo('mimetype')
        mimetype.compress_type = ZIP_STORED
        archive.writestr(mimetype, 'application/epub+zip')
        for name, text in files.items():
            archive.writestr(name, text, compress_type=ZIP_DEFLATED)
    return output.getvalue()


def pdf_bytes():
    contents = [
        b'BT /F1 36 Tf 72 720 Td (Reading Loop PDF - Page 1) Tj ET\n0 0 1 rg 72 620 360 80 re f\n',
        b'BT /F1 36 Tf 72 720 Td (Reading Loop PDF - Page 2) Tj ET\n1 0 0 rg 72 620 360 80 re f\n',
        b'BT /F1 36 Tf 72 720 Td (Reading Loop PDF - Page 3) Tj ET\n0 .6 0 rg 72 620 360 80 re f\n',
    ]
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents 4 0 R >>',
        b'<< /Length %d >>\nstream\n' % len(contents[0]) + contents[0] + b'endstream',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents 6 0 R >>',
        b'<< /Length %d >>\nstream\n' % len(contents[1]) + contents[1] + b'endstream',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents 8 0 R >>',
        b'<< /Length %d >>\nstream\n' % len(contents[2]) + contents[2] + b'endstream',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]
    output = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
    offsets = [0]
    for number, value in enumerate(objects, 1):
        offsets.append(len(output))
        output.extend(f'{number} 0 obj\n'.encode('ascii'))
        output.extend(value)
        output.extend(b'\nendobj\n')
    xref = len(output)
    output.extend(f'xref\n0 {len(objects) + 1}\n'.encode('ascii'))
    output.extend(b'0000000000 65535 f \n')
    for offset in offsets[1:]:
        output.extend(f'{offset:010d} 00000 n \n'.encode('ascii'))
    output.extend(f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode('ascii'))
    return bytes(output)


def book(page, base, name):
    rows = page.request.get(base + '/api/workspace/books').json()
    return next(row for row in rows if row['name'] == name)


def book_data(page, base, identifier):
    return page.request.get(base + '/api/workspace/books/' + identifier).json()


def wait_for_position(page, base, identifier, expected):
    deadline = time.monotonic() + 4
    actual = None
    while time.monotonic() < deadline:
        actual = book_data(page, base, identifier)['position']
        if actual == expected:
            return
        time.sleep(.05)
    raise AssertionError({'expected_position': expected, 'actual_position': actual})


def wait_for_epub_font(page, size):
    page.wait_for_function('''size => {
      const view = document.querySelector('foliate-view');
      if (!view?.renderer?.getContents) return false;
      const docs = view.renderer.getContents().map(item => item.doc);
      return docs.length > 0 && docs.some(doc => getComputedStyle(doc.documentElement).fontSize === size + 'px');
    }''', arg=size)


def progress_response(page, path):
    return page.expect_response(lambda response: response.url.endswith(path) and response.request.method == 'POST'
                                and response.ok)


def main():
    channel = os.environ.get('VIDEO_PARSER_BROWSER_CHANNEL')
    if not channel:
        raise RuntimeError('VIDEO_PARSER_BROWSER_CHANNEL must name a Playwright Chromium channel.')
    with tempfile.TemporaryDirectory() as directory, socket.socket() as port_probe:
        root = Path(directory)
        epub = root / 'Alpha EPUB.epub'
        pdf = root / 'Beta PDF.pdf'
        epub.write_bytes(epub_bytes())
        pdf.write_bytes(pdf_bytes())
        port_probe.bind(('127.0.0.1', 0))
        port = port_probe.getsockname()[1]
        port_probe.close()
        base = f'http://127.0.0.1:{port}'
        env = dict(os.environ, PUBLIC=directory, XDG_DATA_HOME=directory,
                   VIDEO_LIBRARY_ROOT=str(root / 'videos'), VIDEO_PARSER_OPEN_BROWSER='0')
        server = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'video_parser.web.app:app',
                                   '--host', '127.0.0.1', '--port', str(port), '--no-access-log'],
                                  env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                try:
                    with urlopen(base + '/health', timeout=1):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError('Server exited during startup.')
                    time.sleep(.15)
            else:
                raise RuntimeError('Server did not start.')

            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel=channel)
                context = browser.new_context(viewport={'width': 1280, 'height': 900})
                errors, requests = [], []
                context.on('request', lambda request: requests.append(request.url))
                context.route('**/*', lambda route: route.continue_()
                              if route.request.url.startswith((base + '/', 'blob:', 'data:')) else route.abort())
                page = context.new_page()
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(base + '/?page=books')
                expect(page.get_by_role('button', name='导入书籍')).to_be_enabled()

                page.get_by_label('选择 EPUB 或 PDF').set_input_files(epub)
                expect(page.get_by_role('button', name='返回书架')).to_be_visible()
                expect(page.locator('foliate-view')).to_be_attached()
                epub_row = book(page, base, epub.name)
                epub_data = book_data(page, base, epub_row['id'])
                assert epub_data['last_read_at'], epub_data

                font = page.get_by_label('字号')
                with page.expect_response(lambda response: response.url.endswith('/preferences')
                                          and response.request.method == 'POST' and response.ok):
                    font.select_option('24')
                wait_for_epub_font(page, 24)

                page.get_by_role('tab', name='书签').click()
                with page.expect_response(lambda response: response.url.endswith('/bookmarks')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='添加当前页书签').click()
                epub_bookmark = book_data(page, base, epub_row['id'])['bookmarks'][0]

                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='下一页').click()
                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='跳回书签 1').click()
                wait_for_position(page, base, epub_row['id'], epub_bookmark['position'])

                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='下一页').click()
                page.get_by_role('tab', name='笔记').click()
                note_position = book_data(page, base, epub_row['id'])['position']
                page.get_by_label('笔记内容').fill('EPUB target note')
                with page.expect_response(lambda response: response.url.endswith('/notes')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='保存笔记').click()
                page.get_by_role('button', name='编辑笔记 1').click()
                page.get_by_label('编辑笔记内容 1').fill('EPUB edited note')
                with page.expect_response(lambda response: response.url.endswith('/edit')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='保存笔记修改 1').click()
                expect(page.get_by_text('EPUB edited note', exact=True)).to_be_visible()
                assert book_data(page, base, epub_row['id'])['notes'][0]['text'] == 'EPUB edited note'

                page.get_by_label('笔记内容').fill('EPUB delete note')
                with page.expect_response(lambda response: response.url.endswith('/notes')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='保存笔记').click()
                with page.expect_response(lambda response: response.url.endswith('/delete')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='删除笔记 2').click()
                expect(page.get_by_role('button', name='删除笔记 2')).to_have_count(0)

                page.get_by_role('tab', name='书签').click()
                with page.expect_response(lambda response: response.url.endswith('/bookmarks')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='添加当前页书签').click()
                with page.expect_response(lambda response: response.url.endswith('/delete')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='删除书签 2').click()

                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='上一页').click()
                page.get_by_role('tab', name='笔记').click()
                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='跳回笔记 1').click()
                wait_for_position(page, base, epub_row['id'], note_position)
                page.get_by_role('button', name='返回书架').click()

                page.get_by_label('选择 EPUB 或 PDF').set_input_files(pdf)
                expect(page.locator('.books-pdf canvas')).to_be_visible()
                pdf_row = book(page, base, pdf.name)
                pdf_data = book_data(page, base, pdf_row['id'])
                assert pdf_data['last_read_at'], pdf_data
                canvas = page.locator('.books-pdf canvas')
                original_width = canvas.evaluate('element => element.getBoundingClientRect().width')
                zoom = page.get_by_label('缩放')
                zoom.fill('275')
                with page.expect_response(lambda response: response.url.endswith('/preferences')
                                          and response.request.method == 'POST' and response.ok):
                    zoom.press('Enter')
                zoomed_width = canvas.evaluate('element => element.getBoundingClientRect().width')
                assert zoomed_width > original_width * 2.5, (original_width, zoomed_width)

                page.get_by_role('tab', name='书签').click()
                with page.expect_response(lambda response: response.url.endswith('/bookmarks')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='添加当前页书签').click()
                pdf_bookmark = book_data(page, base, pdf_row['id'])['bookmarks'][0]
                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='下一页').click()
                page.get_by_role('tab', name='笔记').click()
                pdf_note_position = book_data(page, base, pdf_row['id'])['position']
                page.get_by_label('笔记内容').fill('PDF target note')
                with page.expect_response(lambda response: response.url.endswith('/notes')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='保存笔记').click()
                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='上一页').click()
                page.get_by_role('tab', name='书签').click()
                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='跳回书签 1').click()
                wait_for_position(page, base, pdf_row['id'], pdf_bookmark['position'])
                page.get_by_role('tab', name='笔记').click()
                with progress_response(page, '/progress'):
                    page.get_by_role('button', name='跳回笔记 1').click()
                wait_for_position(page, base, pdf_row['id'], pdf_note_position)
                page.get_by_role('button', name='编辑笔记 1').click()
                page.get_by_label('编辑笔记内容 1').fill('PDF edited note')
                with page.expect_response(lambda response: response.url.endswith('/edit')
                                          and response.request.method == 'POST' and response.ok):
                    page.get_by_role('button', name='保存笔记修改 1').click()
                page.get_by_role('button', name='返回书架').click()

                extra_pdf = pdf_bytes()
                for index in range(1, 5):
                    name = f'Extra {index:02d}.pdf'
                    imported = page.request.post(base + '/api/workspace/books/import', params={'name': name},
                                                 data=extra_pdf,
                                                 headers={'Content-Type': 'application/octet-stream'})
                    assert imported.ok, imported.text()
                    identifier = imported.json()['id']
                    opened = page.request.post(f'{base}/api/workspace/books/{identifier}/open', data={})
                    assert opened.ok, opened.text()
                    time.sleep(.01)

                page.reload()
                expect(page.get_by_role('button', name='Beta PDF (PDF)', exact=True)).to_be_visible()
                page.get_by_role('button', name='Beta PDF (PDF)', exact=True).click()
                expect(page.locator('.books-pdf canvas')).to_be_visible()
                page.get_by_role('button', name='返回书架').click()
                expect(page.locator('.books-recent-item')).to_have_count(5)
                expect(page.locator('.books-recent-item').first).to_contain_text('Beta PDF')
                sort = page.get_by_label('排序')
                assert sort.input_value() == 'recent'

                rows = page.request.get(base + '/api/workspace/books').json()
                titles = [Path(row['name']).stem for row in rows]
                sort.select_option('title')
                expect(page.locator('.books-grid .books-card-title')).to_have_text(sorted(titles, key=str.casefold))
                sort.select_option('added')
                by_added = [Path(row['name']).stem for row in sorted(rows, key=lambda row: row['created_at'] or '',
                                                                      reverse=True)]
                expect(page.locator('.books-grid .books-card-title')).to_have_text(by_added)
                sort.select_option('recent')
                expect(page.locator('.books-grid .books-card-title').first).to_have_text('Beta PDF')

                page.get_by_role('button', name='Alpha EPUB (EPUB)', exact=True).click()
                expect(page.locator('foliate-view')).to_be_attached()
                wait_for_epub_font(page, 24)
                page.get_by_role('tab', name='笔记').click()
                expect(page.get_by_text('EPUB edited note', exact=True)).to_be_visible()
                page.get_by_role('tab', name='书签').click()
                expect(page.get_by_role('button', name='跳回书签 1')).to_be_visible()
                page.get_by_role('button', name='返回书架').click()

                page.get_by_role('button', name='Beta PDF (PDF)', exact=True).click()
                expect(page.locator('.books-pdf canvas')).to_be_visible()
                expect(page.get_by_label('缩放')).to_have_value('275')
                reopened_width = page.locator('.books-pdf canvas').evaluate(
                    'element => element.getBoundingClientRect().width')
                assert abs(reopened_width - zoomed_width) < 3, (reopened_width, zoomed_width)
                page.get_by_role('tab', name='笔记').click()
                expect(page.get_by_text('PDF edited note', exact=True)).to_be_visible()
                page.set_viewport_size({'width': 390, 'height': 844})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.get_by_role('button', name='返回书架').click()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

                assert not errors, errors
                assert all(url.startswith((base + '/', 'blob:', 'data:')) for url in requests), requests
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)
    print('PASS: EPUB and PDF settings, bookmarks, notes, jumps, recent order, and mobile layout')


if __name__ == '__main__':
    main()
