from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StrictInt, StrictStr
from starlette.concurrency import run_in_threadpool

from video_parser.services import books, library
from video_parser.web.security import FILE_HEADERS, local_request


def local_book_request(request: Request, response: Response):
    origin = request.headers.get('origin')
    if origin and origin != 'http://' + request.headers.get('host', ''):
        raise HTTPException(403, '书库仅允许本机同源访问。')
    local_request(request, response)


router = APIRouter(prefix='/api/workspace/books', dependencies=[Depends(local_book_request)])


def checked(operation, *args, **kwargs):
    try:
        return operation(*args, **kwargs)
    except FileNotFoundError as error:
        raise HTTPException(404, '没有找到这本书。') from error
    except TimeoutError as error:
        raise HTTPException(409, '书籍正在保存，请稍后重试。') from error
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


def book_id(identifier: str):
    if not books.BOOK_ID.fullmatch(identifier) or not checked(books.path, identifier, 'book.json').is_file():
        raise HTTPException(404, '没有找到这本书。')
    return identifier


Book = Annotated[str, Depends(book_id)]


class Progress(BaseModel):
    position: StrictInt | StrictStr


class Note(Progress):
    text: str = Field(min_length=1, max_length=5000)


class ReadingProgress(Progress):
    percent: StrictInt | None = Field(default=None, ge=0, le=100)


class Preferences(BaseModel):
    epub_font_size: StrictInt | None = None
    pdf_zoom: StrictInt | None = None


class NoteEdit(BaseModel):
    text: str = Field(min_length=1, max_length=5000)


@router.get('')
def list_books():
    return checked(books.listing)


@router.post('/import', status_code=201)
async def import_book(request: Request, name: Annotated[str, Query(min_length=1, max_length=255)]):
    kind = checked(books.import_format, name)
    root = checked(books.path)
    root.mkdir(parents=True, exist_ok=True)
    identifier = uuid4().hex
    with TemporaryDirectory(prefix='.import-', dir=root) as temporary:
        stage = Path(temporary) / identifier
        stage.mkdir()
        file = stage / ('original.' + kind)
        size = 0
        with file.open('xb') as output:
            async for chunk in request.stream():
                size += len(chunk)
                if size > books.MAX_BYTES:
                    raise HTTPException(413, '单本书最大支持 128 MB。')
                await run_in_threadpool(output.write, chunk)
        await run_in_threadpool(checked, books.validate_file, file, kind)
        book = {'id': identifier, 'name': name, 'format': kind, 'position': None, 'notes': [],
                'created_at': datetime.now(timezone.utc).isoformat(), 'last_read_at': None,
                'bookmarks': [], 'preferences': {}}
        await run_in_threadpool(library.atomic_json, stage / 'book.json', book)
        stage.rename(checked(books.path, identifier))
    return book


@router.get('/{identifier}')
def book_data(identifier: Book):
    return checked(books.read, identifier)


@router.post('/{identifier}/delete')
def delete_book(identifier: Book):
    try:
        return checked(books.remove, identifier)
    except PermissionError as error:
        raise HTTPException(409, '书籍文件暂时无法删除，请稍后重试。') from error


@router.get('/{identifier}/file')
def book_file(identifier: Book):
    book = checked(books.read, identifier)
    file = checked(books.path, identifier, 'original.' + book['format'])
    if not file.is_file():
        raise HTTPException(404, '原书文件不存在。')
    return FileResponse(file, media_type='application/pdf' if book['format'] == 'pdf' else 'application/epub+zip',
                        filename=book['name'], headers=FILE_HEADERS)


@router.post('/{identifier}/progress')
def progress(identifier: Book, data: ReadingProgress):
    return checked(books.change, identifier, data.position, percent=data.percent)


@router.post('/{identifier}/open')
def open_book(identifier: Book):
    return checked(books.opened, identifier)


@router.post('/{identifier}/preferences')
def preferences(identifier: Book, data: Preferences):
    return checked(books.set_preferences, identifier, data.model_dump(exclude_none=True))


@router.post('/{identifier}/notes')
def note(identifier: Book, data: Note):
    return checked(books.change, identifier, data.position, data.text)


@router.post('/{identifier}/notes/{note_id}/edit')
def edit_note(identifier: Book, note_id: str, data: NoteEdit):
    return checked(books.edit_note, identifier, note_id, data.text)


@router.post('/{identifier}/notes/{note_id}/delete')
def delete_note(identifier: Book, note_id: str):
    return checked(books.remove_note, identifier, note_id)


@router.post('/{identifier}/bookmarks')
def bookmark(identifier: Book, data: Progress):
    return checked(books.add_bookmark, identifier, data.position)


@router.post('/{identifier}/bookmarks/{bookmark_id}/delete')
def delete_bookmark(identifier: Book, bookmark_id: str):
    return checked(books.remove_bookmark, identifier, bookmark_id)
