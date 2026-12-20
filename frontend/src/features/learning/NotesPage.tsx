import { useEffect, useRef, useState } from 'react';
import Panel, { PanelTitle } from '../../components/Panel';
import Select from '../../components/Select';
import Icon from '../../components/Icon';
import TimestampNotes from './TimestampNotes';
import NotesAiPanel from './NotesAiPanel';
import NotesHeightSplitter from './NotesHeightSplitter';
import type { NotesAiMode } from './NotesAiPanel';
import type { PersonalNote } from './studyApi';
import type { AgentModelsState } from './useAgentModels';
import type { AgentTarget, AnalysisResult, Media, ParsedVideo, VideoProjectSummary } from '../../lib/api';
import { request } from '../../lib/api';
import { runWorkflow } from '../../lib/jobs';
import './notes-page.css';

type Props = { visible: boolean; models: AgentModelsState };
type TaskState = { busy: boolean; status: string; error: boolean };

export default function NotesPage({ visible, models }: Props) {
  const [projects, setProjects] = useState<VideoProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [parsed, setParsed] = useState<ParsedVideo | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [task, setTask] = useState<TaskState>({ busy: false, status: '', error: false });
  const [aiMode, setAiMode] = useState<NotesAiMode>('coach');
  const [quotedNote, setQuotedNote] = useState<PersonalNote | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setLoading(true); setError('');
    request<{ projects: VideoProjectSummary[] }>('/projects', controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setProjects(result.projects);
        setSelectedId(current => current && result.projects.some(item => item.id === current) ? current : result.projects[0]?.id || '');
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '无法读取视频项目。'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [visible]);

  useEffect(() => {
    if (!selectedId) { setParsed(null); setMedia(null); setQuotedNote(null); setAiMode('coach'); return; }
    const controller = new AbortController();
    setLoading(true); setError('');
    request<ParsedVideo>(`/projects/${selectedId}/resume`, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setParsed(result);
        setMedia(result.media || result.qualities.find(item => item.media)?.media || null);
        setQuotedNote(null); setAiMode('coach');
      })
      .catch(reason => { if (!controller.signal.aborted) { setParsed(null); setMedia(null); setError(reason instanceof Error ? reason.message : '无法读取这个视频的笔记。'); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selectedId]);

  async function run(path: string, body: Record<string, unknown>) {
    if (!parsed || !media || task.busy) return;
    setTask({ busy: true, status: '正在准备 AI 任务…', error: false });
    try {
      await runWorkflow<AnalysisResult>(path, { ...body, resource: media.resource, consent: true }, new AbortController().signal,
        job => setTask(current => ({ ...current, status: job.message })));
      setVersion(value => value + 1);
      setTask({ busy: false, status: '分析完成', error: false });
    } catch (reason) {
      setTask({ busy: false, status: reason instanceof Error ? reason.message : 'AI 任务失败，请重试。', error: true });
    }
  }

  const review = () => void run(`/projects/${selectedId}/note-review-task`, { agent: models.selected });
  const askCoach = async (conversationId: string, question: string, agent?: AgentTarget, noteId?: string) => {
    if (!parsed || !media) return;
    await run(`/projects/${selectedId}/note-coach/${conversationId}/ask-task`, { question, agent, ...(noteId ? { note_id: noteId } : {}) });
  };
  const seek = (_time: number) => undefined;

  return <main className="notes-page" aria-labelledby="notes-page-title">
    <div className="notes-page-heading">
      <div><p className="notes-page-kicker">学习资料</p><PanelTitle id="notes-page-title">个人笔记</PanelTitle>
        <p className="notes-page-subtitle">选择一个视频，集中查看笔记并使用 AI 学习工具。</p></div>
      <label className="notes-video-picker"><span>当前视频</span>
        <Select ariaLabel="选择笔记视频" value={selectedId} disabled={loading || !projects.length}
          onChange={setSelectedId} options={projects.map(item => ({ value: item.id, label: item.episode_title || item.title }))} />
      </label>
    </div>
    {error && <p className="error-text" role="alert">{error}</p>}
    {loading && <p className="notes-page-status" role="status">正在读取笔记…</p>}
    {!loading && !projects.length && <Panel className="notes-empty"><Icon name="pencil" /><h2>还没有视频笔记</h2><p>先在视频工作台解析并归档一个视频，再回来记录笔记。</p></Panel>}
    {parsed && media && <>
      <section className="notes-video-context" aria-label="当前笔记视频">
        <div><span className="notes-video-platform">{parsed.platform}</span><h2>{parsed.title}</h2></div>
        <span>{Math.round(media.duration / 60)} 分钟</span>
      </section>
      <div className="notes-layout">
        <Panel className="notes-page-panel notes-list-rail">
          <NotesHeightSplitter target="notes-list-rail" storageKey="video-parser:notes-list-height" heightVariable="--notes-list-height" label="调整个人笔记面板高度" />
          <TimestampNotes key={`${parsed.project.id}:${media.resource}`} projectId={parsed.project.id} media={media} videoRef={videoRef}
            onSeek={seek} models={models} onReviewNotes={review} reviewVersion={version} reviewing={task.busy} reviewStatus={task.status} reviewError={task.error}
            onQuoteNote={note => { setQuotedNote(note); setAiMode('note'); }} />
        </Panel>
        <NotesAiPanel key={`${parsed.project.id}:${media.resource}`} projectId={parsed.project.id} media={media} models={models} version={version}
          busy={task.busy} status={task.status} error={task.error} mode={aiMode} quotedNote={quotedNote}
          onModeChange={setAiMode} onClearQuote={() => { setQuotedNote(null); setAiMode('coach'); }} onAsk={askCoach} onSeek={seek} />
      </div>
    </>}
  </main>;
}
