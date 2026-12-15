import io
import json
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
from uuid import uuid4
from zipfile import ZipFile

from fastapi.testclient import TestClient

from video_parser.services import library
from video_parser.web.app import app


class BookReadingLoopTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        config = patch.object(library, 'CONFIG_PATH', Path(temporary.name) / 'library.json')
        config.start()
        self.addCleanup(config.stop)
        self.client = self.new_client()
        self.base = '/api/workspace/books'

    def new_client(self):
        return TestClient(app, base_url='http://127.0.0.1:15001', client=('127.0.0.1', 12345))

    def upload(self, name, content):
        return self.client.post(self.base + '/import', params={'name': name}, content=content,
                                headers={'Content-Type': 'application/octet-stream'})

    def epub(self):
        buffer = io.BytesIO()
        with ZipFile(buffer, 'w') as archive:
            archive.writestr('mimetype', 'application/epub+zip')
            archive.writestr('META-INF/container.xml', '<container/>')
        return buffer.getvalue()

    def test_import_open_preferences_and_legacy_defaults(self):
        epub = self.upload('学习手册.epub', self.epub())
        self.assertEqual(epub.status_code, 201, epub.text)
        epub_row = epub.json()
        self.assertIsInstance(epub_row['created_at'], str)
        self.assertIsNone(epub_row['last_read_at'])
        self.assertEqual(epub_row['bookmarks'], [])
        self.assertEqual(epub_row['preferences'], {})

        epub_path = f"{self.base}/{epub_row['id']}"
        opened = self.client.post(epub_path + '/open', json={})
        self.assertEqual(opened.status_code, 200, opened.text)
        self.assertIsInstance(opened.json()['last_read_at'], str)
        self.assertGreaterEqual(opened.json()['last_read_at'], epub_row['created_at'])

        saved = self.client.post(epub_path + '/preferences', json={'epub_font_size': 22})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()['preferences'], {'epub_font_size': 22})
        for value in (13, 29):
            with self.subTest(epub_font_size=value):
                self.assertEqual(self.client.post(epub_path + '/preferences',
                                                  json={'epub_font_size': value}).status_code, 422)

        pdf = self.upload('研究资料.pdf', b'%PDF-1.7\nfixture')
        self.assertEqual(pdf.status_code, 201, pdf.text)
        pdf_path = f"{self.base}/{pdf.json()['id']}"
        time.sleep(.01)
        pdf_opened = self.client.post(pdf_path + '/open', json={})
        self.assertEqual(pdf_opened.status_code, 200, pdf_opened.text)
        saved = self.client.post(pdf_path + '/preferences', json={'pdf_zoom': 275})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()['preferences'], {'pdf_zoom': 275})
        for value in (24, 401):
            with self.subTest(pdf_zoom=value):
                self.assertEqual(self.client.post(pdf_path + '/preferences',
                                                  json={'pdf_zoom': value}).status_code, 422)

        legacy_id = uuid4().hex
        legacy = library.CONFIG_PATH.parent / 'Books' / legacy_id
        legacy.mkdir(parents=True)
        legacy.joinpath('book.json').write_text(json.dumps({
            'id': legacy_id, 'name': '旧书.pdf', 'format': 'pdf', 'position': None, 'notes': [],
        }), encoding='utf-8')
        compatible = self.client.get(f'{self.base}/{legacy_id}')
        self.assertEqual(compatible.status_code, 200, compatible.text)
        self.assertEqual({
            'created_at': compatible.json()['created_at'],
            'last_read_at': compatible.json()['last_read_at'],
            'bookmarks': compatible.json()['bookmarks'],
            'preferences': compatible.json()['preferences'],
        }, {'created_at': None, 'last_read_at': None, 'bookmarks': [], 'preferences': {}})

        listing = self.client.get(self.base).json()
        self.assertEqual(listing[0]['id'], pdf.json()['id'])
        self.assertEqual(listing[0]['last_read_at'], pdf_opened.json()['last_read_at'])
        self.assertEqual(self.client.get(epub_path).json()['preferences'], {'epub_font_size': 22})
        self.assertEqual(self.client.get(pdf_path).json()['preferences'], {'pdf_zoom': 275})

    def test_bookmarks_notes_and_jump_positions_persist_for_epub_and_pdf(self):
        fixtures = [
            ('pdf', '练习册.pdf', b'%PDF-1.7\nfixture', 2, 3),
            ('epub', '练习册.epub', self.epub(), 'epubcfi(/6/4!/4/2:0)', 'epubcfi(/6/6!/4/2:0)'),
        ]
        for kind, name, content, note_position, bookmark_position in fixtures:
            with self.subTest(kind=kind):
                imported = self.upload(name, content)
                self.assertEqual(imported.status_code, 201, imported.text)
                path = f"{self.base}/{imported.json()['id']}"

                note = self.client.post(path + '/notes', json={'position': note_position, 'text': '第一版笔记'})
                self.assertEqual(note.status_code, 200, note.text)
                note_id = note.json()['id']
                edited = self.client.post(f'{path}/notes/{note_id}/edit', json={'text': '修订后的笔记'})
                self.assertEqual(edited.status_code, 200, edited.text)
                self.assertEqual(edited.json(), {
                    'id': note_id, 'position': note_position, 'text': '修订后的笔记',
                })

                bookmark = self.client.post(path + '/bookmarks', json={'position': bookmark_position})
                self.assertEqual(bookmark.status_code, 200, bookmark.text)
                bookmark_id = bookmark.json()['id']

                invalid = 0 if kind == 'pdf' else 'not-a-cfi'
                self.assertEqual(self.client.post(path + '/bookmarks',
                                                  json={'position': invalid}).status_code, 422)

                self.client.close()
                self.client = self.new_client()
                data = self.client.get(path).json()
                self.assertEqual(data['bookmarks'], [bookmark.json()])
                self.assertEqual(data['notes'], [edited.json()])

                for target in (bookmark.json()['position'], edited.json()['position']):
                    self.assertEqual(self.client.post(path + '/progress', json={'position': target}).status_code, 200)
                    self.assertEqual(self.client.get(path).json()['position'], target)

                self.assertEqual(self.client.post(f'{path}/bookmarks/{bookmark_id}/delete', json={}).status_code, 200)
                self.assertEqual(self.client.post(f'{path}/notes/{note_id}/delete', json={}).status_code, 200)
                refreshed = self.client.get(path).json()
                self.assertEqual(refreshed['bookmarks'], [])
                self.assertEqual(refreshed['notes'], [])
