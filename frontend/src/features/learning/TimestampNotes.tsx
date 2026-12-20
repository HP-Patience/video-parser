import MathText from '../../components/MathText';
import Icon from '../../components/Icon';
import Markdown from '../../components/Markdown';
import Select from '../../components/Select';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Media } from '../../lib/api';
import type { AnalysisRecord, TranscriptOption } from '../../lib/api';
import { workspaceUrl } from '../../lib/api-base';
import { chapterTime } from '../analysis/chapters';
import { backupKey, clearBackup, errorText, noteId, readBackup, studyPath, studyRequest, writeBackup } from './studyApi';
import type { NoteDraft, PersonalNote } from './studyApi';
import ImageTray from './ImageTray';
import NoteCoach from './NoteCoach';
import type { AgentTarget } from '../../lib/api';
import { IMAGE_LIMIT, clipboardImages, uploadClipboard } from './pastedImages';
import './study.css';

function NoteMenu({ label, trigger, children }: { label: string; trigger: ReactNode; children: ReactNode }) {
  const id = useId();
  return <>
    <button type="button" popoverTarget={id} aria-label={label} title={label}>{trigger}</button>
    <div id={id} popover="auto" className="timestamp-note-menu" onClick={event => {
      if ((event.target as Element).closest('button, a')) event.currentTarget.hidePopover();
    }}>{children}</div>
  </>;
}

type Props = { projectId: string; media: Media; videoRef: RefObject<HTMLVideoElement | null>; onSeek: (time: number) => void;
  onReviewNotes: (transcriptResource?: string) => void; reviewVersion: number; reviewing: boolean; reviewStatus: string; reviewError: boolean;
  onAnalyzeNote: (noteId: string, transcriptResource?: string) => void;
  coachAgent?: AgentTarget; coachBusy: boolean; coachStatus: string; coachError: boolean;
  onCoachAsk: (conversationId: string, question: string, agent?: AgentTarget) => void };
export default function TimestampNotes({ projectId, media, videoRef, onSeek, onReviewNotes, reviewVersion, reviewing, reviewStatus, reviewError,
  onAnalyzeNote, coachAgent, coachBusy, coachStatus, coachError, onCoachAsk }: Props) {
  const [notes, setNotes] = useState<PersonalNote[]>([]), [draft, setDraft] = useState<NoteDraft | null>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('正在读取个人笔记…'), [error, setError] = useState('');
  const [pasting, setPasting] = useState(false), [imageError, setImageError] = useState('');
  const [review, setReview] = useState<AnalysisRecord | null>(null), [reviewLoading, setReviewLoading] = useState(false);
  const [reviewNotice, setReviewNotice] = useState('');
  const [transcripts, setTranscripts] = useState<TranscriptOption[]>([]), [transcriptResource, setTranscriptResource] = useState('');
  const [noteReports, setNoteReports] = useState<Record<string, AnalysisRecord>>({});
  const [deleteTarget, setDeleteTarget] = useState<PersonalNote | null>(null), [deleteError, setDeleteError] = useState('');
  const current = useRef<NoteDraft | null>(null), mounted = useRef(false), editor = useRef<HTMLTextAreaElement>(null);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef<Promise<boolean> | null>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = backupKey(projectId, media.resource, 'notes'), path = studyPath(projectId, 'notes');
  const removeTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  function stage(value: NoteDraft | null) {
    current.current = value; if (mounted.current) setDraft(value);
    if (value) {
      if (!writeBackup(key, value) && mounted.current) setError('浏览器草稿备份不可用，请等待服务器保存成功后再离开。');
    } else clearBackup(key);
  }
  async function flush(): Promise<boolean> {
    removeTimer();
    if (inFlight.current) { const ok = await inFlight.current; if (!ok) return false; return current.current?.dirty ? flush() : true; }
    const value = current.current;
    if (!value || !value.dirty) return true;
    if (!value.text.trim() && !value.images?.length) { if (mounted.current) setStatus('输入内容后自动保存；空白不会覆盖已有笔记'); return false; }
    if (mounted.current) { setSaving(true); setStatus('正在保存笔记…'); setError(''); }
    const task = (async () => {
      try {
        const saved = await studyRequest<PersonalNote>(path + '/' + value.id, { resource: media.resource,
          time: value.time, text: value.text, expected_revision: value.revision, images: value.images ?? [] });
        const latest = current.current;
        if (latest?.id === value.id) {
          const dirty = latest.text.trim() !== saved.text || latest.time !== saved.time
            || JSON.stringify(latest.images ?? []) !== JSON.stringify(saved.images ?? []);
          const updated = { ...latest, revision: saved.revision, dirty };
          current.current = updated;
          if (mounted.current) setDraft(updated);
          // Only clear the backup if it still represents this acknowledged text, not newer typing.
          const backup = readBackup<NoteDraft>(key);
          if (!dirty && backup?.id === value.id && backup.text.trim() === saved.text) clearBackup(key);
          else writeBackup(key, updated);
        }
        if (mounted.current) {
          setNotes(previous => [...previous.filter(note => note.id !== saved.id), saved].sort((a,b) => a.time-b.time));
          setStatus(current.current?.dirty ? '有新修改，等待保存…' : '笔记已保存');
        }
        return true;
      } catch (reason) { if (mounted.current) { setStatus('笔记未保存'); setError(errorText(reason)); } return false; }
      finally { if (mounted.current) setSaving(false); }
    })();
    inFlight.current = task;
    const ok = await task; inFlight.current = null;
    if (ok && current.current?.dirty) return flush();
    return ok;
  }
  const flushRef = useRef(flush); flushRef.current = flush;
  const reloadNotes = useRef<() => void>(() => undefined);
  useEffect(() => {
    mounted.current = true; const controller = new AbortController();
    const load = () => {
      setLoading(true); setError('');
      void studyRequest<{ notes: PersonalNote[] }>(path + '?resource=' + encodeURIComponent(media.resource), undefined, controller.signal)
      .then(result => {
        if (!mounted.current || controller.signal.aborted) return;
        setNotes(result.notes); setLoading(false); setStatus('');
        const local = readBackup<NoteDraft>(key);
        if (local && /^[a-f0-9]{32}$/.test(local.id) && typeof local.text === 'string' && local.text.length <= 5000
            && Array.isArray(local.images ?? []) && (local.images ?? []).length <= IMAGE_LIMIT
            && Number.isFinite(local.time) && local.time >= 0 && Number.isInteger(local.revision) && local.revision >= 0) {
          const server = result.notes.find(note => note.id === local.id);
          if (server && server.text === local.text.trim() && server.time === local.time
              && JSON.stringify(server.images ?? []) === JSON.stringify(local.images ?? [])) {
            clearBackup(key); current.current = { ...server, dirty: false, editing: local.editing }; setDraft(current.current);
          } else if (local.dirty || !server) {
            stage({ ...local, dirty: true }); setStatus('已恢复未保存草稿，请确认后保存');
            if (server && server.revision !== local.revision) setError('服务器笔记已有更新。草稿未覆盖它，可另存为新笔记。');
          }
        }
      }).catch(reason => { if (mounted.current && !controller.signal.aborted) { setLoading(false); setStatus('笔记读取失败'); setError(errorText(reason)); } });
    };
    reloadNotes.current = load; load();
    const leave = () => { void flushRef.current(); };
    const visibility = () => { if (document.visibilityState === 'hidden') leave(); };
    window.addEventListener('pagehide', leave); document.addEventListener('visibilitychange', visibility);
    return () => { removeTimer(); leave(); mounted.current = false; controller.abort(); window.removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', visibility); };
  }, [path, key, media.resource]);
  useEffect(() => {
    const controller = new AbortController();
    setReview(null); setReviewNotice(''); setReviewLoading(true);
    Promise.all([
      studyRequest<{ records: AnalysisRecord[] }>(`/projects/${projectId}/analyses`, undefined, controller.signal),
      studyRequest<{ transcripts: TranscriptOption[] }>(`/projects/${projectId}/analysis/context?resource=${encodeURIComponent(media.resource)}`, undefined, controller.signal),
    ]).then(([result, context]) => {
        if (controller.signal.aborted) return;
        setReview(result.records.find(item => item.template === 'note_review' && item.video_resource === media.resource) || null);
        const reports: Record<string, AnalysisRecord> = {};
        result.records.filter(item => item.template === 'note_analysis' && item.video_resource === media.resource && item.note_id)
          .forEach(item => { if (!reports[item.note_id as string]) reports[item.note_id as string] = item; });
        setNoteReports(reports);
        setTranscripts(context.transcripts);
        setTranscriptResource(current => context.transcripts.some(item => item.resource === current) ? current : context.transcripts[0]?.resource || '');
      })
      .catch(reason => { if (!controller.signal.aborted) setReviewNotice(errorText(reason)); })
      .finally(() => { if (!controller.signal.aborted) setReviewLoading(false); });
    return () => controller.abort();
  }, [projectId, media.resource, reviewVersion]);
  useEffect(() => {
    if (reviewing) setReviewNotice(reviewStatus || '正在生成笔记复盘报告…');
    else if (reviewError) setReviewNotice(reviewStatus || '笔记复盘失败，请重试。');
    else if (review && reviewVersion > 0) setReviewNotice('笔记复盘已更新');
  }, [reviewing, reviewError, reviewStatus, reviewVersion, review]);
  async function copyReview() {
    if (!review) return;
    try { await navigator.clipboard.writeText(review.text); setReviewNotice('报告已复制'); }
    catch { setReviewNotice('浏览器不允许复制，请使用导出 Markdown'); }
  }
  function analyzeNote(note: PersonalNote) {
    const selected = transcriptResource || transcripts[0]?.resource;
    if (!selected) { setReviewNotice('当前视频没有可用字幕。'); return; }
    onAnalyzeNote(note.id, selected);
  }
  // The box is always on screen, so the first keystroke opens a draft stamped with the current time.
  function begin(text: string) {
    const video = videoRef.current;
    const at = Math.max(0, Math.min(video?.currentTime || 0, Math.max(0, (video?.duration || media.duration) - .01)));
    stage({ id: noteId(), time: at, text, revision: 0, dirty: true, images: [] });
    setError(''); setStatus(text.trim() ? '等待自动保存…' : '输入内容后自动保存');
    removeTimer(); if (text.trim()) timer.current = setTimeout(() => { void flushRef.current(); }, 700);
  }
  function changed(text: string) {
    const value = current.current;
    if (!value) { begin(text); return; }
    stage({ ...value, text, dirty: true }); setStatus(text.trim() || value.images?.length ? '等待自动保存…' : '输入内容后自动保存');
    removeTimer(); if (text.trim() || value.images?.length) timer.current = setTimeout(() => { void flushRef.current(); }, 700);
  }
  // Pasting uploads straight away, so the draft only ever holds short file names.
  async function pasteImages(files: File[]) {
    if (!files.length || pasting) return;
    if (!current.current) begin('');
    const base = current.current;
    if (!base) return;
    const room = IMAGE_LIMIT - (base.images?.length ?? 0);
    if (room <= 0) { setImageError(`每条笔记最多 ${IMAGE_LIMIT} 张图片。`); return; }
    setPasting(true); setImageError('');
    try {
      const stored = await uploadClipboard(projectId, files, room);
      if (!mounted.current) return;
      const value = current.current;
      if (value?.id !== base.id) return;
      stage({ ...value, images: [...(value.images ?? []), ...stored].slice(0, IMAGE_LIMIT), dirty: true });
      setStatus('等待自动保存…');
      removeTimer(); timer.current = setTimeout(() => { void flushRef.current(); }, 700);
    } catch (reason) {
      if (mounted.current) setImageError(errorText(reason));
    } finally { if (mounted.current) setPasting(false); }
  }
  function dropImage(name: string) {
    const value = current.current;
    if (!value) return;
    stage({ ...value, images: (value.images ?? []).filter(image => image.name !== name), dirty: true });
    setStatus('等待自动保存…');
    removeTimer(); timer.current = setTimeout(() => { void flushRef.current(); }, 700);
  }
  async function start(note?: PersonalNote) {
    const video = videoRef.current;
    const at = Math.max(0, Math.min(video?.currentTime || 0, Math.max(0, (video?.duration || media.duration) - .01)));
    const previous = current.current;
    const blank = previous?.revision === 0 && !previous.text.trim() && !previous.images?.length;
    if ((!blank && !(await flush())) || !mounted.current) return;
    const target = note && current.current?.id === note.id ? current.current : note;
    stage(target ? { ...target, dirty: false, editing: true } : { id: noteId(), time: at, text: '', revision: 0, dirty: true, images: [] });
    setImageError(''); setError(''); setStatus(note ? '' : '已记录当前时间，输入内容后自动保存');
    requestAnimationFrame(() => editor.current?.focus());
  }
  // Closing only hides the draft once it is safely on the server; a failed save keeps it in the box.
  async function closeEditor() {
    removeTimer();
    const value = current.current;
    if (!value) return;
    if (!value.text.trim() && !value.images?.length) { stage(null); setError(''); setStatus('已关闭编辑'); return; }
    if (value.dirty) {
      const ok = await flush();
      if (!ok || !mounted.current || current.current?.dirty) return;
    }
    stage(null); setError(''); setStatus('已关闭编辑');
  }
  async function remove(note: PersonalNote) {
    const latest = current.current?.id === note.id ? current.current : note;
    if (current.current?.id === note.id) removeTimer();
    setSaving(true); setDeleteError('');
    try {
      await studyRequest(path + '/' + note.id + '/delete', { resource: media.resource, expected_revision: latest.revision });
      if (!mounted.current) return;
      setNotes(previous => previous.filter(item => item.id !== note.id));
      if (current.current?.id === note.id) stage(null);
      setDeleteTarget(null);
      setStatus('笔记已删除');
    } catch (reason) { if (mounted.current) setDeleteError(errorText(reason)); }
    finally { if (mounted.current) setSaving(false); }
  }
  function copyAsNew() {
    if (!current.current || saving) return;
    stage({ ...current.current, id: noteId(), revision: 0, dirty: true, editing: false });
    setError(''); void flush();
  }
  useEffect(() => {
    const dialog = confirmDialog.current;
    if (!dialog) return;
    if (deleteTarget && !dialog.open) dialog.showModal();
    else if (!deleteTarget && dialog.open) dialog.close();
  }, [deleteTarget]);
  return <section className="timestamp-notes" aria-label="我的时间戳笔记">
    {!!notes.length && <div className="timestamp-notes-tools">
      <span>{`${notes.length} 条笔记`}</span>
      <div className="timestamp-notes-ai-actions">
        {review && <button type="button" onClick={() => setReview(review)}><Icon name="scan-eye" />查看复盘</button>}
        {transcripts.length > 1 && <Select ariaLabel="笔记复盘使用的字幕" value={transcriptResource} disabled={reviewing || reviewLoading}
          onChange={setTranscriptResource} options={transcripts.map(item => ({ value: item.resource, label: item.label }))} />}
        <button type="button" className="primary" disabled={reviewing || reviewLoading || !transcriptResource} aria-busy={reviewing}
          onClick={() => onReviewNotes(transcriptResource)}><Icon name="scan-eye" />{review ? '重新分析' : 'AI 分析笔记'}</button>
      </div>
      <NoteMenu label="导出个人笔记" trigger={<><Icon name="download" />导出<Icon name="chevron-down" /></>}>
        {([['md', 'Markdown'], ['csv', 'CSV'], ['anki', 'Anki']] as const).map(([format, label]) =>
          <a key={format} download href={workspaceUrl(`/projects/${projectId}/study/notes/export?resource=${encodeURIComponent(media.resource)}&format=${format}`)}>{label}</a>)}
      </NoteMenu>
    </div>}
    {(reviewing || reviewLoading || reviewNotice) && <p className={reviewError ? 'error-text study-save-status' : 'study-save-status'} role="status">
      {reviewing ? reviewStatus || '正在生成笔记复盘报告…' : reviewLoading ? '正在读取笔记复盘…' : reviewNotice}</p>}
    {review && !reviewing && <section className="timestamp-note-review" aria-label="AI 笔记复盘">
      <div className="timestamp-note-review-heading"><strong>AI 笔记复盘</strong><span>{review.transcript_label || '完整字幕'}</span></div>
      <Markdown text={review.text} onSeek={onSeek} maxSeconds={media.duration} className="analysis-markdown" />
      <div className="timestamp-note-review-actions">
        <button type="button" onClick={() => { void copyReview(); }}><Icon name="copy" />复制</button>
        <a className="button" href={workspaceUrl(`/projects/${projectId}/analyses/${review.id}/export?format=md`)} download><Icon name="file-down" />导出 Markdown</a>
      </div>
    </section>}
    {(loading || error) && <p className="study-save-status" role="status">{status}</p>}
    {error && <div className="study-error" role="alert"><p>{error}</p>
      {draft && <><button type="button" disabled={saving} onClick={() => { void flush(); }}>重试保存笔记</button>
        <button type="button" disabled={saving || !draft.text.trim()} onClick={copyAsNew}>另存为新笔记</button></>}
      {!draft && <button type="button" onClick={() => reloadNotes.current()}>重新载入笔记</button>}</div>}
    <ol className="timestamp-notes-list">{notes.map(note => <li key={note.id}>
      <div className="timestamp-note-meta"><button type="button" className="timestamp-note-seek" onClick={() => onSeek(note.time)} aria-label={`跳到笔记 ${chapterTime(note.time)}`}><Icon name="play" /><time>{chapterTime(note.time)}</time></button>
        <NoteMenu label={`更多操作 · ${chapterTime(note.time)}`} trigger={<Icon name="ellipsis" />}>
          <button type="button" disabled={saving || pasting} onClick={() => { void start(note); }} aria-label={`编辑 ${chapterTime(note.time)} 的笔记`}><Icon name="pencil" />编辑</button>
          <button type="button" disabled={saving} onClick={() => { setDeleteError(''); setDeleteTarget(note); }} aria-label={`删除 ${chapterTime(note.time)} 的笔记`}><Icon name="trash-2" />删除</button>
        </NoteMenu></div>
      {!!note.text && <p><MathText text={note.text} /></p>}
      <div className="timestamp-note-ai-actions">
        <button type="button" disabled={reviewing || coachBusy} onClick={() => analyzeNote(note)}><Icon name="scan-eye" />{noteReports[note.id] ? '重新分析此条' : '分析此条'}</button>
      </div>
      {noteReports[note.id] && <section className="timestamp-note-inline-analysis" aria-label={`${chapterTime(note.time)} 的 AI 分析`}>
        <Markdown text={noteReports[note.id].text} onSeek={onSeek} maxSeconds={media.duration} />
      </section>}
      <ImageTray projectId={projectId} images={note.images ?? []} label={`${chapterTime(note.time)} 的笔记图片`} /></li>)}</ol>
    <NoteCoach projectId={projectId} resource={media.resource} agent={coachAgent} version={reviewVersion}
      busy={coachBusy} status={coachStatus} error={coachError} onAsk={onCoachAsk} onSeek={onSeek} duration={media.duration} />
    <div className="timestamp-note-composer">
      {draft && <div className="timestamp-note-draft">
        {draft.editing && <span>编辑笔记</span>}
        <time>{chapterTime(draft.time)}</time>
        {!loading && !error && <span role="status">{status}</span>}
        {!draft.editing && <button type="button" disabled={saving || pasting} onClick={() => { void closeEditor(); }} aria-label="关闭编辑" title="关闭编辑"><Icon name="x" /></button>}
      </div>}
      <ImageTray projectId={projectId} images={draft?.images ?? []} disabled={saving || pasting} onRemove={dropImage} />
      <textarea key={draft?.editing ? draft.id : 'new'} ref={editor} id="personal-note-text" maxLength={5000} value={draft?.text ?? ''} onChange={event => changed(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          event.preventDefault();
          if (event.ctrlKey) {
            const field = event.currentTarget;
            const { selectionStart, selectionEnd } = field;
            if (selectionStart === selectionEnd && field.value.length >= field.maxLength) return;
            field.setRangeText('\n', selectionStart, selectionEnd, 'end');
            changed(field.value);
          } else if (!event.repeat && !pasting) {
            void closeEditor();
          }
        }}
        onPaste={event => { const files = clipboardImages(event); if (!files.length) return; event.preventDefault(); void pasteImages(files); }}
        aria-label={draft?.revision ? '编辑笔记' : '新笔记'} placeholder="写下你的想法…" rows={3} />
      {pasting && <p className="study-save-status" role="status">正在保存图片…</p>}
      {imageError && <p className="error-text" role="alert">{imageError}</p>}
      <div className="timestamp-note-editor-actions"><small>{(draft?.text.length ?? 0)} / 5000</small>
        {draft && (!!draft.text.trim() || !!draft.images?.length) && <button type="button" disabled={saving || !draft.dirty} onClick={() => { void flush(); }} aria-label="立即保存笔记" title="立即保存笔记"><Icon name="save" /></button>}
        {draft
          ? <button type="button" disabled={saving || pasting} onClick={() => { void closeEditor(); }}>确认</button>
          : <button type="button" disabled={loading || saving || pasting} onClick={() => { void start(); }}><Icon name="plus" />记下当前时刻</button>}</div>
    </div>
    <dialog ref={confirmDialog} className="timestamp-note-confirm-dialog" aria-labelledby="timestamp-note-delete-title" aria-describedby="timestamp-note-delete-description"
      onCancel={event => { event.preventDefault(); if (!saving) setDeleteTarget(null); }} onClose={() => setDeleteTarget(null)}>
      <h2 id="timestamp-note-delete-title">确认删除</h2>
      <p id="timestamp-note-delete-description">确定删除这条个人笔记？此操作不能撤销。</p>
      {deleteError && <p className="timestamp-note-confirm-error" role="alert">{deleteError}</p>}
      <div className="timestamp-note-confirm-actions">
        <button type="button" disabled={saving} onClick={() => setDeleteTarget(null)}>取消</button>
        <button type="button" className="danger-button" disabled={saving} onClick={() => { if (deleteTarget) void remove(deleteTarget); }}>确认删除</button>
      </div>
    </dialog>
  </section>;
}
