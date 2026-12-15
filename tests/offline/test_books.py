import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

from video_parser.services import library
from video_parser.web.app import app


class BookTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        config = patch.object(library, 'CONFIG_PATH', Path(temporary.name) / 'library.json')
        config.start()
        self.addCleanup(config.stop)
        self.client = TestClient(app, base_url='http://127.0.0.1:15001', client=('127.0.0.1', 12345))
        self.base = '/api/workspace/books'

    def upload(self, name, content, **headers):
        return self.client.post(self.base + '/import', params={'name': name}, content=content,
                                headers={'Content-Type': 'application/octet-stream', **headers})

    def test_formats_preserve_documents_progress_and_notes(self):
        buffer = io.BytesIO()
        with ZipFile(buffer, 'w') as book:
            book.writestr('mimetype', 'application/epub+zip')
            book.writestr('META-INF/container.xml', '<container/>')
        for name, content, position in [('教材.pdf', b'%PDF-1.7\nfixture', 3),
                                        ('导读.epub', buffer.getvalue(), 'epubcfi(/6/2!/4/2:0)')]:
            with self.subTest(name=name):
                imported = self.upload(name, content)
                self.assertEqual(imported.status_code, 201, imported.text)
                path = self.base + '/' + imported.json()['id']
                self.assertEqual(self.client.get(path + '/file').content, content)
                self.assertEqual(self.client.post(path + '/progress', json={'position': position}).status_code, 200)
                self.assertEqual(self.client.post(path + '/notes', json={'position': position, 'text': '复习这一段'}).status_code, 200)
                data = self.client.get(path).json()
                self.assertEqual(data['position'], position)
                self.assertEqual(data['notes'][0]['position'], position)
                self.assertEqual(data['notes'][0]['text'], '复习这一段')
        self.assertEqual(len(self.client.get(self.base).json()), 2)

    def test_invalid_import_origin_and_positions_are_rejected(self):
        self.assertEqual(self.upload('x.epub', b'not a book').status_code, 422)
        self.assertEqual(self.upload('x.pdf', b'%PDF-1.7\n', Origin='https://external.invalid').status_code, 403)
        self.assertEqual(self.upload('x.pdf', b'%PDF-1.7\n', Origin='chrome-extension://other').status_code, 403)
        self.assertEqual(self.client.get(self.base).json(), [])
        row = self.upload('x.pdf', b'%PDF-1.7\n').json()
        self.assertEqual(self.client.post(f"{self.base}/{row['id']}/progress", json={'position': 0}).status_code, 422)

    def test_delete_removes_only_the_selected_import(self):
        source = library.CONFIG_PATH.parent / 'original.pdf'
        source.write_bytes(b'%PDF-1.7\n')
        first = self.upload(source.name, source.read_bytes()).json()['id']
        second = self.upload(source.name, source.read_bytes()).json()['id']
        path = f'{self.base}/{first}'
        self.assertEqual(self.client.post(path + '/notes', json={'position': 1, 'text': '笔记'}).status_code, 200)
        self.assertEqual(self.client.post(path + '/delete', json={}, headers={'Origin': 'https://external.invalid'}).status_code, 403)
        self.assertEqual(self.client.post(path + '/delete', json={}).status_code, 200)
        self.assertEqual(self.client.get(path + '/file').status_code, 404)
        self.assertEqual(self.client.post(path + '/progress', json={'position': 2}).status_code, 404)
        self.assertEqual(self.client.post(path + '/delete', json={}).status_code, 404)
        self.assertFalse((library.CONFIG_PATH.parent / 'Books' / first).exists())
        self.assertEqual([book['id'] for book in self.client.get(self.base).json()], [second])
        self.assertEqual(source.read_bytes(), b'%PDF-1.7\n')
