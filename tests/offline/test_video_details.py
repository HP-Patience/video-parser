import json
import unittest
from unittest.mock import patch

from video_parser.platforms.downloaders.bilibili_downloader import BilibiliDownloader
from video_parser.platforms.downloaders.douyin_downloader import DouyinDownloader
from video_parser.platforms.downloaders.youtube_downloader import YoutubeDownloader
from video_parser.services import videos


class VideoDetailsTests(unittest.TestCase):
    def test_bilibili_uses_publication_not_creation_time(self):
        video = {'title': '课程', 'pic': '', 'desc': '第一行\n\n第二行', 'pubdate': 1704067200, 'ctime': 1704000000}
        play = {'data': {'dash': {'video': [{'baseUrl': 'https://cdn.example/video'}],
                                 'audio': [{'baseUrl': 'https://cdn.example/audio'}]}}}
        with patch.object(BilibiliDownloader, 'fetch_html_data', return_value=(json.dumps(play), json.dumps({'videoData': video}))):
            data = videos.parse_link('https://www.bilibili.com/video/BV1TaqYBcEJc?p=2').metadata
        self.assertEqual(data.get('description'), '第一行\n\n第二行')
        self.assertEqual(data.get('published_at'), '2024-01-01T00:00:00+00:00')

    def test_invalid_optional_values_do_not_block_parsing(self):
        video = {'title': '课程', 'pic': '', 'desc': ['bad'], 'pubdate': 10 ** 30}
        with patch.object(BilibiliDownloader, 'fetch_html_data', return_value=('{}', json.dumps({'videoData': video}))):
            data = videos.parse_link('https://www.bilibili.com/video/BV1TaqYBcEJc', require_video=False).metadata
        self.assertFalse(data.get('description'))
        self.assertFalse(data.get('published_at'))

    def test_douyin_caption_and_time(self):
        downloader = DouyinDownloader.__new__(DouyinDownloader)
        downloader.headers = {}
        downloader.data = {'aweme_detail': {'desc': '视频文案', 'create_time': 1704067200, 'video': {}}}
        with patch('video_parser.platforms.factory.DownloaderFactory.create_downloader', return_value=downloader):
            data = videos.parse_link('https://www.douyin.com/video/7617880126232085627', require_video=False).metadata
        self.assertEqual(data.get('description'), '视频文案')
        self.assertEqual(data.get('published_at'), '2024-01-01T00:00:00+00:00')

    def test_youtube_preserves_date_only_when_time_is_unknown(self):
        payload = {'id': 'eRsGyueVLvQ', 'description': 'Notes', 'upload_date': '20240101'}
        for timestamp, expected in [(None, '2024-01-01'), (1704067200, '2024-01-01T00:00:00+00:00')]:
            with patch.object(YoutubeDownloader, '_data', return_value={**payload, 'timestamp': timestamp}):
                data = videos.parse_link('https://www.youtube.com/watch?v=eRsGyueVLvQ').metadata
            self.assertEqual(data.get('description'), 'Notes')
            self.assertEqual(data.get('published_at'), expected)
