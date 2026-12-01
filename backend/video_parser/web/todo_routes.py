"""Locally hosted task app embedded by the React workspace."""
from fastapi import APIRouter, Depends

from video_parser.services.todo_app import entry_url
from video_parser.web.security import local_request

router = APIRouter(prefix='/api/workspace/todo', dependencies=[Depends(local_request)])


@router.get('/entry')
def entry():
    return {'url': entry_url()}
