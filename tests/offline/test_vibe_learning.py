"""Vibe Learning embed: entry route, local probing, and owned-process lifecycle."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from video_parser.services import vibe_learning
from video_parser.web.app import app

FIXTURE = """import http from 'node:http';
http.createServer((req, res) => {
  if (req.url === '/__vl') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ app: 'vibe-learning' }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><title>Vibe Learning fixture</title>');
}).listen(Number(process.env.VIBE_LEARNING_PORT), '127.0.0.1');
"""


def free_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


class VibeLearningTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp = Path(temp.name)
        self.app_dir = self.temp / 'app'
        self.app_dir.mkdir()
        self.enterContext(patch.object(vibe_learning, 'DATA_ROOT', self.temp / 'cache'))
        self.enterContext(patch.object(vibe_learning, 'LOG_FILE', self.temp / 'cache' / 'server.log'))
        self.enterContext(patch.object(vibe_learning, 'DEFAULT_PORTS', ()))
        self.addCleanup(vibe_learning.stop)
        self.client = TestClient(app, base_url='http://127.0.0.1:15001', client=('127.0.0.1', 1234))

    def node(self):
        executable = shutil.which('node') or shutil.which('node.exe')
        if not executable:
            self.skipTest('Node.js is required for the Vibe Learning embed')
        return executable

    def start_fixture(self, folder: Path, port: int):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'serve.mjs').write_text(FIXTURE, encoding='utf8')
        process = subprocess.Popen(
            [self.node(), str(folder / 'serve.mjs')], cwd=str(folder),
            env=dict(os.environ, VIBE_LEARNING_PORT=str(port)),
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        def stop_fixture():
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    process.kill()
        self.addCleanup(stop_fixture)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and not vibe_learning._probe(f'http://127.0.0.1:{port}/'):
            time.sleep(0.05)
        return process

    def test_bundled_copy_exists_and_wins_over_external_folder(self):
        bundled = Path(__file__).resolve().parents[2] / 'vibe-learning'
        self.assertTrue((bundled / 'serve.mjs').is_file())
        self.assertTrue((bundled / 'frontend-build' / 'manifest.json').is_file())
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary) / 'projects'
            repo = base / '视频下载' / 'video-parser'
            for folder in (repo / 'vibe-learning', base / 'vibe-learning'):
                folder.mkdir(parents=True)
                (folder / 'serve.mjs').write_text('', encoding='utf8')
            with patch.dict(os.environ, {'VIBE_LEARNING_DIR': ''}), patch.object(vibe_learning, 'ROOT', repo):
                self.assertEqual(vibe_learning._app_root(), (repo / 'vibe-learning').resolve())

    def test_entry_reports_service_url_and_unavailable_error(self):
        with patch.object(vibe_learning, 'entry_url', return_value='http://127.0.0.1:4178/'):
            response = self.client.get('/api/workspace/vibe-learning/entry')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), {'url': 'http://127.0.0.1:4178/'})
        with patch.object(vibe_learning, 'entry_url', side_effect=RuntimeError('没有找到 Vibe Learning 程序')):
            response = self.client.get('/api/workspace/vibe-learning/entry')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()['detail'], '没有找到 Vibe Learning 程序')

    def test_entry_uses_configured_service_without_spawning(self):
        port = free_port()
        self.start_fixture(self.temp / 'configured', port)
        with patch.dict(os.environ, {'VIBE_LEARNING_URL': f'http://127.0.0.1:{port}'}):
            self.assertEqual(vibe_learning.entry_url(), f'http://127.0.0.1:{port}/')
        self.assertIsNone(vibe_learning._process)

    def test_entry_starts_and_stops_owned_service(self):
        port = free_port()
        (self.app_dir / 'serve.mjs').write_text(FIXTURE, encoding='utf8')
        with patch.dict(os.environ, {'VIBE_LEARNING_DIR': str(self.app_dir), 'VIBE_LEARNING_PORT': str(port),
                                      'VIBE_LEARNING_URL': ''}):
            url = vibe_learning.entry_url()
            self.assertEqual(url, f'http://127.0.0.1:{port}/')
            self.assertEqual(vibe_learning.entry_url(), url)
            process = vibe_learning._process
            self.assertIsNotNone(process)
            vibe_learning.stop()
            self.assertIsNone(vibe_learning._process)
            self.assertIsNotNone(process.poll())
        self.assertEqual(vibe_learning._probe(f'http://127.0.0.1:{port}/'), '')


if __name__ == '__main__':
    unittest.main()
