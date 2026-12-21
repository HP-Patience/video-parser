import { useEffect, useState } from 'react';
import type { AgentTarget, Conversation } from '../../lib/api';
import { request } from '../../lib/api';
import { errorText } from './studyApi';
import Markdown from '../../components/Markdown';
import Icon from '../../components/Icon';
import AgentModelPicker from './AgentModelPicker';
import type { AgentModelsState } from './useAgentModels';
import './ai-chat.css';

type Props = { projectId: string; resource: string; noteId?: string; single?: boolean; models: AgentModelsState; version: number; busy: boolean; status: string; error: boolean;
  onAsk: (conversationId: string, question: string, agent?: AgentTarget) => void; onSeek: (time: number) => void; duration: number };

export default function NoteCoach({ projectId, resource, noteId, single: singleMode = false, models, version, busy, status, error, onAsk, onSeek, duration }: Props) {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(true), [failure, setFailure] = useState('');
  const [creating, setCreating] = useState(false);
  const single = singleMode || !!noteId;
  const needsNote = single && !noteId;
  const blocked = busy || loading || creating || !models.configured || needsNote;
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setFailure('');
    if (needsNote) { setConversation(null); setLoading(false); return () => controller.abort(); }
    const query = new URLSearchParams({ resource });
    if (noteId) query.set('note_id', noteId);
    request<{ conversation: Conversation | null }>(`/projects/${projectId}/note-coach?${query}`, controller.signal)
      .then(result => { if (!controller.signal.aborted) setConversation(result.conversation); })
      .catch(reason => { if (!controller.signal.aborted) setFailure(errorText(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId, resource, noteId, version, needsNote]);
  async function submit() {
    const text = question.trim(); if (!text || blocked) return;
    const agent = models.selected;
    setFailure('');
    try {
      let session = conversation;
      if (!session || (session.messages.length && (session.agent?.engine || 'api') !== agent.engine)) {
        setCreating(true);
        const created = await request<{ conversation: Conversation }>(`/projects/${projectId}/note-coach`, new AbortController().signal,
          { resource, agent, ...(noteId ? { note_id: noteId } : {}) });
        session = created.conversation; setConversation(session);
      }
      setQuestion(''); onAsk(session.id, text, agent);
    } catch (reason) { setFailure(errorText(reason)); }
    finally { setCreating(false); }
  }
  return <section className="note-coach" aria-label={single ? '单个笔记分析' : '笔记学习教练'}>
    {!needsNote && <div className="note-coach-heading"><strong>{single ? '单个笔记分析' : '学习教练'}</strong><span>{single ? '基于当前笔记和完整字幕' : '基于全部笔记和完整字幕'}</span></div>}
    {failure && <p className="error-text" role="alert">{failure}</p>}
    <ol className="note-coach-log">{conversation?.messages.map(item => <li key={item.id}>
      <p className="note-coach-question">{item.question}</p><Markdown text={item.answer} onSeek={onSeek} maxSeconds={duration} />
    </li>)}{busy && <li><p className="study-save-status" role="status">{status || '教练正在思考…'}</p></li>}</ol>
    {error && <p className="error-text" role="alert">{status || '教练回答失败，请重试。'}</p>}
    <form className="ai-chat-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="ai-chat-composer">
        <textarea value={question} maxLength={2000} rows={2} disabled={busy || loading || creating || needsNote} placeholder={single ? '问这条笔记：哪里需要修正？下一步该怎么练？' : '问教练：我哪里理解错了？下一步该怎么练？'}
          aria-label={single ? '分析当前笔记' : '向学习教练提问'} onChange={event => setQuestion(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} />
        <div className="ai-chat-actions">
          <AgentModelPicker compact state={models} disabled={busy || creating} />
          <button type="submit" className="primary ai-chat-primary" aria-label={single ? '发送笔记分析问题' : '发送教练问题'} title={single ? '发送笔记分析问题' : '发送教练问题'} disabled={blocked || !question.trim()}><Icon name="arrow-up" /></button>
        </div>
      </div>
    </form>
  </section>;
}
