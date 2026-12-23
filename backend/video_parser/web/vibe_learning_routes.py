"""Vibe Learning, an independent local service embedded by the React workspace."""
from fastapi import APIRouter, Depends, HTTPException

from video_parser.services import vibe_learning
from video_parser.web.security import local_request

router = APIRouter(prefix='/api/workspace/vibe-learning', dependencies=[Depends(local_request)])


@router.get('/entry')
def entry():
    try:
        return {'url': vibe_learning.entry_url()}
    except (OSError, RuntimeError) as error:
        raise HTTPException(503, str(error)) from None
