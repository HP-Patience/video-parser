"""Local cover generation, publication and image-model privacy boundaries."""
import base64
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from video_parser.services import ai_analysis, ai_runtime, ai_settings, library, scrub_frames
from video_parser.web import analysis_routes, routes


class CoverTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.enterContext(patch.object(library, 'LIBRARY_ROOT', self.root / 'library'))
        self.enterContext(patch.object(ai_settings, 'SETTINGS_PATH', self.root / 'ai/settings.json'))
        self.enterContext(patch.object(routes, 'WORKSPACE_ROOT', self.root / 'cache'))
        self.pid = library.ensure({'platform': 'local', 'video_id': 'cover-test', 'title': '示例课程'})['id']
        self.addCleanup(routes.entries.pop, self.pid, None)
        app = FastAPI()
        app.include_router(analysis_routes.router)
        self.client = self.enterContext(TestClient(app, base_url='http://127.0.0.1:15001', client=('127.0.0.1', 12345)))
        self.settings = '/api/workspace/image/settings'
        self.url = f'/api/workspace/projects/{self.pid}/cover'
        self.config = {'base_url': 'https://fixture.invalid/v1', 'model': 'image-test'}
        self.video = 'videos/example.mp4'
        source = self.root / 'v.mp4'
        source.write_bytes(b'video')
        library.import_file(self.pid, source, self.video, 'video', {'media': {'format': {'duration': '100'},
            'streams': [{'codec_type': 'video', 'width': 1280, 'height': 720}]}})
        for index, resource in enumerate(('other.mp4', self.video)):
            text = '其他视频' if not index else '中间片段'
            source.write_text(f'1\n00:00:50,000 --> 00:00:52,000\n{text}\n', encoding='utf-8')
            library.import_file(self.pid, source, f'subtitles/{index}.srt', 'subtitle', {'video_resource': resource})
        frame = io.BytesIO()
        Image.new('RGB', (1600, 900), 'blue').save(frame, 'JPEG')
        self.jpeg = base64.b64encode(frame.getvalue()).decode()

    def test_separate_settings_never_echo_or_transfer_credentials(self):
        response = self.client.post(self.settings, json={**self.config, 'api_key': 'key-secret'})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn('key-secret', response.text)
        self.assertTrue(self.client.post(self.settings, json=self.config).json()['key_saved'])
        self.assertFalse(self.client.post(self.settings, json={**self.config, 'base_url':'https://another.invalid/v1'}).json()['key_saved'])
        self.assertFalse(ai_settings.SETTINGS_PATH.exists())

    def planner(self):
        self.enterContext(patch.object(ai_settings, 'current', return_value={**self.config, 'api_key': 'private'}))
        thumbnail = self.root / 'thumbnail.jpg'
        thumbnail.write_bytes(base64.b64decode(self.jpeg))
        self.enterContext(patch.object(scrub_frames, 'frame', return_value=thumbnail))
        return self.enterContext(patch.object(ai_analysis, 'call_model'))

    def test_plan_reuses_matching_summary_and_selects_a_real_frame(self):
        call = self.planner()
        for resource, text in [(self.video, '关于矩阵的摘要'), ('other.mp4', '无关摘要')]:
            library.save_text(self.pid, 'analysis', text, {'template': 'summary', 'video_resource': resource})
        refs = self.client.get(self.url + '/references', params={'resource': self.video}).json()
        self.assertEqual(refs['planner']['source'], 'summary')
        self.assertNotIn('private', str(refs))
        body = {**self.config, 'source': 'summary', 'resource': self.video, 'consent': True}
        for invalid in [{'consent': False}, {'model': 'changed'}, {'source': 'transcript'}]:
            self.assertGreaterEqual(self.client.post(self.url + '/plan', json={**body, **invalid}).status_code, 400)
        call.assert_not_called()
        call.return_value = ('{"title":"认识矩阵","caption":"矩阵如何变换空间","frame":8,"focus":"right"}', {})
        result = self.client.post(self.url + '/plan', json=body)
        self.assertEqual(result.json(), {'title': '认识矩阵', 'caption': '矩阵如何变换空间', 'time': 80, 'crop': 0.9})
        parts = call.call_args.args[0][1]['content']
        self.assertEqual(sum(p['type'] == 'image_url' for p in parts), 9)
        preview = base64.b64decode(parts[2]['image_url']['url'].split(',')[1])
        with Image.open(io.BytesIO(preview)) as strip:
            self.assertAlmostEqual(strip.width / strip.height, 3 * 764 / 900, delta=0.05)
        self.assertIn('关于矩阵的摘要', parts[0]['text'])
        self.assertNotIn('无关摘要', parts[0]['text'])
        self.assertNotIn('中间片段', parts[0]['text'])
        call.return_value = ('{"title":"认识矩阵","caption":"矩阵如何变换空间","frame":10}', {})
        self.assertEqual(self.client.post(self.url + '/plan', json=body).status_code, 400)

    def test_plan_reads_whole_long_transcript_without_sampling(self):
        call = self.planner()
        source = self.root / 'long.txt'
        text = '开场' + '甲' * 35000 + '中段' + '乙' * 35000 + '结尾'
        source.write_text(text, encoding='utf-8')
        library.import_file(self.pid, source, 'subtitles/long.txt', 'transcription', {'video_resource': self.video})
        def answer(messages, settings):
            if isinstance(messages[1]['content'], str):
                return '分段总结', {}
            return '{"title":"主题","caption":"概括","frame":1}', {}
        call.side_effect = answer
        body = {**self.config, 'source': 'transcript', 'resource': self.video, 'consent': True}
        result = self.client.post(self.url + '/plan', json=body)
        self.assertEqual(result.status_code, 200, result.text)
        sent = ''.join(c.args[0][1]['content'] for c in call.call_args_list[:-1])
        self.assertIn(text, sent)
        self.assertNotIn('其他视频', sent)
        self.assertEqual(call.call_args.args[0][1]['content'][0]['text'].count('分段总结'), call.call_count - 1)

    def test_occupied_local_port_never_receives_video_material(self):
        config = {'provider': 'llamacpp', 'base_url': 'http://127.0.0.1:8888/v1', 'model': 'vision', 'api_key': 'secret', 'startup': {}}
        with patch.object(ai_settings, 'current', return_value=config), patch.object(ai_runtime, 'status', return_value={'state': 'occupied'}), \
                patch.object(ai_analysis, 'call_model', return_value=('{"title":"标题","caption":"概括","frame":1}', {})) as call, \
                patch.object(scrub_frames, 'frame') as frame:
            frame.return_value.read_bytes.return_value = base64.b64decode(self.jpeg)
            result = self.client.post(self.url + '/plan', json={'resource': self.video, 'source': 'transcript', 'consent': True,
                                      'model': 'vision', 'base_url': config['base_url']})
            self.assertEqual(result.status_code, 400)
            frame.assert_not_called()
            call.assert_not_called()

    def test_midpoint_and_subtitles_are_scoped_and_ai_is_opt_in(self):
        body = {'resource': self.video, 'title': '封面测试', 'mode': 'local'}
        with patch('video_parser.services.covers.midpoint_frame', return_value=base64.b64decode(self.jpeg)) as frame, patch.object(ai_settings, 'client') as client:
            result = self.client.post(self.url + '/generate', json=body)
            self.assertEqual(result.status_code, 200, result.text[:200])
            self.assertEqual(frame.call_args.args[1], 50)
            self.assertEqual(result.json()['caption'], '中间片段')
            self.assertEqual(self.client.post(self.settings, json={**self.config, 'api_key':'key-secret'}).status_code, 200)
            body['mode'] = 'ai'
            self.assertEqual(self.client.post(self.url + '/generate', json=body).status_code, 400)
            client.assert_not_called()
            edit = client.return_value.__enter__.return_value.images.edit
            edit.return_value.data = [type('ImageResult', (), {'b64_json': self.jpeg})()]
            result = self.client.post(self.url + '/generate', json={**body, 'consent': True, **self.config})
            self.assertEqual(result.status_code, 200, result.text[:200])
            self.assertIn('中间片段', edit.call_args.kwargs['prompt'])
            self.assertNotIn('其他视频', edit.call_args.kwargs['prompt'])
            self.assertEqual(edit.call_args.kwargs['model'], 'image-test')
            self.assertTrue(edit.call_args.kwargs['image'])
            self.assertIsNone(library.find(self.pid, 'cover'))

    def test_apply_preserves_original_and_changes_resume_and_overview(self):
        original = self.root / 'cover.jpg'
        Image.new('RGB', (10, 10), 'red').save(original)
        library.import_file(self.pid, original, 'cover.jpg', 'cover')
        self.assertEqual(self.client.post(self.url + '/apply', json={'image':'bad'}).status_code, 400)
        result = self.client.post(self.url + '/apply', json={'image':self.jpeg})
        self.assertEqual(result.status_code, 200, result.text[:200])
        url = result.json()['cover_url']
        self.assertFalse(url.endswith('/cover.jpg'))
        self.assertEqual(routes.project_cover_url(library.get(self.pid)), url)
        self.assertEqual(routes.resume_project(self.pid)['cover_url'], url)
        self.assertEqual(library.resource(self.pid, 'cover.jpg').read_bytes(), original.read_bytes())

    def test_reference_selection_and_caption_match_the_image_request(self):
        with patch.object(ai_settings, 'client') as client:
            response = self.client.get(self.url + '/references', params={'resource': self.video})
            self.assertEqual(response.status_code, 200, response.text[:200])
            refs = response.json()['references']
            self.assertEqual([row['time'] for row in refs], [40, 50, 60])
            self.assertEqual(refs[1]['caption'], '中间片段')
            client.assert_not_called()
            self.client.post(self.settings, json={**self.config, 'api_key': 'key-secret'})
            body = {'mode': 'ai', 'title': '课程', 'resource': self.video, 'consent': True,
                    'time': 60, 'caption': '我的摘录', **self.config}
            edit = client.return_value.__enter__.return_value.images.edit
            edit.return_value.data = [type('ImageResult', (), {'b64_json': self.jpeg})()]
            with patch('video_parser.services.covers.midpoint_frame', return_value=base64.b64decode(self.jpeg)) as frame:
                result = self.client.post(self.url + '/generate', json=body)
                self.assertEqual(result.status_code, 200, result.text[:200])
                self.assertEqual(frame.call_args.args[1], 60)
                self.assertEqual(result.json()['caption'], '我的摘录')
                self.assertIn('我的摘录', edit.call_args.kwargs['prompt'])
                self.assertNotIn('中间片段', edit.call_args.kwargs['prompt'])
                self.assertEqual(self.client.post(self.url + '/generate', json={**body, 'time': 110}).status_code, 400)
                edit.assert_called_once()
