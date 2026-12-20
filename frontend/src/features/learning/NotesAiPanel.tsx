import { useState } from 'react';
import type { AgentTarget, Media } from '../../lib/api';
import type { AgentModelsState } from './useAgentModels';
import type { PersonalNote } from './studyApi';
import NoteCoach from './NoteCoach';
import NotesSplitter from './NotesSplitter';
import NotesHeightSplitter from './NotesHeightSplitter';
import Icon from '../../components/Icon';
import './notes-ai-panel.css';

type Mode = 'coach' | 'note';
type Props = { projectId: string; media: Media; models: AgentModelsState; version: number; busy: boolean; status: string; error: boolean;
  mode: Mode; quotedNote: PersonalNote | null; onModeChange: (mode: Mode) => void; onClearQuote: () => void;
  onAsk: (conversationId: string, question: string, agent: AgentTarget | undefined, noteId?: string) => void; onSeek: (time: number) => void };

export type { Mode as NotesAiMode };

export default function NotesAiPanel({ projectId, media, models, version, busy, status, error, mode, quotedNote, onModeChange, onClearQuote, onAsk, onSeek }: Props) {
  const [panelVersion, setPanelVersion] = useState(0);
  const noteId = mode === 'note' ? quotedNote?.id : undefined;
  function changeMode(next: Mode) {
    onModeChange(next);
    setPanelVersion(value => value + 1);
  }
  return <aside className="notes-ai-rail" aria-label="个人笔记 AI 对话">
    <NotesSplitter />
    <NotesHeightSplitter />
    <div className="notes-ai-panel">
      <div className="notes-ai-tabs" role="tablist" aria-label="AI 对话模式">
        <button type="button" role="tab" aria-selected={mode === 'coach'} onClick={() => changeMode('coach')}>学习教练</button>
        <button type="button" role="tab" aria-selected={mode === 'note'} onClick={() => changeMode('note')}>单个笔记分析</button>
      </div>
      {mode === 'note' && <div className="notes-ai-quote" aria-label="当前引用笔记">
        {quotedNote ? <><Icon name="link-2" /><span>{quotedNote.text.trim() || '无文字笔记'} · {Math.floor(quotedNote.time / 60)}:{String(Math.floor(quotedNote.time) % 60).padStart(2, '0')}</span>
          <button type="button" onClick={onClearQuote} aria-label="清除当前引用" title="清除当前引用"><Icon name="x" /></button></> : <p>请从笔记的更多菜单中引用一条笔记。</p>}
      </div>}
      {quotedNote || mode === 'coach' ? <NoteCoach key={`${projectId}:${media.resource}:${mode}:${noteId || 'all'}:${panelVersion}`} projectId={projectId} resource={media.resource}
        noteId={noteId} models={models} version={version} busy={busy} status={status} error={error}
        onAsk={(conversationId, question, agent) => onAsk(conversationId, question, agent, noteId)} onSeek={onSeek} duration={media.duration} /> : null}
    </div>
  </aside>;
}
