"""Local books and study data, independent of the video library."""
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from uuid import uuid4
from zipfile import BadZipFile, ZipFile

from video_parser.services import library

MAX_BYTES = 128 * 1024 * 1024
BOOK_ID = re.compile(r'[a-f0-9]{32}')


def path(*parts):
    parent = library.CONFIG_PATH.parent
    result = parent.joinpath('Books', *parts)
    for item in (result, *result.parents):
        if item == parent:
            break
        if item.is_symlink() or getattr(item, 'is_junction', lambda: False)():
            raise ValueError('书库不允许链接路径。')
    return result


def read(identifier):
    book = json.loads(path(identifier, 'book.json').read_text(encoding='utf-8'))
    for key, default in (('position', None), ('notes', []), ('created_at', None), ('last_read_at', None),
                         ('bookmarks', []), ('preferences', {})):
        book.setdefault(key, default)
    return book


def summary(book):
    return {key: book.get(key) for key in
            ('id', 'name', 'format', 'position', 'percent', 'created_at', 'last_read_at')}


def listing():
    result = []
    for item in sorted(path().glob('*/book.json')):
        if BOOK_ID.fullmatch(item.parent.name):
            try:
                result.append(summary(read(item.parent.name)))
            except FileNotFoundError:
                continue  # Deleted after the directory scan.
    result.sort(key=lambda book: (book['last_read_at'] or '', book['created_at'] or '', book['name'].casefold()),
                reverse=True)
    return result


def import_format(name):
    suffix = Path(name).suffix.lower()
    if suffix not in ('.epub', '.pdf') or not Path(name).stem.strip() or re.search(r'[/\\\x00-\x1f]', name):
        raise ValueError('请选择 EPUB 或 PDF 文件。')
    return suffix[1:]


def validate_file(file, kind):
    if kind == 'pdf':
        with file.open('rb') as source:
            if not source.read(8).startswith(b'%PDF-'):
                raise ValueError('文件不是有效的 PDF。')
        return
    try:
        with ZipFile(file) as archive:
            entries = archive.infolist()
            if (len(entries) > 10000 or sum(item.file_size for item in entries) > 256 * 1024**2
                    or archive.getinfo('mimetype').file_size != 20
                    or archive.read('mimetype') != b'application/epub+zip'
                    or 'META-INF/container.xml' not in archive.namelist()):
                raise ValueError('EPUB 格式不正确或解压后过大。')
    except (BadZipFile, KeyError, RuntimeError, NotImplementedError) as error:
        raise ValueError('文件不是有效的 EPUB。') from error


def study_lock(identifier):
    # Keep the lock outside the book directory so Windows can rename that directory.
    return library.file_lock(path('.locks', identifier + '.lock'), timeout=3)


def remove(identifier):
    if not BOOK_ID.fullmatch(identifier):
        raise ValueError('书籍编号无效。')
    with study_lock(identifier):
        root = path().resolve(strict=True)
        directory = path(identifier).resolve(strict=True)
        if directory.parent != root or directory.name != identifier:
            raise ValueError('书库路径无效。')
        read(identifier)
        with TemporaryDirectory(prefix='.delete-', dir=root) as temporary:
            directory.rename(Path(temporary) / identifier)
    return {'ok': True}


def validate_position(book, position):
    if book['format'] == 'pdf':
        valid = type(position) is int and 1 <= position <= 1000000
    else:
        valid = isinstance(position, str) and len(position) <= 2048 and re.fullmatch(r'epubcfi\([^\r\n]+\)', position)
    if not valid:
        raise ValueError('阅读位置无效。')


def opened(identifier):
    with study_lock(identifier):
        book = read(identifier)
        book['last_read_at'] = datetime.now(timezone.utc).isoformat()
        library.atomic_json(path(identifier, 'book.json'), book)
        return book


def set_preferences(identifier, changes):
    with study_lock(identifier):
        book = read(identifier)
        if not changes:
            raise ValueError('没有需要保存的阅读设置。')
        preferences = book['preferences']
        for key, value in changes.items():
            if key == 'epub_font_size':
                if book['format'] != 'epub' or type(value) is not int or not 14 <= value <= 28:
                    raise ValueError('EPUB 字号需为 14-28。')
            elif key == 'pdf_zoom':
                if book['format'] != 'pdf' or type(value) is not int or not 25 <= value <= 400:
                    raise ValueError('PDF 缩放需为 25-400。')
            else:
                raise ValueError('阅读设置无效。')
            preferences[key] = value
        library.atomic_json(path(identifier, 'book.json'), book)
        return {'preferences': preferences}


def change(identifier, position, text=None, *, percent=None):
    with study_lock(identifier):
        book = read(identifier)
        validate_position(book, position)
        if text is None:
            if percent is not None or book['position'] != position:
                book['percent'] = percent
            book['position'] = position
            result = {'position': position}
        else:
            if not text.strip() or len(book['notes']) >= 2000:
                raise ValueError('笔记不能为空，且每本书最多保存 2000 条笔记。')
            result = {'id': uuid4().hex, 'position': position, 'text': text.strip()}
            book['notes'].append(result)
        library.atomic_json(path(identifier, 'book.json'), book)
        return result


def add_bookmark(identifier, position):
    with study_lock(identifier):
        book = read(identifier)
        validate_position(book, position)
        if len(book['bookmarks']) >= 2000:
            raise ValueError('每本书最多保存 2000 条书签。')
        result = {'id': uuid4().hex, 'position': position}
        book['bookmarks'].append(result)
        library.atomic_json(path(identifier, 'book.json'), book)
        return result


def remove_bookmark(identifier, bookmark_id):
    with study_lock(identifier):
        book = read(identifier)
        bookmark = next((item for item in book['bookmarks'] if item.get('id') == bookmark_id), None)
        if bookmark is None:
            raise FileNotFoundError('没有找到这个书签。')
        book['bookmarks'].remove(bookmark)
        library.atomic_json(path(identifier, 'book.json'), book)
        return {'ok': True}


def edit_note(identifier, note_id, text):
    with study_lock(identifier):
        book = read(identifier)
        note = next((item for item in book['notes'] if item.get('id') == note_id), None)
        if note is None:
            raise FileNotFoundError('没有找到这条笔记。')
        if not text.strip():
            raise ValueError('笔记不能为空。')
        note['text'] = text.strip()
        library.atomic_json(path(identifier, 'book.json'), book)
        return note


def remove_note(identifier, note_id):
    with study_lock(identifier):
        book = read(identifier)
        note = next((item for item in book['notes'] if item.get('id') == note_id), None)
        if note is None:
            raise FileNotFoundError('没有找到这条笔记。')
        book['notes'].remove(note)
        library.atomic_json(path(identifier, 'book.json'), book)
        return {'ok': True}
