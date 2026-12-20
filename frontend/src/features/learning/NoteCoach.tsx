import { useEffect, useState } from 'react';
import type { AgentTarget, Conversation } from '../../lib/api';
import { request } from '../../lib/api';
import { errorText } from './studyApi';
import Markdown from '../../components/Markdown';
import Icon from '../../components/Icon';

type Props = { projectId: string; resource: string; agent?: AgentTarget; version: number; busy: boolean; status: string; error: boolean;
  onAsk: (conversationId: string, question: string, agent?: AgentTarget) => void; onSeek: (time: number) => void; duration: number };

export default function NoteCoach({ projectId, resource, agent, version, busy, status, error, onAsk, onSeek, duration }: Props) {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(true), [failure, setFailure] = useState('');
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setFailure('');
    request<{ conversation: Conversation | null }>(`/projects/${projectId}/note-coach?resource=${encodeURIComponent(resource)}`, controller.signal)
      .then(result => { if (!controller.signal.aborted) setConversation(result.conversation); })
      .catch(reason => { if (!controller.signal.aborted) setFailure(errorText(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId, resource, version]);
  async function submit() {
    const text = question.trim(); if (!text || busy || loading) return;
    setFailure('');
    try {
      let session = conversation;
      if (!session) {
        const created = await request<{ conversation: Conversation }>(`/projects/${projectId}/note-coach`, new AbortController().signal, { resource, agent });
        session = created.conversation; setConversation(session);
      }
      setQuestion(''); onAsk(session.id, text, agent);
    } catch (reason) { setFailure(errorText(reason)); }
  }
  return <section className="note-coach" aria-label="笔记学习教练">
    <div className="note-coach-heading"><strong>学习教练</strong><span>基于全部笔记和完整字幕</span></div>
    {loading && <p className="study-save-status" role="status">正在读取教练会话…</p>}
    {failure && <p className="error-text" role="alert">{failure}</p>}
    <ol className="note-coach-log">{conversation?.messages.map(item => <li key={item.id}>
      <p className="note-coach-question">{item.question}</p><Markdown text={item.answer} onSeek={onSeek} maxSeconds={duration} />
    </li>)}{busy && <li><p className="study-save-status" role="status">{status || '教练正在思考…'}</p></li>}</ol>
    {error && <p className="error-text" role="alert">{status || '教练回答失败，请重试。'}</p>}
    <form className="note-coach-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <textarea value={question} maxLength={2000} rows={2} disabled={busy || loading} placeholder="问教练：我哪里理解错了？下一步该怎么练？"
        aria-label="向学习教练提问" onChange={event => setQuestion(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} />
      <button type="submit" className="primary" aria-label="发送教练问题" title="发送教练问题" disabled={busy || loading || !question.trim()}><Icon name="arrow-up" /></button>
    </form>
  </section>;
}
