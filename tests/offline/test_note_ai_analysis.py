"""Personal note review material contract tests."""
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from video_parser.services import ai_analysis, ai_settings, library, model_calls, study


class NoteReviewMaterialTests(unittest.TestCase):
    def test_messages_include_all_notes_and_required_review_sections(self):
        transcript = {'label': '平台字幕', 'body': '[00:02] 今天讲矩阵', 'merged': False}
        notes = [
            {'time': 5, 'text': '矩阵可以看成一种线性变换', 'images': []},
            {'time': 65, 'text': '', 'images': [{'name': 'a' * 64 + '.png'}, {'name': 'b' * 64 + '.jpg'}]},
        ]

        messages = ai_analysis.note_review_messages({'title': '测试视频', 'duration': 120}, transcript, notes)

        self.assertEqual(messages[0]['role'], 'system')
        content = messages[1]['content']
        self.assertIn('[00:05] 矩阵可以看成一种线性变换', content)
        self.assertIn('含 2 张图片，未发送图片内容', content)
        for heading in ('我的理解', '理解准确的地方', '可能的误解', '字幕中我漏掉的关键点', '下一步建议'):
            self.assertIn(heading, content)

    def test_single_note_messages_keep_the_note_and_useful_review_sections(self):
        transcript = {'label': '平台字幕', 'body': '[00:02] 今天讲矩阵', 'merged': False}
        note = {'id': 'a' * 32, 'time': 5, 'text': '矩阵是一个数字', 'images': []}

        messages = ai_analysis.note_analysis_messages({'title': '测试视频', 'duration': 120}, transcript, note)
        content = messages[1]['content']

        self.assertIn('矩阵是一个数字', content)
        self.assertIn('[00:05]', content)
        for heading in ('与字幕对应', '可以补充', '可能的问题', '回看建议'):
            self.assertIn(heading, content)

    def test_note_coach_messages_include_all_notes_and_history(self):
        transcript = {'label': '平台字幕', 'body': '[00:02] 今天讲矩阵', 'merged': False}
        notes = [{'id': 'a' * 32, 'time': 5, 'text': '矩阵可以看成线性变换', 'images': []}]
        history = [{'question': '我哪里理解错了？', 'answer': '需要区分矩阵和线性变换。'}]

        messages = ai_analysis.note_coach_messages({'title': '测试视频', 'duration': 120}, transcript, notes, history,
                                                   '请解释我的误解', '整体复盘：需要区分矩阵和线性变换。')
        content = '\n'.join(str(message['content']) for message in messages)

        self.assertIn('矩阵可以看成线性变换', content)
        self.assertIn('我哪里理解错了', content)
        self.assertIn('请解释我的误解', content)
        self.assertIn('整体复盘：需要区分矩阵和线性变换', content)
        self.assertEqual(messages[-1]['role'], 'user')

    def test_note_coach_messages_can_scope_to_one_note(self):
        transcript = {'label': '平台字幕', 'body': '[00:02] 今天讲矩阵', 'merged': False}
        notes = [
            {'id': 'a' * 32, 'time': 5, 'text': '第一条理解', 'images': []},
            {'id': 'b' * 32, 'time': 65, 'text': '第二条理解', 'images': []},
        ]

        messages = ai_analysis.note_coach_messages({'title': '测试视频', 'duration': 120}, transcript, notes, [],
                                                   '这条笔记哪里需要修正？', note=notes[0])
        content = '\n'.join(str(message['content']) for message in messages)

        self.assertIn('第一条理解', content)
        self.assertNotIn('第二条理解', content)
        self.assertIn('单个个人笔记', content)

    def test_empty_notes_are_rejected_before_model_material_is_built(self):
        with self.assertRaises(ai_analysis.AnalysisError) as caught:
            ai_analysis.note_review_messages({'title': '测试视频', 'duration': 120},
                                              {'label': '平台字幕', 'body': '[00:01] 内容', 'merged': False}, [])
        self.assertIn('至少记录一条个人笔记', str(caught.exception))

    def test_run_note_review_archives_selected_transcript_and_report(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            with patch.object(library, 'LIBRARY_ROOT', root / 'library'), \
                 patch.object(ai_settings, 'SETTINGS_PATH', root / 'settings.json'), \
                 patch.object(ai_analysis, 'video_info', return_value={'duration': 120}), \
                 patch.object(ai_analysis, 'transcript_sources', return_value=[{'resource': 'subtitles/selected.srt'}]), \
                 patch.object(ai_analysis, 'load_transcript', return_value={'resource': 'subtitles/selected.srt', 'label': '平台字幕', 'body': '[00:01] 内容', 'merged': False}), \
                 patch.object(model_calls, 'target', return_value={'engine': 'api', 'model': 'fixture'}), \
                 patch.object(ai_analysis.ai_settings, 'resolve', return_value={'model': 'fixture'}), \
                 patch.object(model_calls, 'call', return_value=SimpleNamespace(text='## 我的理解\n内容', model='fixture', usage={'prompt_tokens': 1})), \
                 patch.object(model_calls, 'provider', return_value='fixture'):
                project = library.ensure({'platform': 'bilibili', 'video_id': 'BV1NoteRevww', 'title': '笔记复盘'})
                video = root / 'video.mp4'
                video.write_bytes(b'video fixture')
                resource = library.import_file(project['id'], video, 'video/test.mp4', 'video',
                                               {'media': {'format': {'duration': '120'}}})
                study.save_note(project['id'], resource, 'a' * 32, 5, '我的理解', 0)
                record = ai_analysis.run_note_review(project['id'], {'resource': resource}, root / 'work')
                self.assertEqual(record['template'], 'note_review')
                self.assertEqual(record['transcript_label'], '平台字幕')
                self.assertEqual(library.get(project['id'])['resources'][f"analysis/{record['id']}.md"]['transcript_resource'],
                                 'subtitles/selected.srt')

    def test_run_note_analysis_archives_note_id(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            with patch.object(library, 'LIBRARY_ROOT', root / 'library'), \
                 patch.object(ai_settings, 'SETTINGS_PATH', root / 'settings.json'), \
                 patch.object(ai_analysis, 'video_info', return_value={'duration': 120}), \
                 patch.object(ai_analysis, 'transcript_sources', return_value=[{'resource': 'subtitles/selected.srt'}]), \
                 patch.object(ai_analysis, 'load_transcript', return_value={'resource': 'subtitles/selected.srt', 'label': '平台字幕', 'body': '[00:01] 内容', 'merged': False}), \
                 patch.object(model_calls, 'target', return_value={'engine': 'api', 'model': 'fixture'}), \
                 patch.object(ai_settings, 'resolve', return_value={'model': 'fixture'}), \
                 patch.object(model_calls, 'call', return_value=SimpleNamespace(text='## 与字幕对应\n内容', model='fixture', usage={'prompt_tokens': 1})), \
                 patch.object(model_calls, 'provider', return_value='fixture'):
                project = library.ensure({'platform': 'bilibili', 'video_id': 'BV1234567890', 'title': '单条分析'})
                video = root / 'video.mp4'; video.write_bytes(b'video fixture')
                resource = library.import_file(project['id'], video, 'video/test.mp4', 'video',
                                               {'media': {'format': {'duration': '120'}}})
                note_id = 'b' * 32
                study.save_note(project['id'], resource, note_id, 5, '单条理解', 0)
                record = ai_analysis.run_note_analysis(project['id'], {'resource': resource, 'note_id': note_id}, root / 'work')
                self.assertEqual(record['template'], 'note_analysis')
                self.assertEqual(record['note_id'], note_id)


if __name__ == '__main__':
    unittest.main()
