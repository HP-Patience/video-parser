"""Offline browser check for the embedded Vibe Learning page."""
import os
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from playwright.sync_api import expect

from tests.browser import browser_product_improvements as harness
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
  res.end(`<!doctype html><html lang="zh-CN"><head><title>Vibe Learning fixture</title></head><body>
<h1 id="fixture-title">Vibe Learning fixture</h1>
<script>
window.__messages = [];
window.addEventListener('message', (event) => {
  window.__messages.push(event.data);
  if (event.data && event.data.type === 'video-parser-theme' && (event.data.theme === 'light' || event.data.theme === 'dark')) {
    document.documentElement.dataset.theme = event.data.theme;
  }
});
</script></body></html>`);
}).listen(Number(process.env.VIBE_LEARNING_PORT), '127.0.0.1');
"""


def free_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


class VibeLearningBrowserTests(unittest.TestCase):
    def test_embedded_page_starts_service_and_follows_theme(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        root = Path(temp)
        app_dir = root / 'vibe-learning'
        app_dir.mkdir()
        (app_dir / 'serve.mjs').write_text(FIXTURE, encoding='utf8')
        port = free_port()
        self.enterContext(patch.object(vibe_learning, 'DATA_ROOT', root / 'cache'))
        self.enterContext(patch.object(vibe_learning, 'LOG_FILE', root / 'cache' / 'server.log'))
        self.enterContext(patch.object(vibe_learning, 'DEFAULT_PORTS', ()))
        self.enterContext(patch.dict(os.environ, {'VIBE_LEARNING_DIR': str(app_dir),
                                                  'VIBE_LEARNING_PORT': str(port), 'VIBE_LEARNING_URL': ''}))
        self.addCleanup(vibe_learning.stop)

        fixture = harness.ProductImprovementsBrowserTests
        fixture.setUpClass()
        self.addCleanup(fixture.tearDownClass)
        test = fixture('test_settings_cross_tab_updates')
        test.setUp()
        self.addCleanup(test.tearDown)
        page = test.page
        client = TestClient(app, base_url='http://127.0.0.1:15001', client=('127.0.0.1', 1234))
        self.addCleanup(client.close)

        def workspace(route):
            path = route.request.url.split('/api/')[-1]
            response = client.request(route.request.method, '/api/' + path)
            route.fulfill(status=response.status_code, json=response.json())

        test.context.route(f'http://127.0.0.1:{port}/**', lambda route: route.continue_())
        page.route('**/api/workspace/vibe-learning/*', workspace)
        page.add_init_script("localStorage.setItem('vp-theme','dark')")
        page.goto(fixture.url + '/?page=vibe-learning', wait_until='networkidle')
        expect(page.get_by_role('heading', name='Vibe Learning', level=1)).to_be_visible()
        frame_element = page.locator('.vibe-learning-frame')
        expect(frame_element).to_be_visible()
        self.assertIn('theme=dark', frame_element.get_attribute('src'))
        frame = next(frame for frame in page.frames if frame.url.startswith(f'http://127.0.0.1:{port}/'))
        expect(frame.locator('#fixture-title')).to_have_text('Vibe Learning fixture')
        self.assertEqual(frame.evaluate('() => document.documentElement.dataset.theme'), 'dark')
        source = frame_element.get_attribute('src')
        page.locator('.theme-toggle').click()
        frame.wait_for_function("() => document.documentElement.dataset.theme === 'light'")
        self.assertEqual(frame_element.get_attribute('src'), source, '主题切换不应重载 iframe')
        messages = frame.evaluate('() => window.__messages')
        self.assertIn({'type': 'video-parser-theme', 'theme': 'dark'}, messages)
        self.assertIn({'type': 'video-parser-theme', 'theme': 'light'}, messages)


if __name__ == '__main__':
    unittest.main()
