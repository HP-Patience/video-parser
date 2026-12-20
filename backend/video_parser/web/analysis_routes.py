"""AI 分析：模型设置、分析素材、画面预览，以及分析记录（历史、追问、导出）。"""
from typing import Annotated, Literal
import re
from urllib.parse import quote

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, field_validator, model_validator

from video_parser.services import ai_analysis, conversations, ai_settings, ai_startup, ai_runtime, ai_files, docx_export, library, task_runtime, workflows, local_agents, model_calls, subtitle_edits, scrub_frames, study
from video_parser.web import routes
from video_parser.web.security import local_request
from video_parser.services import covers

router = APIRouter(prefix='/api/workspace', dependencies=[Depends(local_request)])
NOT_CONFIGURED = '尚未配置 AI 模型，请在“设置 → AI 模型”里填写。'


def handled(action, *args):
    try:
        return action(*args)
    except ai_analysis.AnalysisError as error:
        raise HTTPException(400, error.user_message) from None
    except KeyError:
        raise HTTPException(404, '找不到这条分析记录或文件，可能已被删除。') from None
    except BlockingIOError as error:
        raise HTTPException(409, str(error)) from None
    except ValueError as error:
        raise HTTPException(400, str(error)) from None
    except FileNotFoundError:
        raise HTTPException(503, '所需本机工具（ffmpeg）缺失，请检查安装。') from None
    except OSError:
        raise HTTPException(507, '无法写入文件，请检查空间与目录权限。') from None
    except RuntimeError as error:  # ai_settings raises short, key-free messages.
        raise HTTPException(502, str(error)) from None


def explicit(value):
    if value is not True:
        raise ValueError('请明确同意把分析材料发送到所选模型服务。')
    return value


class AgentTargetBody(BaseModel):
    model_config = {'extra': 'forbid'}
    engine: Literal['api', 'claude', 'codex', 'opencode', 'dsh'] = 'api'
    model: str = Field(default='', max_length=200, strict=True)
    effort: str = Field(default='', max_length=32, strict=True)
    provider_id: str | None = Field(default=None, pattern=r'^[A-Za-z0-9_-]{1,64}$', strict=True)

    @field_validator('model', 'effort')
    @classmethod
    def valid_selection(cls, value, info):
        if info.field_name == 'model' and info.data.get('engine', 'api') == 'api':
            if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in value):
                raise ValueError('无效模型 ID。')
        else:
            local_agents.normalize({'engine': 'codex', info.field_name: value})
        return value


class AgentDiscoveryBody(BaseModel):
    model_config = {'extra': 'forbid'}
    confirm: Literal[True]
    engine: Literal['all', 'claude', 'codex', 'opencode', 'dsh'] = 'all'
    model: str = Field(default='', max_length=200, strict=True)

    @field_validator('confirm', mode='before')
    @classmethod
    def explicit_discovery(cls, value):
        return explicit(value)

    @field_validator('model')
    @classmethod
    def valid_model(cls, value):
        local_agents.normalize({'engine': 'codex', 'model': value})
        return value


def selected_agent(value=None, fallback=None):
    target = handled(model_calls.target, value.model_dump() if value is not None else fallback)
    if target['engine'] == 'api' and not ai_settings.configured(handled(ai_settings.resolve, target)):
        raise HTTPException(503, NOT_CONFIGURED)
    return handled(local_agents.require, target)


class AnalysisTaskBody(routes.PrepareBody):
    agent: AgentTargetBody | None = None
    consent: Literal[True]
    template: Literal[ai_analysis.PUBLIC_TEMPLATE_IDS] = 'summary'
    templates: list[Literal[ai_analysis.PUBLIC_TEMPLATE_IDS]] | None = Field(default=None, min_length=1, max_length=8)
    source: Literal['both', 'transcript', 'frames'] = 'both'
    transcript_resource: str | None = Field(default=None, max_length=500)
    frame_mode: Literal['scene', 'uniform', 'ai'] = 'scene'
    count: int = Field(default=0, ge=0, le=16, strict=True)
    preview_token: str | None = Field(default=None, pattern=r'^[0-9a-f]{32}$')
    frames: list[Annotated[str, Field(pattern=r'^frame_\d{3}\.jpg$')]] | None = Field(default=None, min_length=1, max_length=16)
    prompt: str = Field(default='', max_length=4000)

    @field_validator('consent', mode='before')
    @classmethod
    def explicit_consent(cls, value):
        return explicit(value)

    @model_validator(mode='after')
    def normalize_templates(self):
        selected = list(self.templates or [self.template])
        if len(selected) != len(set(selected)):
            raise ValueError('分析模板不能重复选择。')
        if 'custom' in selected and not self.prompt.strip():
            raise ValueError('自定义分析需要写下分析要求。')
        self.templates = selected
        self.template = selected[0]
        return self


class PreviewBody(routes.PrepareBody):
    mode: Literal['scene', 'uniform'] = 'scene'
    count: int = Field(default=0, ge=0, le=16, strict=True)


class AskBody(BaseModel):
    agent: AgentTargetBody | None = None
    consent: Literal[True]
    question: str = Field(min_length=1, max_length=2000)

    @field_validator('consent', mode='before')
    @classmethod
    def explicit_consent(cls, value):
        return explicit(value)


class NoteReviewTaskBody(BaseModel):
    model_config = {'extra': 'forbid'}
    agent: AgentTargetBody | None = None
    resource: str = Field(min_length=1, max_length=1000)
    transcript_resource: str | None = Field(default=None, max_length=1000)
    consent: Literal[True]

    @field_validator('consent', mode='before')
    @classmethod
    def explicit_consent(cls, value):
        return explicit(value)


class NoteAnalysisTaskBody(NoteReviewTaskBody):
    note_id: str = Field(pattern=r'^[a-f0-9]{32}$')


class NoteCoachBody(BaseModel):
    model_config = {'extra': 'forbid'}
    agent: AgentTargetBody | None = None
    resource: str = Field(min_length=1, max_length=1000)
    note_id: str | None = Field(default=None, pattern=r'^[a-f0-9]{32}$')


class NoteCoachAskBody(NoteCoachBody):
    consent: Literal[True]
    question: str = Field(min_length=1, max_length=2000)

    @field_validator('consent', mode='before')
    @classmethod
    def explicit_consent(cls, value):
        return explicit(value)

    @field_validator('question')
    @classmethod
    def nonempty_question(cls, value):
        if not value.strip():
            raise ValueError('请输入问题。')
        return value.strip()


class ConfirmBody(BaseModel):
    confirm: Literal[True]


class SettingsBody(BaseModel):
    provider: Literal[tuple(ai_settings.PRESETS)]
    base_url: str = Field(min_length=1, max_length=500)
    model: str = Field(min_length=1, max_length=200)
    api_key: str | None = Field(default=None, max_length=500)
    clear_key: bool = False
    price_input: float | None = Field(default=None, ge=0, le=10000)
    price_output: float | None = Field(default=None, ge=0, le=10000)
    startup: dict | None = None


class RuntimeStartBody(BaseModel):
    model_config = {'extra': 'forbid'}
    confirm: Literal[True]
    provider_id: str | None = Field(default=None, pattern=r'^[A-Za-z0-9_-]{1,64}$', strict=True)

    @field_validator('confirm', mode='before')
    @classmethod
    def explicit_start(cls, value):
        if value is not True:
            raise ValueError('请明确确认启动本机模型。')
        return value


class ModelFileBody(BaseModel):
    model_config = {'extra': 'forbid'}
    field: Literal['model_path', 'vision_path', 'server_path']


class StartupCheckBody(BaseModel):
    startup: dict
    model: str = Field(min_length=1, max_length=200)


def archived_video(identifier, quality_id):
    entry = routes.get_entry(identifier)
    choice = routes.select_session(entry, quality_id or (entry.media['quality_id'] if entry.media else None))
    if not choice['media']:
        raise HTTPException(409, '请先下载并归档所选视频。')
    return entry, choice


def start_analysis(entry, choice, body):
    handled(ai_analysis.validate_material, entry.project_id, body.source, body.transcript_resource, body.frame_mode)
    agent = selected_agent(body.agent)
    handled(model_calls.consent, agent)
    payload = {'resource': choice['media']['resource'], 'quality_id': choice['id'], 'template': body.template, 'templates': body.templates,
               'source': body.source,
               'transcript_resource': body.transcript_resource, 'frame_mode': body.frame_mode, 'count': body.count,
               'preview_token': body.preview_token, 'frames': body.frames, 'prompt': body.prompt.strip(), 'consent': True}
    if agent['engine'] != 'api' or agent.get('provider_id'):
        payload['agent'] = agent
    return handled(workflows.start, 'analysis', entry.project_id, entry.parsed.metadata['title'], payload)


class AgentEnabledBody(BaseModel):
    model_config = {'extra': 'forbid'}
    engine: Literal['claude', 'codex', 'opencode', 'dsh']
    enabled: bool = Field(strict=True)


@router.post('/ai/agents/enabled')
def set_agent_enabled(body: AgentEnabledBody):
    from video_parser.services import agent_controls
    handled(agent_controls.save, body.engine, body.enabled)
    return handled(local_agents.inventory)


# ---- Model settings -------------------------------------------------------------

@router.get('/ai/agents')
def agent_inventory():
    return handled(local_agents.inventory)


@router.post('/ai/agents/discover')
def discover_agents(body: AgentDiscoveryBody):
    # Metadata only. Never send a course, user question, authentication details or account object here.
    return handled(local_agents.discover, body.engine, body.model)


@router.get('/image/settings')
def image_settings():
    return handled(covers.public)


@router.post('/image/settings')
def save_image_settings(body: object = Body(default=None)):
    if not isinstance(body, dict) or body.keys() - {'base_url', 'model', 'api_key', 'clear_key'} or type(body.get('clear_key', False)) is not bool:
        raise HTTPException(422, '生图模型配置格式不正确。')
    return handled(lambda: covers.save(**body))


class CoverBody(BaseModel):
    model_config = {'extra': 'forbid'}
    resource: str = Field(min_length=1, max_length=1000)
    title: str = Field(min_length=1, max_length=200)
    mode: Literal['local', 'ai']
    time: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    caption: str | None = Field(default=None, max_length=80)
    consent: bool = Field(default=False, strict=True)
    base_url: str = Field(default='', max_length=500)
    model: str = Field(default='', max_length=200)


@router.get('/projects/{project_id}/cover/references')
def cover_references(project_id: str, resource: str):
    return handled(covers.references, project_id, resource)


class CoverPlanBody(BaseModel):
    model_config = {'extra': 'forbid'}
    agent: AgentTargetBody | None = None
    resource: str = Field(min_length=1, max_length=1000)
    source: Literal['summary', 'transcript', 'frames']
    consent: bool = Field(strict=True)
    base_url: str = Field(min_length=1, max_length=500)
    model: str = Field(min_length=1, max_length=200)


@router.post('/projects/{project_id}/cover/plan')
def plan_cover(project_id: str, body: CoverPlanBody):
    agent = selected_agent(body.agent) if body.agent else None
    return handled(covers.plan, project_id, body.resource, body.source, body.consent, body.base_url, body.model, agent)


@router.post('/projects/{project_id}/cover/generate')
def generate_cover(project_id: str, body: CoverBody):
    return handled(covers.generate, project_id, body.resource, body.title, body.mode, body.consent, body.base_url, body.model,
                   body.time, body.caption)


@router.post('/projects/{project_id}/cover/apply')
def apply_cover(project_id: str, image: str = Body(embed=True)):
    return handled(covers.apply, project_id, image)


@router.get('/ai/settings')
def get_settings():
    return ai_settings.public()


@router.post('/ai/settings')
def save_settings(body: SettingsBody):
    return handled(ai_settings.save, body.provider, body.base_url, body.model, body.api_key, body.clear_key, body.price_input, body.price_output, body.startup)


@router.post('/ai/providers')
def save_provider(body: object = Body(default=None)):
    allowed = {'id', 'name', 'provider', 'base_url', 'models', 'model', 'api_key', 'clear_key', 'price_input', 'price_output', 'startup', 'activate'}
    if not isinstance(body, dict) or body.keys() - allowed:
        raise HTTPException(422, '供应商配置格式不正确。')
    return handled(lambda: ai_settings.save_provider(**body))


@router.post('/ai/providers/models')
def provider_models(body: object = Body(default=None)):
    if not isinstance(body, dict) or body.keys() - {'id', 'provider', 'base_url', 'api_key'}:
        raise HTTPException(422, '模型列表请求格式不正确。')
    return handled(lambda: ai_settings.discover_models(**body))


@router.post('/ai/providers/{provider_id}/delete')
def delete_provider(provider_id: str):
    return handled(ai_settings.delete_provider, provider_id)


@router.post('/ai/startup/check')
def check_startup(body: StartupCheckBody):
    return handled(ai_startup.inspect, body.startup, body.model)


@router.post('/ai/files/pick')
def pick_model_file(body: ModelFileBody):
    return {'path': handled(ai_files.pick, body.field)}


@router.get('/ai/runtime')
def model_runtime(provider_id: str | None = None):
    if provider_id:
        return handled(ai_runtime.status, handled(ai_settings.resolve, {'provider_id': provider_id}))
    return handled(ai_runtime.status)


@router.post('/ai/runtime/start', status_code=202)
def start_model(body: RuntimeStartBody):
    if body.provider_id:
        return handled(ai_runtime.start, handled(ai_settings.resolve, {'provider_id': body.provider_id}))
    return handled(ai_runtime.start)


@router.post('/ai/settings/test')
def test_settings(body: object = Body(default=None)):
    # Validate here so FastAPI never includes a submitted API key in validation errors.
    if body is not None and (not isinstance(body, dict) or body.keys() - {'targets'}):
        raise HTTPException(422, '测试请求只支持 targets 字段。')
    if body and 'targets' in body:
        return handled(ai_settings.test_targets, body['targets'])
    if not ai_settings.configured():
        raise HTTPException(503, NOT_CONFIGURED)
    return handled(ai_settings.test)


# ---- Material, preview and analysis ---------------------------------------------

@router.post('/projects/{project_id}/episodes/refresh')
def refresh_episodes(project_id: str, body: ConfirmBody):
    from video_parser.services import videos
    project = handled(library.get, project_id)
    if project.get('platform') != 'bilibili':
        raise HTTPException(400, '当前分集解析支持哔哩哔哩多 P 视频；其他平台暂按单集处理。')
    parsed = handled(videos.parse_link, project['source_url'], False)
    if library.identity(parsed.metadata)['key'] != project['key']:
        raise HTTPException(400, '分集解析返回了不同视频，未更新当前项目。')
    handled(library.ensure, parsed.metadata)
    return {'episodes': handled(library.learning_episodes, project_id),
            'collection': parsed.metadata.get('collection')}


@router.get('/projects/{project_id}/subtitle-cues')
def subtitle_cues(project_id: str, resource: str = ''):
    project = handled(library.get, project_id)
    sources = handled(ai_analysis.transcript_sources, project, True)
    preferred = next((row['resource'] for row in library.translation_records(project) if row['language'] == 'zh' and any(source['resource'] == row['resource'] for source in sources)), '')
    chosen = resource or preferred or (sources[0]['resource'] if sources else '')
    if not chosen:
        return {'sources': sources, 'resource': '', 'cues': []}
    if not any(row['resource'] == chosen for row in sources):
        raise HTTPException(404, '字幕已变化，请刷新字幕列表。')
    path = handled(library.resource_from_project, project, chosen)
    cues = handled(ai_analysis.parse_cues, path.read_text(encoding='utf-8', errors='replace'), True)
    return {'sources': sources, 'resource': chosen, 'cues': [{'time': time, 'text': text} for time, text in cues]}


class CueEditBody(BaseModel):
    model_config = {'extra': 'forbid'}
    time: float = Field(ge=0, le=1000000)
    text: str = Field(min_length=1, max_length=subtitle_edits.MAX_CUE_CHARS)


class SubtitleEditBody(BaseModel):
    model_config = {'extra': 'forbid'}
    resource: str = Field(min_length=1, max_length=1000)
    edits: list[CueEditBody] = Field(min_length=1, max_length=2000)


class SubtitleResourceBody(BaseModel):
    model_config = {'extra': 'forbid'}
    resource: str = Field(min_length=1, max_length=1000)


@router.post('/projects/{project_id}/subtitle-edits')
def save_subtitle_edits(project_id: str, body: SubtitleEditBody):
    """校对结果另存为新版本；原字幕文件保持不变。"""
    try:
        return subtitle_edits.save(project_id, body.resource, [{'time': item.time, 'text': item.text} for item in body.edits])
    except KeyError:
        raise HTTPException(404, '找不到这个视频项目或字幕，请刷新后重试。') from None
    except ValueError as error:
        raise HTTPException(400, str(error)) from None
    except OSError:
        raise HTTPException(507, '无法写入校对版本，请检查磁盘空间与目录权限。') from None


@router.get('/projects/{project_id}/subtitle-edits/draft')
def load_subtitle_draft(project_id: str, resource: str = ''):
    if not resource:
        raise HTTPException(422, '缺少字幕资源。')
    try:
        return subtitle_edits.load_draft(project_id, resource)
    except KeyError:
        raise HTTPException(404, '找不到这个视频项目或字幕，请刷新后重试。') from None


@router.post('/projects/{project_id}/subtitle-edits/draft')
def save_subtitle_draft(project_id: str, body: SubtitleEditBody):
    try:
        return subtitle_edits.save_draft(project_id, body.resource, [{'time': item.time, 'text': item.text} for item in body.edits])
    except KeyError:
        raise HTTPException(404, '找不到这个视频项目或字幕，请刷新后重试。') from None
    except ValueError as error:
        raise HTTPException(400, str(error)) from None
    except OSError:
        raise HTTPException(507, '无法保存字幕临时修改，请检查磁盘空间与目录权限。') from None


@router.post('/projects/{project_id}/subtitle-edits/discard')
def discard_subtitle_draft(project_id: str, body: SubtitleResourceBody):
    try:
        subtitle_edits.discard_draft(project_id, body.resource)
        return {'discarded': True}
    except KeyError:
        raise HTTPException(404, '找不到这个视频项目或字幕，请刷新后重试。') from None


@router.post('/projects/{project_id}/subtitle-edits/overwrite')
def overwrite_subtitle(project_id: str, body: SubtitleEditBody):
    try:
        return subtitle_edits.overwrite(project_id, body.resource, [{'time': item.time, 'text': item.text} for item in body.edits])
    except KeyError:
        raise HTTPException(409, '当前字幕资源已变化或不可写，请先刷新字幕列表后重试。') from None
    except ValueError as error:
        raise HTTPException(400, str(error)) from None
    except OSError:
        raise HTTPException(507, '无法覆盖当前字幕文件，请检查磁盘空间与目录权限。') from None


@router.get('/projects/{project_id}/analysis/context')
def analysis_context(project_id: str, resource: str = ''):
    return {**handled(ai_analysis.context, project_id, resource), 'ai': ai_settings.public()}


@router.post('/videos/{identifier}/analysis/frames')
def preview_frames(identifier: str, body: PreviewBody):
    entry, choice = archived_video(identifier, body.quality_id)
    return handled(ai_analysis.create_preview, entry.project_id, choice['media']['resource'], body.mode, body.count)


@router.get('/analysis/previews/{token}/{name}')
def preview_image(token: str, name: str):
    return FileResponse(handled(ai_analysis.preview_file, token, name), media_type='image/jpeg', headers={'Cache-Control': 'private, max-age=600'})


# ---- Records ------------------------------------------------------------------

def project_busy(project_id):
    with workflows.lock:
        return any(job.project_id == project_id and job.kind == 'analysis' and job.state in task_runtime.ACTIVE for job in workflows.jobs.values())


@router.get('/projects/{project_id}/analyses')
def list_records(project_id: str):
    return {'records': handled(ai_analysis.records, project_id)}


@router.post('/projects/{project_id}/analyses/{record_id}/delete')
def delete_record(project_id: str, record_id: str, body: ConfirmBody):
    if project_busy(project_id):
        raise HTTPException(409, '这个视频正在分析或追问，请完成后再删除记录。')
    handled(ai_analysis.delete, project_id, record_id)
    return {'records': handled(ai_analysis.records, project_id)}


@router.post('/projects/{project_id}/analyses/{record_id}/ask-task', status_code=202)
def ask_task(project_id: str, record_id: str, body: AskBody):
    agent = selected_agent(body.agent)
    handled(ai_analysis.record, project_id, record_id)
    project = handled(library.get, project_id)
    handled(model_calls.consent, agent)
    payload = {'mode': 'ask', 'record': record_id, 'question': body.question.strip(), 'consent': True}
    if agent['engine'] != 'api' or agent.get('provider_id'):
        payload['agent'] = agent
    return handled(workflows.start, 'analysis', project_id, project['title'], payload)


@router.post('/projects/{project_id}/note-review-task', status_code=202)
def note_review_task(project_id: str, body: NoteReviewTaskBody):
    project = handled(library.get, project_id)
    handled(ai_analysis.video_info, project, body.resource)
    handled(ai_analysis.validate_material, project_id, 'transcript', body.transcript_resource)
    handled(study.analysis_notes, project_id, body.resource)
    agent = selected_agent(body.agent)
    handled(model_calls.consent, agent)
    payload = {'mode': 'note_review', 'resource': body.resource, 'transcript_resource': body.transcript_resource,
               'consent': True}
    if agent['engine'] != 'api' or agent.get('provider_id'):
        payload['agent'] = agent
    return handled(workflows.start, 'analysis', project_id, project['title'], payload)


@router.post('/projects/{project_id}/note-analysis-task', status_code=202)
def note_analysis_task(project_id: str, body: NoteAnalysisTaskBody):
    project = handled(library.get, project_id)
    handled(ai_analysis.video_info, project, body.resource)
    handled(ai_analysis.validate_material, project_id, 'transcript', body.transcript_resource)
    notes = handled(study.analysis_notes, project_id, body.resource)
    if not any(note['id'] == body.note_id for note in notes):
        raise HTTPException(404, '找不到这条个人笔记，请刷新后重试。')
    agent = selected_agent(body.agent)
    handled(model_calls.consent, agent)
    payload = {'mode': 'note_analysis', 'resource': body.resource, 'note_id': body.note_id,
               'transcript_resource': body.transcript_resource, 'consent': True}
    if agent['engine'] != 'api' or agent.get('provider_id'):
        payload['agent'] = agent
    return handled(workflows.start, 'analysis', project_id, project['title'], payload)


@router.get('/projects/{project_id}/note-coach')
def note_coach(project_id: str, resource: str, note_id: str | None = None):
    if note_id is not None and not re.fullmatch(r'[a-f0-9]{32}', note_id):
        raise HTTPException(422, '笔记引用无效，请刷新后重试。')
    sessions = [item for item in handled(conversations.list_sessions, project_id, 'note_coach')
                if item.get('video_resource') == resource and item.get('note_id') == note_id]
    return {'conversation': sessions[0] if sessions else None}


@router.post('/projects/{project_id}/note-coach')
def create_note_coach(project_id: str, body: NoteCoachBody):
    agent = selected_agent(body.agent)
    return {'conversation': handled(conversations.create_note_coach, project_id, body.resource, agent, body.note_id)}


@router.post('/projects/{project_id}/note-coach/{conversation_id}/ask-task', status_code=202)
def ask_note_coach(project_id: str, conversation_id: str, body: NoteCoachAskBody):
    session = handled(conversations.get, project_id, conversation_id)
    if session.get('kind') != 'note_coach':
        raise HTTPException(400, '这不是笔记学习教练会话。')
    if session.get('note_id') != body.note_id:
        raise HTTPException(409, '当前会话的笔记引用已变化，请重新打开单个笔记分析。')
    agent = selected_agent(body.agent, session.get('agent'))
    handled(model_calls.consent, agent)
    project = handled(library.get, project_id)
    payload = {'mode': 'note_coach', 'conversation': conversation_id, 'resource': body.resource,
               'question': body.question, 'consent': True, 'agent': agent, 'note_id': body.note_id}
    return handled(workflows.start, 'analysis', project_id, project['title'], payload)


@router.post('/projects/{project_id}/analyses/{record_id}/clear-context')
def clear_context(project_id: str, record_id: str):
    if project_busy(project_id):
        raise HTTPException(409, '这个视频正在分析或追问，请完成后再清空上下文。')
    handled(ai_analysis.clear_context, project_id, record_id)
    return {'records': handled(ai_analysis.records, project_id)}


def download(content, media, name, extension):
    return Response(content, media_type=media, headers={
        'Content-Disposition': f"attachment; filename=\"export.{extension}\"; filename*=UTF-8''{quote(name + '.' + extension)}",
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})


@router.get('/projects/{project_id}/analyses/{record_id}/export')
def export_record(project_id: str, record_id: str, format: Literal['md', 'docx', 'anki', 'csv'] = 'md'):
    if format in ('anki', 'csv'):
        if format == 'anki':
            content, filename = handled(ai_analysis.export_anki, project_id, record_id)
            return download(content, 'text/csv; charset=utf-8', filename, 'csv')
        content, filename = handled(ai_analysis.export_quiz_csv, project_id, record_id)
        return download(content, 'text/csv; charset=utf-8', filename, 'csv')
    markdown, filename = handled(ai_analysis.export_markdown, project_id, record_id)
    if format == 'docx':
        content = docx_export.build(markdown, filename)
        media = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    else:
        content, media = markdown.encode('utf-8'), 'text/markdown; charset=utf-8'
    return download(content, media, filename, format)


# ---- Independent video conversations -------------------------------------------

class ConversationBody(BaseModel):
    model_config = {'extra': 'forbid'}
    agent: AgentTargetBody | None = None
    resource: str = Field(min_length=1, max_length=1000)


class ImageRef(BaseModel):
    model_config = {'extra': 'forbid'}
    name: str = Field(pattern=r'^[a-f0-9]{64}\.(?:jpg|png|webp|gif)$')


class ConversationAskBody(AskBody):
    model_config = {'extra': 'forbid'}
    resource: str = Field(min_length=1, max_length=1000)
    position: float = Field(ge=0, allow_inf_nan=False)
    images: list[ImageRef] = Field(default_factory=list, max_length=4)

    @field_validator('question')
    @classmethod
    def nonempty_question(cls, value):
        if not value.strip():
            raise ValueError('请输入问题。')
        return value.strip()


@router.get('/projects/{project_id}/conversations')
def conversation_list(project_id: str):
    return {'conversations': handled(conversations.list_sessions, project_id)}


@router.get('/projects/{project_id}/conversations/context')
def conversation_context(project_id: str, resource: str):
    return handled(conversations.availability, project_id, resource)


@router.post('/projects/{project_id}/conversations/migrate')
def migrate_conversations(project_id: str):
    if project_busy(project_id):
        raise HTTPException(409, '请等待当前视频任务结束后再读取历史对话。')
    return {'conversations': handled(conversations.migrate, project_id)}


@router.post('/projects/{project_id}/conversations')
def new_conversation(project_id: str, body: ConversationBody):
    return {'conversation': handled(conversations.create, project_id, body.resource, body.agent.model_dump() if body.agent else None)}


class ConversationClearBody(BaseModel):
    model_config = {'extra': 'forbid'}
    resource: str = Field(min_length=1, max_length=1000, strict=True)
    expected_last_message_id: str | None = Field(max_length=200)
    confirm: Literal[True]

    @field_validator('confirm', mode='before')
    @classmethod
    def explicit_clear(cls, value):
        if value is not True:
            raise ValueError('请确认清空当前对话上下文。')
        return value


@router.post('/projects/{project_id}/conversations/{conversation_id}/clear-context')
def clear_conversation_context(project_id: str, conversation_id: str, body: ConversationClearBody):
    # Hold the same lock as job submission across the check and metadata transaction.
    with workflows.lock:
        if any(job.project_id == project_id and job.kind == 'analysis' and job.state in task_runtime.ACTIVE for job in workflows.jobs.values()):
            raise HTTPException(409, '这个视频正在分析或追问，请完成后再清空上下文。')
        return {'conversation': handled(conversations.clear_context, project_id, conversation_id,
                                       body.resource, body.expected_last_message_id)}


@router.post('/projects/{project_id}/conversations/{conversation_id}/ask-task', status_code=202)
def ask_conversation(project_id: str, conversation_id: str, body: ConversationAskBody):
    session = handled(conversations.get, project_id, conversation_id)
    agent = selected_agent(body.agent, session.get('agent'))
    handled(conversations.check_agent, session, agent)
    if session.get('video_resource') not in (None, body.resource):
        raise HTTPException(400, '这个对话属于另一个视频，请切换对话或新建。')
    handled(conversations.require_ready, project_id, body.resource)
    project = handled(library.get, project_id)
    info = handled(ai_analysis.video_info, project, body.resource)
    if body.position > info['duration']:
        raise HTTPException(400, '视频时间超出时长，请重新提问。')
    handled(model_calls.consent, agent)
    payload = {'mode': 'conversation', 'conversation': conversation_id, 'resource': body.resource,
        'position': body.position, 'question': body.question, 'consent': True,
        'images': [image.model_dump() for image in body.images]}
    if agent['engine'] != 'api' or agent.get('provider_id'):
        payload['agent'] = agent
    return handled(workflows.start, 'analysis', project_id, project['title'], payload)


@router.get('/projects/{project_id}/preview-frame')
def preview_frame(project_id: str, resource: str, time: float = 0):
    """One thumbnail for the player's scrub bar; cached per second on disk."""
    path = handled(scrub_frames.frame, project_id, resource, time)
    return Response(path.read_bytes(), media_type='image/jpeg',
                    headers={'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff'})
