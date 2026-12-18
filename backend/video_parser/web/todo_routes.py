"""Locally hosted task app embedded by the React workspace."""
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from video_parser.services import ai_analysis, todo_planning
from video_parser.services.todo_app import entry_url
from video_parser.web.security import local_request

router = APIRouter(prefix='/api/workspace/todo', dependencies=[Depends(local_request)])


@router.get('/entry')
def entry():
    return {'url': entry_url()}


class PlanBody(BaseModel):
    model_config = {'extra': 'forbid', 'str_strip_whitespace': True}
    text: str = Field(min_length=1, max_length=4000)
    mode: Literal['plan', 'review'] = 'plan'
    reason: str = Field(default='', max_length=2000)
    days: int = Field(default=30, ge=1, le=3650, strict=True)
    endpoint: str
    model: str
    consent: bool = Field(default=False, strict=True)


@router.post('/plan')
def plan(body: PlanBody):
    try:
        return todo_planning.plan(body)
    except ai_analysis.AnalysisError as error:
        raise HTTPException(502, error.user_message) from None
    except BlockingIOError as error:
        raise HTTPException(409, str(error)) from None
    except ValueError as error:
        raise HTTPException(400, str(error)) from None
    except (OSError, RuntimeError) as error:
        raise HTTPException(503, '待办服务不可用，请检查 Node.js 和本机规划文件。') from error
