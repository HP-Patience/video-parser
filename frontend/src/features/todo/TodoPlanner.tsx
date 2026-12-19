import { useState } from 'react';
import Icon from '../../components/Icon';
import Select from '../../components/Select';
import type { AISettings } from '../../lib/api';
import './todo.css';

export default function TodoPlanner({ entry }: { entry: AISettings }) {
  const [review, setReview] = useState(false);
  const [days, setDays] = useState(30);
  const [text, setText] = useState('');
  const [prompt, setPrompt] = useState<{ question: string; needs_reason?: boolean }>();
  const [answer, setAnswer] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const external = entry.configured && !entry.local;
  function reset() {
    setPrompt(undefined); setAnswer(''); setReason(''); setMessage(''); setError('');
  }
  async function submit() {
    if (busy) return;
    const request = prompt && !prompt.needs_reason ? `${text}\n${prompt.question}\n${answer}` : text;
    const explanation = prompt?.needs_reason ? answer : reason;
    setBusy(true); setMessage(''); setError('');
    try {
      const response = await fetch('/api/workspace/todo/plan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: request.trim() || `复盘最近 ${days} 天的任务`, days, reason: explanation,
          mode: review ? 'review' : 'plan', model: entry.model, endpoint: entry.base_url, consent }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : '请检查输入长度和格式。');
      if (data.question) {
        setText(request); setReason(explanation); setAnswer(''); setPrompt(data); return;
      }
      reset(); setText('');
      if (review) setMessage([data.unchanged ? '偏好未变' : '已更新规划偏好', data.summary, data.profile].filter(Boolean).join('\n'));
      else {
        const items = data.results.map((item: { title?: string; name?: string; dueDate?: number; allDay?: boolean }) => {
          const date = item.dueDate ? new Date(item.dueDate).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric',
            ...(item.allDay ? {} : { hour: '2-digit', minute: '2-digit' }) }) : '';
          return [date, item.title || item.name].filter(Boolean).join(' ');
        });
        setMessage(`已写入 ${items.length} 项：${items.join('、')}`);
      }
    } catch (e) { setError(e instanceof Error ? e.message : '请求失败，请先核对清单。'); }
    finally { setBusy(false); }
  }
  const action = review ? '开始复盘' : prompt ? '继续安排' : '写入待办';
  return <form className="todo-planner" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <div className="todo-plan-row">
      <div className="todo-plan-mode">
        {['AI 安排', '复盘'].map((label, index) => <button key={label} type="button" disabled={busy}
          aria-pressed={review === !!index} onClick={() => { if (review !== !!index) { reset(); setReview(!!index); setText(''); } }}>{label}</button>)}
      </div>
      {review && <Select ariaLabel="复盘时段" value={String(days)} disabled={busy} onChange={value => setDays(Number(value))}
        options={[7, 30, 90].map(n => ({ value: String(n), label: `近 ${n} 天` }))} />}
      <input type="text" aria-label={prompt ? '补充说明' : '规划要求'} maxLength={prompt ? 2000 : 4000}
        placeholder={prompt ? '补充说明…' : review ? '想重点复盘什么？（可选）' : '这周想做什么？'}
        value={prompt ? answer : text} readOnly={busy} onChange={e => prompt ? setAnswer(e.target.value) : setText(e.target.value)} />
      <button className="primary" type="submit" aria-label={action} title={action} aria-busy={busy}
        disabled={busy || !entry.configured || (external && !consent) || (!review && !(prompt ? answer : text).trim())}>
        <Icon name={busy ? 'loader-circle' : 'send'} className={busy ? 'spinner' : ''} /> <span>{action}</span>
      </button>
    </div>
    {!entry.configured && <small>请先在设置中配置 AI 模型。</small>}
    {external && <label><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
      同意将任务、偏好及复盘时的执行记录发送至 {new URL(entry.base_url).host}（{entry.model}），可能产生费用。</label>}
    {(prompt || message || error) && <div className="todo-plan-result" role={error ? 'alert' : 'status'}>
      <span>{[prompt?.question, error || message].filter(Boolean).join('\n')}</span>
      <button type="button" title={prompt ? '取消补充' : '关闭'} disabled={busy} onClick={reset}><Icon name="x" /></button>
    </div>}
  </form>;
}
