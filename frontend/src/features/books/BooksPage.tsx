import { useEffect, useRef, useState } from 'react';
import Icon from '../../components/Icon';
import Select from '../../components/Select';
import { request } from '../../lib/api';
import { getApiBaseUrl, workspaceUrl } from '../../lib/api-base';
import { t } from '../../lib/i18n';
import { bookCover, bookMetadata, openEpub, openPdf } from './readers';
import type { Chapter, Position, Reader } from './readers';
import './books.css';

type Preferences = { epub_font_size?: number; pdf_zoom?: number };
type Bookmark = { id: string; position: Position };
type Book = {
  id: string; name: string; format: 'epub' | 'pdf'; position: Position | null; percent?: number | null;
  created_at: string | null; last_read_at: string | null;
};
type ReadingProgress = { position: Position | null; percent: number | null };
type Note = { id: string; position: Position; text: string };
type BookData = Book & { notes: Note[]; bookmarks: Bookmark[]; preferences: Preferences };
const message = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请重试。';

function chapterOptions(chapters: Chapter[], depth = 0): { label: string; href: string }[] {
  return chapters.flatMap(chapter => [{ href: chapter.href, label: '　'.repeat(depth) + chapter.label },
    ...chapterOptions(chapter.subitems || [], depth + 1)]);
}

type BookSort = 'recent' | 'added' | 'title';

function sortedBooks(rows: Book[], sort: BookSort) {
  return [...rows].sort((left, right) => {
    if (sort === 'title') {
      return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    }
    if (sort === 'added') {
      return (right.created_at || '').localeCompare(left.created_at || '')
        || left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    }
    return (right.last_read_at || '').localeCompare(left.last_read_at || '')
      || (right.created_at || '').localeCompare(left.created_at || '')
      || left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
  });
}

function BookDetails({ book, title, cover, onClose, onRemove }: { book: Book; title: string; cover: string; onClose: () => void; onRemove: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [metadata, setMetadata] = useState<Awaited<ReturnType<typeof bookMetadata>>>();
  const [record, setRecord] = useState<BookData>();
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const path = `/books/${book.id}`;
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    const controller = new AbortController();
    const { signal } = controller;
    void request<BookData>(path, signal).then(data => { if (!signal.aborted) setRecord(data); }).catch(() => {});
    void bookMetadata(workspaceUrl(path + '/file'), book.format, signal)
      .then(data => { if (!signal.aborted) setMetadata(data); }).catch(() => {})
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, book.format]);

  async function remove() {
    if (deleting || !window.confirm(t(`确定删除《${metadata?.title || title}》？书库中的副本、阅读进度和笔记将被删除，导入前的原文件不受影响。此操作不能撤销。`))) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await request<{ ok: boolean }>(path + '/delete', new AbortController().signal, {});
      dialog.current?.close();
      onRemove();
    } catch (error) {
      setDeleteError(message(error));
      setDeleting(false);
    }
  }

  const position = record ? record.position : book.position;
  const fields: [string, string | number | null | undefined][] = [
    ['出版商', metadata?.publisher], ['出版日期', metadata?.published],
    ['更新日期', null], ['添加日期', null], ['语言', metadata?.language],
    ['文件格式', book.format.toUpperCase()], ['文件大小', metadata?.bytes ? `${(metadata.bytes / 1024 ** 2).toFixed(2)} MB` : null],
    ['标识符', metadata?.identifier], ['主题', metadata?.subject], ['标签', null],
  ];
  if (book.format === 'pdf') fields.splice(7, 0, ['页数', metadata?.pages]);
  const pendingFields = ['更新日期', '添加日期', '标签'];
  return <dialog ref={dialog} className="books-details" aria-label="书籍详情" onClose={onClose} onCancel={event => { if (deleting) event.preventDefault(); }}>
    <header className="books-details-header">
      <h2>书籍详情</h2>
      <button type="button" className="books-icon-button" aria-label="关闭" title="关闭" autoFocus disabled={deleting} onClick={() => dialog.current?.close()}><Icon name="x" /></button>
    </header>
    <div className="books-details-body">
      <div className="books-details-book">
        <span className="books-cover">{cover ? <img src={cover} alt="" /> : <Icon name="book-open" />}</span>
        <div className="books-details-identity">
          <h3 translate="no">{metadata?.title || title}</h3>
          {metadata?.author && <p translate="no">{metadata.author}</p>}
          <div className="books-details-actions">
            <button type="button" className="books-icon-button" aria-label="编辑书籍" title="编辑书籍" disabled><Icon name="pencil" /></button>
            <button type="button" className="books-icon-button" aria-label="云同步" title="云同步" disabled><Icon name="cloud-upload" /></button>
            <button type="button" className="books-icon-button" aria-label="删除书籍" title="删除书籍" disabled={deleting} onClick={() => void remove()}><Icon name="trash-2" /></button>
            <button type="button" className="books-icon-button" aria-label="更多操作" title="更多操作" disabled><Icon name="menu" /></button>
          </div>
        </div>
      </div>
      {deleting && <p role="status">正在删除…</p>}
      {deleteError && <p role="alert" className="error-text">{deleteError}</p>}
      {loading && <p role="status" className="muted">正在读取书籍详情…</p>}
      <details open><summary>元数据</summary><dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{pendingFields.includes(label) ? '待接入' : value != null && value !== '' ? <span translate="no">{value}</span> : '未知'}</dd></div>)}</dl></details>
      <details open><summary>系列</summary><dl>
        <div><dt>系列</dt><dd>待接入</dd></div>
        <div><dt>系列编号</dt><dd>待接入</dd></div>
      </dl></details>
      <details open><summary>阅读记录</summary><dl>
        <div><dt>阅读位置</dt><dd>{position == null ? '未开始' : typeof position === 'number' ? `第 ${position} 页` : '已保存'}</dd></div>
        <div><dt>笔记数量</dt><dd>{record ? record.notes.length : '未知'}</dd></div>
      </dl></details>
      <details open><summary>阅读统计</summary><dl>
        <div><dt>阅读时长</dt><dd>待接入</dd></div>
        <div><dt>已读页数</dt><dd>待接入</dd></div>
        <div><dt>最近阅读</dt><dd>待接入</dd></div>
      </dl><div className="books-details-actions">
        <button type="button" disabled>合并统计</button>
        <button type="button" disabled>删除统计</button>
      </div></details>
      <details open><summary>简介</summary><p translate={metadata?.description ? 'no' : undefined}>{metadata?.description || '暂无简介'}</p></details>
    </div>
  </dialog>;
}

function BookCard({ book, onOpen, onRemove }: { book: Book; onOpen: () => void; onRemove: () => void }) {
  const card = useRef<HTMLButtonElement>(null);
  const [cover, setCover] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const title = book.name.replace(/\.(epub|pdf)$/i, '');
  const { id, format } = book;
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = '';
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || controller.signal.aborted) return;
      observer.disconnect();
      void bookCover(workspaceUrl(`/books/${id}/file`), format, controller.signal).then(image => {
        if (!image || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(image);
        setCover(objectUrl);
      }).catch(() => {});
    });
    observer.observe(card.current!);
    return () => {
      observer.disconnect();
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, format]);
  return <div className="books-card-item"><button type="button" ref={card} className="books-card" aria-label={`${title} (${format.toUpperCase()})`} translate="no" onClick={onOpen}>
    <span className="books-cover">
      {cover ? <img src={cover} alt="" onError={() => setCover('')} /> : <span className="books-cover-title"><Icon name="book-open" />{title}</span>}
    </span>
    <span className="books-card-title" title={title}>{title}</span>
    <span className="books-card-format">{format.toUpperCase()} <span aria-hidden="true">·</span> <span className="books-card-progress">{book.percent != null ? `${book.percent}%` : book.position == null ? '0%' : '—'}</span></span>
  </button>
    <button type="button" className="books-icon-button books-card-details" aria-label="书籍详情" aria-haspopup="dialog" title="书籍详情" onClick={() => setShowDetails(true)}><Icon name="info" /></button>
    {showDetails && <BookDetails book={book} title={title} cover={cover} onClose={() => setShowDetails(false)} onRemove={onRemove} />}
  </div>;
}

function BookReading({ id, onBack, onProgress, onUpdate }: {
  id: string;
  onBack: () => void;
  onProgress: (progress: ReadingProgress) => void;
  onUpdate: (book: BookData) => void;
}) {
  const path = '/books/' + id;
  const host = useRef<HTMLDivElement>(null);
  const reader = useRef<Reader | null>(null);
  const queue = useRef(Promise.resolve());
  const latest = useRef<ReadingProgress>({ position: null, percent: null });
  const [book, setBook] = useState<BookData>();
  const [position, setPosition] = useState<Position | null>(null);
  const [readerLabel, setReaderLabel] = useState('');
  const [size, setSize] = useState(0);
  const [zoom, setZoom] = useState('100');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [pageInput, setPageInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [entryBusy, setEntryBusy] = useState(false);
  const [panel, setPanel] = useState<'notes' | 'bookmarks'>('notes');
  const [editingNote, setEditingNote] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [error, setError] = useState('');
  const [entryError, setEntryError] = useState('');
  const [progressError, setProgressError] = useState('');
  const [attempt, setAttempt] = useState(0);

  function savePosition(value: ReadingProgress) {
    queue.current = queue.current.then(async () => {
      if (latest.current !== value) return;
      try {
        const response = await fetch(workspaceUrl(path + '/progress'), { method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
        if (!response.ok) throw new Error();
        onProgress(value);
        setProgressError('');
      } catch { setProgressError('阅读进度未保存。'); }
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const mount = host.current!;
    let opened: Reader | undefined;
    setError('');
    setPosition(null);
    void request<BookData>(path + '/open', signal, {}).then(async data => {
      if (signal.aborted) return;
      setBook(data);
      onUpdate(data);
      const fontSize = data.format === 'epub' ? data.preferences.epub_font_size ?? 16 : 16;
      const pdfZoom = data.format === 'pdf' ? data.preferences.pdf_zoom ?? 100 : 100;
      setSize(fontSize);
      setZoom(String(pdfZoom));
      setPosition(data.position);
      latest.current = { position: data.position, percent: data.percent ?? null };
      const url = new URL(workspaceUrl(path + '/file'), location.href).href;
      opened = await (data.format === 'epub' ? openEpub : openPdf)(mount, url, data.position, (value, percent) => {
        if (signal.aborted) return;
        setPosition(value);
        if (opened) setReaderLabel(opened.label());
        const savedPosition = !opened && data.position !== null ? data.position : value;
        if (!opened && data.position !== null && data.percent != null) return;
        if (latest.current.position !== savedPosition || (latest.current.percent === null && percent !== null)) {
          latest.current = { position: savedPosition, percent };
          savePosition(latest.current);
        }
      }, signal);
      await opened.resize(data.format === 'epub' ? fontSize : pdfZoom);
      if (signal.aborted) { opened.close(); return; }
      reader.current = opened;
      setReaderLabel(opened.label());
    }).catch(() => { if (!signal.aborted) setError('无法打开这本书。请检查文件是否损坏或加密。'); });
    return () => {
      opened?.close();
      controller.abort();
      reader.current = null;
    };
  }, [path, attempt]);

  async function move(action: (active: Reader) => Promise<void>) {
    const active = reader.current;
    if (!active || busy) return;
    setBusy(true);
    setError('');
    try { await action(active); }
    catch { if (reader.current === active) setError('无法显示这个位置，请重试。'); }
    finally { setBusy(false); }
  }

  async function addNote() {
    if (position === null || !text.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const note = await request<Note>(path + '/notes', new AbortController().signal, { position, text });
      setBook(value => value && { ...value, notes: [...(value.notes || []), note] });
      setText('');
    } catch (error) { setError(message(error)); }
    finally { setSaving(false); }
  }

  async function changeFont(value: number) {
    const active = reader.current;
    if (!active || busy) return;
    setBusy(true);
    setError('');
    try {
      await active.resize(value);
      setSize(value);
      const saved = await request<{ preferences: Preferences }>(path + '/preferences',
        new AbortController().signal, { epub_font_size: value });
      setBook(current => current && { ...current, preferences: saved.preferences });
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function applyZoom() {
    const active = reader.current;
    const value = Number(zoom);
    if (!active || busy || !Number.isInteger(value) || value < 25 || value > 400) return;
    setBusy(true);
    setError('');
    try {
      await active.resize(value);
      const saved = await request<{ preferences: Preferences }>(path + '/preferences',
        new AbortController().signal, { pdf_zoom: value });
      setBook(current => current && { ...current, preferences: saved.preferences });
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function addBookmark() {
    if (position === null || entryBusy) return;
    setEntryBusy(true);
    setEntryError('');
    try {
      const bookmark = await request<Bookmark>(path + '/bookmarks', new AbortController().signal, { position });
      setBook(value => value && { ...value, bookmarks: [...(value.bookmarks || []), bookmark] });
    } catch (error) {
      setEntryError(message(error));
    } finally {
      setEntryBusy(false);
    }
  }

  async function deleteBookmark(bookmark: Bookmark) {
    if (entryBusy) return;
    setEntryBusy(true);
    setEntryError('');
    try {
      await request<{ ok: boolean }>(`${path}/bookmarks/${bookmark.id}/delete`,
        new AbortController().signal, {});
      setBook(value => value && {
        ...value,
        bookmarks: (value.bookmarks || []).filter(item => item.id !== bookmark.id),
      });
    } catch (error) {
      setEntryError(message(error));
    } finally {
      setEntryBusy(false);
    }
  }

  async function saveNote(note: Note) {
    if (entryBusy || !editingText.trim()) return;
    setEntryBusy(true);
    setEntryError('');
    try {
      const updated = await request<Note>(`${path}/notes/${note.id}/edit`,
        new AbortController().signal, { text: editingText });
      setBook(value => value && {
        ...value,
        notes: (value.notes || []).map(item => item.id === updated.id ? updated : item),
      });
      setEditingNote(null);
      setEditingText('');
    } catch (error) {
      setEntryError(message(error));
    } finally {
      setEntryBusy(false);
    }
  }

  async function deleteNote(note: Note) {
    if (entryBusy) return;
    setEntryBusy(true);
    setEntryError('');
    try {
      await request<{ ok: boolean }>(`${path}/notes/${note.id}/delete`,
        new AbortController().signal, {});
      setBook(value => value && {
        ...value,
        notes: (value.notes || []).filter(item => item.id !== note.id),
      });
      if (editingNote === note.id) {
        setEditingNote(null);
        setEditingText('');
      }
    } catch (error) {
      setEntryError(message(error));
    } finally {
      setEntryBusy(false);
    }
  }

  const active = reader.current;
  const pdf = book?.format === 'pdf';
  const options = chapterOptions(active?.chapters || []);
  return <>
    <div className="books-shelf">
      <button type="button" onClick={onBack}>返回书架</button>
      <div className="books-tools" aria-label="阅读工具">
        <button type="button" title="上一页" aria-label="上一页" disabled={!active || busy || position === 1} onClick={() => void move(r => r.previous())}>‹</button>
        <span className="books-position" aria-live="polite" translate="no">{readerLabel || '—'}</span>
        <button type="button" title="下一页" aria-label="下一页" disabled={!active || busy || position === active.pages} onClick={() => void move(r => r.next())}>›</button>
        {options.length > 0 && <Select ariaLabel="目录" value="" disabled={busy} onChange={href => {
          if (href) void move(r => r.jump(href));
        }} options={[{ value: '', label: '目录' }, ...options.map(item => ({ value: item.href, label: item.label, translate: false }))]} />}
        {pdf && active && <form className="books-tools" onSubmit={e => { e.preventDefault(); const value = Number(pageInput); if (value >= 1 && value <= (active.pages || 0)) void move(r => r.jump(value)); }}>
          <input type="number" aria-label="页码" min={1} max={active.pages} placeholder="页码" value={pageInput} onChange={e => setPageInput(e.target.value)} required />
          <button disabled={busy}>跳转</button>
        </form>}
        {pdf && active && <form className="books-size" onSubmit={e => { e.preventDefault(); void applyZoom(); }}>
          <label className="books-size">缩放 <input type="number" aria-label="缩放" min={25} max={400} step="any" required value={zoom} disabled={busy} onChange={e => setZoom(e.target.value)} />%</label>
          <button disabled={busy}>应用</button>
        </form>}
        {!pdf && active && <label className="books-size">字号 <Select ariaLabel="字号" value={size ? String(size) : ''}
          placeholder="字号" disabled={busy} onChange={value => { void changeFont(Number(value)); }}
          options={[14, 16, 18, 21, 24, 28].map(value => ({ value: String(value), label: String(value) }))} /></label>}
      </div>
    </div>
    <div className="books-reading">
    <section className="books-document" aria-label="正文">
      {!active && !error && <p role="status" className="muted">正在打开书籍…</p>}
      {error && <p role="alert" className="error-text">{error} {!active && <button onClick={() => setAttempt(n => n + 1)}>重试</button>}</p>}
      {progressError && <p role="alert" className="error-text">{progressError} <button onClick={() => { if (latest.current.position !== null) savePosition(latest.current); }}>重试</button></p>}
      <div ref={host} className={`books-paper${pdf ? ' books-pdf' : ''}`} translate="no" />
    </section>
    <aside className="books-notes" aria-label="笔记和书签">
      <div className="books-reader-tabs" role="tablist" aria-label="阅读条目">
        <button type="button" role="tab" aria-selected={panel === 'notes'} onClick={() => setPanel('notes')}>笔记</button>
        <button type="button" role="tab" aria-selected={panel === 'bookmarks'} onClick={() => setPanel('bookmarks')}>书签</button>
      </div>
      {entryError && <p role="alert" className="error-text">{entryError}</p>}
      {panel === 'notes' ? <>
        <form onSubmit={e => { e.preventDefault(); void addNote(); }}>
          <textarea aria-label="笔记内容" placeholder="记一条笔记…" rows={4} maxLength={5000} value={text} disabled={saving} onChange={e => setText(e.target.value)} />
          <button disabled={!active || busy || position === null || !text.trim() || saving}>保存笔记</button>
        </form>
        {!!book?.notes.length && <ul className="books-entry-list">{book.notes.map((note, index) => <li key={note.id}>
          {editingNote === note.id ? <form className="books-note-editor" onSubmit={e => { e.preventDefault(); void saveNote(note); }}>
            <textarea aria-label={`编辑笔记内容 ${index + 1}`} rows={4} maxLength={5000} value={editingText} disabled={entryBusy} onChange={e => setEditingText(e.target.value)} />
            <div className="books-entry-actions">
              <button aria-label={`保存笔记修改 ${index + 1}`} disabled={!editingText.trim() || entryBusy}>保存修改</button>
              <button type="button" aria-label={`取消编辑笔记 ${index + 1}`} disabled={entryBusy} onClick={() => { setEditingNote(null); setEditingText(''); }}>取消</button>
            </div>
          </form> : <>
            <p translate="no">{note.text}</p>
            <div className="books-entry-actions">
              <button type="button" disabled={!active || busy} aria-label={`跳回笔记 ${index + 1}`} onClick={() => void move(r => r.jump(note.position))}>
                {typeof note.position === 'number' ? `第 ${note.position} 页` : '跳回原文'}
              </button>
              <button type="button" className="books-icon-button" title="编辑笔记" aria-label={`编辑笔记 ${index + 1}`} disabled={entryBusy} onClick={() => { setEditingNote(note.id); setEditingText(note.text); }}><Icon name="pencil" /></button>
              <button type="button" className="books-icon-button" title="删除笔记" aria-label={`删除笔记 ${index + 1}`} disabled={entryBusy} onClick={() => void deleteNote(note)}><Icon name="trash-2" /></button>
            </div>
          </>}
        </li>)}</ul>}
      </> : <>
        <button type="button" className="books-add-bookmark" disabled={!active || busy || position === null || entryBusy} onClick={() => void addBookmark()}>
          <Icon name="book-open" />添加当前页书签
        </button>
        {!!book?.bookmarks.length && <ul className="books-entry-list">{book.bookmarks.map((bookmark, index) => <li key={bookmark.id}>
          <div className="books-entry-actions">
            <button type="button" disabled={!active || busy} aria-label={`跳回书签 ${index + 1}`} onClick={() => void move(r => r.jump(bookmark.position))}>
              {typeof bookmark.position === 'number' ? `第 ${bookmark.position} 页` : '跳回原文'}
            </button>
            <button type="button" className="books-icon-button" title="删除书签" aria-label={`删除书签 ${index + 1}`} disabled={entryBusy} onClick={() => void deleteBookmark(bookmark)}><Icon name="trash-2" /></button>
          </div>
        </li>)}</ul>}
      </>}
    </aside>
    </div>
  </>;
}

export default function BooksPage() {
  const [books, setBooks] = useState<Book[]>();
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<BookSort>('recent');
  const picker = useRef<HTMLInputElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const remote = Boolean(getApiBaseUrl());

  useEffect(() => {
    if (remote) return;
    const controller = new AbortController();
    void request<Book[]>('/books', controller.signal).then(rows => { setBooks(rows); setError(''); })
      .catch(error => { if (!controller.signal.aborted) setError(message(error)); });
    return () => controller.abort();
  }, [remote, revision]);

  async function importBook(file: File) {
    setUploading(true);
    setError('');
    try {
      const added = await request<BookData>('/books/import?name=' + encodeURIComponent(file.name), new AbortController().signal, file);
      setBooks(rows => [...(rows || []), added]);
      setSelected(added.id);
    } catch (error) { setError(message(error)); }
    finally { setUploading(false); }
  }

  if (remote) return <p role="status">书库仅在本机工作台可用。</p>;
  const query = search.trim().toLocaleLowerCase();
  const visible = sortedBooks((books || []).filter(book => book.name.toLocaleLowerCase().includes(query)), sort);
  const recent = sortedBooks((books || []).filter(book => book.last_read_at), 'recent').slice(0, 5);
  return <div className="books-page">
    <input ref={picker} type="file" aria-label="选择 EPUB 或 PDF" hidden accept=".epub,.pdf" onChange={e => {
      const file = e.target.files?.[0]; e.target.value = ''; if (file) void importBook(file);
    }} />
    {selected ? <BookReading key={selected} id={selected} onBack={() => setSelected('')}
      onProgress={progress => setBooks(rows => rows?.map(book => book.id === selected ? { ...book, ...progress } : book))}
      onUpdate={opened => setBooks(rows => rows?.map(book => book.id === selected ? { ...book, ...opened } : book))} /> : books && <>
      <input ref={searchField} className="books-search" type="search" aria-label="搜索书籍" placeholder="搜索书籍…" value={search} onChange={e => setSearch(e.target.value)} />
      {!query && recent.length > 0 && <section className="books-recent" aria-label="最近阅读">
        <h2>最近阅读</h2>
        <div className="books-recent-list">{recent.map(book => {
          const title = book.name.replace(/\.(epub|pdf)$/i, '');
          return <button type="button" key={book.id} className="books-recent-item" aria-label={`打开最近阅读：${title}`} onClick={() => setSelected(book.id)}>
            <span translate="no">{title}</span>
            <small>{book.format.toUpperCase()}{book.percent != null ? ` · ${book.percent}%` : ''}</small>
          </button>;
        })}</div>
      </section>}
      <div className="books-sortbar">
        <label>排序 <Select ariaLabel="排序" value={sort} onChange={value => setSort(value as BookSort)} options={[
          { value: 'recent', label: '最近阅读' },
          { value: 'added', label: '添加时间' },
          { value: 'title', label: '标题' },
        ]} /></label>
      </div>
      <div className="books-grid">
        {visible.map(book =>
          <BookCard key={book.id} book={book} onOpen={() => setSelected(book.id)} onRemove={() => {
            setBooks(rows => rows?.filter(row => row.id !== book.id));
            searchField.current?.focus();
          }} />)}
        <button type="button" className="books-cover books-add" aria-label="导入书籍" title="导入书籍" disabled={uploading} onClick={() => picker.current?.click()}>
          <span aria-hidden="true">+</span>
        </button>
      </div>
      {uploading && <p role="status">正在导入…</p>}
    </>}
    {error && <p role="alert" className="error-text">{error} {!books && <button onClick={() => setRevision(n => n + 1)}>重试</button>}</p>}
    {!books && !error && <p role="status" className="muted">正在读取书库…</p>}
  </div>;
}
