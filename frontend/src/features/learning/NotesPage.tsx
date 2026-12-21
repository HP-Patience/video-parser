import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Panel from '../../components/Panel';
import Icon from '../../components/Icon';
import TimestampNotes from './TimestampNotes';
import NotesAiPanel from './NotesAiPanel';
import NotesHeightSplitter from './NotesHeightSplitter';
import type { NotesAiMode } from './NotesAiPanel';
import type { PersonalNote } from './studyApi';
import type { AgentModelsState } from './useAgentModels';
import type { AgentTarget, AnalysisResult, Media } from '../../lib/api';
import { runWorkflow } from '../../lib/jobs';
import './notes-page.css';

type Props = { visible: boolean; picker: ReactNode; models: AgentModelsState; projectId: string | null; media: Media | null; loading: boolean };
type TaskState = { busy: boolean; status: string; error: boolean };

export default function NotesPage({ visible, picker, models, projectId, media, loading }: Props) {
  const videoKey = projectId && media ? `${projectId}:${media.resource}` : null;
  // Keep drafts mounted across views, without loading notes for unseen videos in the background.
  const [visited, setVisited] = useState<string | null>(null);
  useEffect(() => { if (visible) setVisited(videoKey); }, [visible, videoKey]);
  return <div className="notes-page">
    {visible && picker}
    {loading && !media && <p className="notes-page-status" role="status">正在读取笔记…</p>}
    {!loading && !media && <Panel className="notes-empty"><Icon name="pencil" /><h2>{projectId ? '所选画质尚未归档' : '请选择已归档视频'}</h2></Panel>}
    {projectId && media && (visible || visited === videoKey) && (
      <VideoNotes key={videoKey} projectId={projectId} media={media} models={models} />
    )}
  </div>;
}

function VideoNotes({ projectId, media, models }: { projectId: string; media: Media; models: AgentModelsState }) {
  const [version, setVersion] = useState(0);
  const [task, setTask] = useState<TaskState>({ busy: false, status: '', error: false });
  const [aiMode, setAiMode] = useState<NotesAiMode>('coach');
  const [quotedNote, setQuotedNote] = useState<PersonalNote | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  async function run(path: string, body: Record<string, unknown>) {
    if (task.busy) return;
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

  const review = () => void run(`/projects/${projectId}/note-review-task`, { agent: models.selected });
  const askCoach = async (conversationId: string, question: string, agent?: AgentTarget, noteId?: string) => {
    await run(`/projects/${projectId}/note-coach/${conversationId}/ask-task`, { question, agent, ...(noteId ? { note_id: noteId } : {}) });
  };
  const seek = (_time: number) => undefined;

  return <div className="notes-layout">
    <Panel className="notes-page-panel notes-list-rail">
      <NotesHeightSplitter target="notes-list-rail" storageKey="video-parser:notes-list-height" heightVariable="--notes-list-height" label="调整个人笔记面板高度" />
      <TimestampNotes projectId={projectId} media={media} videoRef={videoRef}
        onSeek={seek} models={models} onReviewNotes={review} reviewVersion={version} reviewing={task.busy} reviewStatus={task.status} reviewError={task.error}
        onQuoteNote={note => { setQuotedNote(note); setAiMode('note'); }} />
    </Panel>
    <NotesAiPanel projectId={projectId} media={media} models={models} version={version}
      busy={task.busy} status={task.status} error={task.error} mode={aiMode} quotedNote={quotedNote}
      onModeChange={setAiMode} onClearQuote={() => { setQuotedNote(null); setAiMode('coach'); }} onAsk={askCoach} onSeek={seek} />
  </div>;
}
