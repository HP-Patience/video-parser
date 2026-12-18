import MathText from '../../components/MathText';
import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { TaskInfo } from '../../lib/jobs';
import Icon from '../../components/Icon';
import Markdown from '../../components/Markdown';
import { chapterTime } from '../analysis/chapters';
import type { ConversationState } from './useConversations';
import { QUESTION_LIMIT, useConversationDrafts } from './conversationDrafts';
import type { AgentTarget } from '../../lib/api';
import type { AgentModelsState } from './useAgentModels';
import AgentModelPicker from './AgentModelPicker';
import SlashCommandMenu from './SlashCommandMenu';
import { completeCommand, matchingCommands, slashToken } from './slashCommands';
import type { SlashCommand } from './slashCommands';
import ImageTray from './ImageTray';
import TypingMatrix from './TypingMatrix';
import { IMAGE_LIMIT, IMAGE_TYPES, clipboardImages, uploadClipboard } from './pastedImages';
import type { StoredImage } from './pastedImages';
import './ai-chat.css';

export type LearningChat = ConversationState & {
  configured: boolean; needsConsent: boolean; provider: string; host: string; models: AgentModelsState;
};
export type AIChatProps = {
  chat: LearningChat | null; busy: 'prepare' | 'analyze' | null; status: string; error: boolean; task?: TaskInfo;
  cancelDisabled: boolean; onAsk: (conversationId: string, question: string, position: number, agent?: AgentTarget, images?: StoredImage[]) => void; onCancel: () => void;
  onOpenSettings: (button: HTMLButtonElement) => void; onManage: () => void; onGenerateSubtitles: () => void;
};
type Props = AIChatProps & {
  videoRef?: RefObject<HTMLVideoElement | null>; duration: number; onSeek?: (time: number) => void;
  visible?: boolean;
};
const LIMIT = QUESTION_LIMIT;
const CLEAR: SlashCommand = { prefix: '/', name: 'clear', description: '新建对话' };

export default function AIChat({ chat, busy, status, error, cancelDisabled, onAsk, onCancel, onOpenSettings, onManage, onGenerateSubtitles, videoRef, duration, onSeek, visible = true }: Props) {
  const [failure, setFailure] = useState('');
  const [picker, setPicker] = useState(false), [sending, setSending] = useState(false);
  const [images, setImages] = useState<StoredImage[]>([]), [pasting, setPasting] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null), log = useRef<HTMLOListElement>(null);
  const attachmentInput = useRef<HTMLInputElement>(null);
  const pickerId = useId();
  const sendingNow = useRef(false), composingNow = useRef(false);
  const [composing, setComposing] = useState(false);
  const commandId = useId();
  const toolsId = useId();
  const [commandState, setCommandState] = useState({ caret: 0, end: 0, focused: false, dismissed: false, index: 0 });
  const { drafts, setDraft, draftStorageFailed } = useConversationDrafts(chat?.projectId || '', chat?.resource || '');
  const session = chat?.session || null;
  const draftId = session?.id || 'new';
  const contextKey = `${chat?.projectId}:${chat?.resource}:${session?.id}`;
  const currentContext = useRef(contextKey); currentContext.current = contextKey;
  const question = drafts[draftId] || '';
  const pending = chat?.pending;
  const waiting = !!pending && pending.conversationId === session?.id;
  const answered = session?.messages.length || 0;
  const creatingBlocked = busy !== null || sending || pasting || chat?.creating || composing || !!pending;
  const blocked = !chat?.available || !chat.configured || creatingBlocked;
  const canStop = waiting && busy === 'analyze';
  const token = chat?.configured && visible && commandState.focused && !commandState.dismissed && !composing
    ? slashToken(question, commandState.caret, commandState.end) : null;
  const commands = token && chat?.models.native && !chat.models.refreshing
    ? matchingCommands(chat.models.commands, token.query).filter(c => c.prefix !== '/' || c.name.toLowerCase() !== 'clear') : [];
  if (token && !blocked && (answered || token.query) && token.end === question.trimEnd().length && 'clear'.startsWith(token.query.toLowerCase())) commands.unshift(CLEAR);
  const commandToken = chat?.models.native || commands.length ? token : null;
  const commandIndex = Math.min(commandState.index, Math.max(0, commands.length - 1));
  useEffect(() => {
    setCommandState({ caret: 0, end: 0, focused: false, dismissed: false, index: 0 });
  }, [chat?.projectId, chat?.resource, draftId, chat?.models.key, visible]);
  function trackCommandCaret(field: HTMLTextAreaElement, reset = false) {
    const caret = field.selectionStart, end = field.selectionEnd, focused = document.activeElement === field;
    setCommandState(old => !reset && old.caret === caret && old.end === end && old.focused === focused ? old
      : { ...old, caret, end, focused, dismissed: reset ? false : old.dismissed, index: 0 });
  }
  function pickCommand(command: SlashCommand) {
    if (!commandToken || composingNow.current) return;
    if (command === CLEAR) { setDraft(draftId, '/clear'); void newConversation(true); return; }
    const next = completeCommand(question, commandToken, command), field = input.current;
    if (next.text.length > LIMIT) { setFailure('输入已达到长度上限，无法插入命令。'); return; }
    setDraft(draftId, next.text);
    setCommandState(old => ({ ...old, dismissed: true, caret: next.caret, end: next.caret }));
    requestAnimationFrame(() => { if (field === input.current) { field?.focus(); field?.setSelectionRange(next.caret, next.caret); } });
  }
  useEffect(() => { setFailure(''); }, [chat?.projectId, chat?.resource, session?.id, chat?.host, chat?.provider, chat?.models.key]);
  useEffect(() => { composingNow.current = false; setComposing(false); }, [chat?.projectId, chat?.resource, draftId]);
  // Images belong to the question being typed, not to the conversation draft.
  useEffect(() => { setImages([]); }, [chat?.projectId, chat?.resource, draftId]);
  useEffect(() => {
    if (!chat || !pending || busy || !error || composingNow.current) return;
    setDraft(pending.conversationId, drafts[pending.conversationId] || pending.question);
    setImages(pending.images ?? []);
    chat.setPending(null); setFailure(status || '提问失败，内容和图片已保留，可以重试。');
  }, [pending, busy, error, status, chat, drafts, setDraft, composing]);
  const lastResponse = useRef({ answered, waiting, session: session?.id, visible: false });
  useEffect(() => {
    const previous = lastResponse.current;
    const changed = !previous.visible || previous.answered !== answered || previous.waiting !== waiting || previous.session !== session?.id;
    lastResponse.current = { answered, waiting, session: session?.id, visible };
    const history = log.current, item = history?.lastElementChild;
    if (!visible || !changed || !history || !item || !item.getClientRects().length) return;
    // The rail's log scrolls itself; only the narrow layout falls back to scrolling the sidebar body.
    const viewport = getComputedStyle(history).overflowY === 'auto' && history.scrollHeight > history.clientHeight + 1
      ? history : history.closest<HTMLElement>('.study-sidebar-body') || history;
    viewport.scrollTop = viewport.scrollHeight;
  }, [answered, waiting, session?.id, visible]);
  async function submit() {
    const text = (input.current?.value ?? question).trim(), position = videoRef?.current?.currentTime || 0;
    if (!chat || !text || blocked || composingNow.current || sendingNow.current) return;
    if (text.toLowerCase() === '/clear') return newConversation(true);
    sendingNow.current = true; setSending(true); setFailure('');
    const attached = images;
    try {
      const selected = chat.models.selected;
      const differentEngine = !!session?.messages.length && (session.agent?.engine || 'api') !== selected.engine;
      const target = session && !differentEngine ? session : await chat.newConversation(selected);
      setDraft(draftId, '');
      chat.setPending({ conversationId: target.id, question: text, count: target.messages.length, images: attached });
      setImages([]);
      onAsk(target.id, text, position, selected, attached);
    } catch (reason) { setFailure(reason instanceof Error ? reason.message : '创建对话失败，请重试。'); }
    finally { sendingNow.current = false; setSending(false); }
  }
  // Pasting uploads straight away so only short file names reach the worker payload.
  async function addImages(files: File[]) {
    if (!chat || !files.length || pasting) return;
    const room = IMAGE_LIMIT - images.length;
    if (room <= 0) { setFailure(`每条提问最多 ${IMAGE_LIMIT} 张图片。`); return; }
    const scope = contextKey;
    setPasting(true); setFailure('');
    try {
      const stored = await uploadClipboard(chat.projectId, files, room);
      if (currentContext.current === scope) setImages(current => [...current, ...stored].slice(0, IMAGE_LIMIT));
    }
    catch (reason) { if (currentContext.current === scope) setFailure(reason instanceof Error ? reason.message : '图片上传失败，请重试。'); }
    finally { setPasting(false); }
  }
  async function newConversation(fromCommand = false) {
    if (!chat || creatingBlocked || sendingNow.current) return;
    sendingNow.current = true; setFailure('');
    try {
      await chat.newConversation(chat.models.selected);
      if (fromCommand) setDraft(draftId, '');
      requestAnimationFrame(() => input.current?.focus());
    }
    catch (reason) { setFailure(reason instanceof Error ? reason.message : '创建对话失败，请重试。'); }
    finally { sendingNow.current = false; }
  }
  function insertTime() {
    if (!chat) return;
    const field = input.current, stamp = `[${chapterTime(videoRef?.current?.currentTime || 0)}] `;
    const start = field?.selectionStart ?? question.length, end = field?.selectionEnd ?? question.length;
    setDraft(draftId, (question.slice(0, start) + stamp + question.slice(end)).slice(0, LIMIT));
    requestAnimationFrame(() => { const at = Math.min(start + stamp.length, LIMIT); field?.focus(); field?.setSelectionRange(at, at); });
  }
  return <section className="ai-chat" aria-label="AI 对话">
    {!chat?.ready ? <div className="ai-chat-empty">{chat?.failure ? <><p role="alert">{chat.failure}</p><button type="button" onClick={chat.retry}>重新载入对话</button></> : '正在读取对话…'}</div>
      : !chat.available ? <div className="ai-chat-empty">
        <p>{chat.missing.includes('subtitles') ? (chat.missing.includes('chapters') || chat.missing.includes('summary') ? '请先准备字幕（中文或英文均可），再生成章节时间轴或内容摘要。' : '当前视频缺少字幕，中文或英文字幕均可。') : '已找到字幕；还需生成章节时间轴或内容摘要后才能对话。'}</p>
        <button type="button" onClick={chat.missing.includes('subtitles') ? onGenerateSubtitles : onManage}>
          {chat.missing.includes('subtitles') ? '生成字幕' : '准备学习材料'}</button></div>
      : <>
        <button type="button" className="ai-chat-session-heading" popoverTarget={pickerId} disabled={chat.creating || sending}
          aria-label="选择或新建对话" aria-expanded={picker} aria-controls={pickerId} title={session?.title || '选择或新建对话'}>
          <Icon name="chevron-down" />{session?.title ? <MathText text={session.title} /> : '新对话'}
        </button>
        {visible && <div id={pickerId} popover="auto" className="conversation-picker" role="region" aria-label="当前视频的对话"
          onToggle={event => setPicker(event.newState === 'open')}>
          <div className="conversation-list">{chat.sessions.map(item => <button type="button" key={item.id} aria-pressed={item.id === session?.id}
            popoverTarget={pickerId} popoverTargetAction="hide" title={item.title} onClick={() => chat.selectConversation(item.id)}>
            <MathText text={item.title} />{item.origin_record && <small>历史对话</small>}
          </button>)}</div>
          <button type="button" className="conversation-new" popoverTarget={pickerId} popoverTargetAction="hide"
            disabled={creatingBlocked} onClick={() => { void newConversation(); }}><Icon name="plus" />新建对话</button>
        </div>}
        <ol className="ai-chat-log" ref={log}>{session?.messages.map(item => <li key={item.id}>
          <div className="ai-chat-question"><span className="sr-only">我的问题：</span><Markdown text={item.question} onSeek={onSeek} maxSeconds={duration} />
            <ImageTray projectId={chat.projectId} images={item.images ?? []} label="提问附带的图片" /></div>
          <div className="ai-chat-answer"><span className="sr-only">AI 回答：</span><Markdown text={item.answer} onSeek={onSeek} maxSeconds={duration} className="ai-chat-md" /></div>
          {session.context_after === item.id && <p className="ai-chat-reset" role="status">上下文已清空</p>}
        </li>)}
          {waiting && <li className="is-pending"><div className="ai-chat-question"><Markdown text={pending.question} onSeek={onSeek} maxSeconds={duration} />
            <ImageTray projectId={chat.projectId} images={pending.images ?? []} label="提问附带的图片" /></div>
            <p className="ai-chat-thinking" role="status"><TypingMatrix />思考中…</p></li>}
        </ol>
        {(failure || chat.failure) && <p className="error-text ai-chat-failure" role="alert">{failure || chat.failure}</p>}
        {!chat.configured && !chat.models.native && <p className="notice">尚未配置 AI 模型，填写后无需重启。<button type="button" className="link-button" onClick={event => onOpenSettings(event.currentTarget)}>打开设置</button></p>}
        <form className="ai-chat-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
          <label className="sr-only" htmlFor="ai-chat-question">向 AI 提问</label>
          <div className="ai-chat-composer">
          <div className="ai-chat-input">
          {commandToken && <SlashCommandMenu id={commandId} commands={commands} selected={commandIndex}
            refreshing={chat.models.refreshing} hasCommands={chat.models.commands.length > 0} onPick={pickCommand}
            onSelect={index => setCommandState(old => old.index === index ? old : { ...old, index })} />}
          <ImageTray projectId={chat.projectId} images={images} disabled={sending || pasting}
            onRemove={name => setImages(current => current.filter(image => image.name !== name))} />
          <textarea ref={input} id="ai-chat-question" rows={2} maxLength={LIMIT} value={question} disabled={!chat.configured || sending || chat.creating}
            onPaste={event => { const files = clipboardImages(event); if (!files.length) return; event.preventDefault(); void addImages(files); }}
            aria-autocomplete="list" aria-controls={commandToken ? commandId + '-list' : undefined}
            aria-activedescendant={commandToken && commands.length ? `${commandId}-option-${commandIndex}` : undefined}
            placeholder="有什么想问的？"
            onFocus={event => trackCommandCaret(event.currentTarget, true)}
            onBlur={() => setCommandState(old => ({ ...old, focused: false }))}
            onSelect={event => trackCommandCaret(event.currentTarget)}
            onClick={event => trackCommandCaret(event.currentTarget, true)}
            onChange={event => { setDraft(draftId, event.target.value, composingNow.current || (event.nativeEvent as InputEvent).isComposing); trackCommandCaret(event.currentTarget, true); }}
            onCompositionStart={() => { composingNow.current = true; setComposing(true); }}
            onCompositionEnd={event => { composingNow.current = false; setComposing(false); setDraft(draftId, event.currentTarget.value); trackCommandCaret(event.currentTarget, true); }}
            onKeyDown={event => {
              if (composingNow.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (commandToken && !event.ctrlKey && !event.metaKey && !event.altKey) {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setCommandState(old => ({ ...old, dismissed: true })); return; }
                if (!event.shiftKey && commands.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                  event.preventDefault(); const step = event.key === 'ArrowDown' ? 1 : -1;
                  setCommandState(old => ({ ...old, index: (commandIndex + step + commands.length) % commands.length })); return;
                }
                if (!event.shiftKey && (event.key === 'Enter' || (event.key === 'Tab' && commands.length))) {
                  event.preventDefault(); if (commands.length) pickCommand(commands[commandIndex]); return;
                }
              }
              if (event.key !== 'Enter') return;
              if (event.ctrlKey || event.metaKey) {
                event.preventDefault();
                const field = event.currentTarget, start = field.selectionStart, end = field.selectionEnd;
                const next = field.value.slice(0, start) + '\n' + field.value.slice(end);
                if (next.length > LIMIT) return;
                field.setRangeText('\n', start, end, 'end');
                setDraft(draftId, field.value); trackCommandCaret(field, true);
              } else if (!event.shiftKey && !event.altKey) {
                event.preventDefault(); void submit();
              }
            }} />
          </div>
          {question.length >= LIMIT * .9 && <small className="ai-chat-count">{question.length} / {LIMIT}</small>}
          <div className="ai-chat-actions">
            <input ref={attachmentInput} type="file" hidden multiple accept={IMAGE_TYPES.join(',')} onChange={event => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              const supported = files.filter(file => IMAGE_TYPES.includes(file.type));
              if (supported.length !== files.length) { setFailure('请选择 JPG、PNG、WebP 或 GIF 图片。'); return; }
              void addImages(supported);
            }} />
            <button type="button" className="ai-chat-more" popoverTarget={toolsId} aria-label="更多操作" title="更多操作"><Icon name="plus" /></button>
            <div id={toolsId} popover="auto" className="ai-chat-tools" onClick={event => event.currentTarget.hidePopover()}>
              <button type="button" disabled={blocked || images.length >= IMAGE_LIMIT} onClick={() => attachmentInput.current?.click()}><Icon name="image" />添加图片</button>
              {videoRef && <button type="button" disabled={!chat.configured || composing || chat.creating} onClick={insertTime}><Icon name="clock" />插入当前时间</button>}
            </div>
            <AgentModelPicker compact state={chat.models} disabled={busy !== null || sending || chat.creating || composing} onManage={onOpenSettings} />
            {canStop ? <button key="stop" type="button" className="primary ai-chat-primary" aria-label="停止回答" title="停止回答" disabled={cancelDisabled} onClick={onCancel}><Icon name="square" /></button>
              : <button key="send" type="submit" className="primary ai-chat-primary" aria-label={sending ? '正在发送…' : waiting ? '等待回答…' : '提问'} title="提问" disabled={blocked || !question.trim()} aria-busy={sending || waiting}>
                <Icon name={sending || waiting ? 'loader-circle' : 'arrow-up'} className={sending || waiting ? 'spinner' : ''} /></button>}
          </div>
          {pasting && <div className="ai-chat-upload-status" role="status">正在保存图片…</div>}
          </div>
          {!chat.configured && chat.models.native && <p className="error-text" role="status">未找到所选本地 agent，请检查安装后刷新。</p>}
          {draftStorageFailed && <p className="error-text ai-chat-failure" role="status">草稿暂时无法保存在本浏览器，刷新前请先复制。</p>}
        </form>
      </>}
  </section>;
}
