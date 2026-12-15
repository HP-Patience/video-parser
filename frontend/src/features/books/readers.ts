export type Position = string | number;
export type Chapter = { label: string; href: string; subitems?: Chapter[] };
export type Reader = {
  previous(): Promise<void>;
  next(): Promise<void>;
  jump(position: Position): Promise<void>;
  resize(size: number): Promise<void>;
  close(): void;
  pages?: number;
  chapters?: Chapter[];
  label(): string;
};

type Foliate = HTMLElement & {
  open(book: unknown): Promise<void>;
  init(options: { lastLocation?: string; showTextStart: boolean }): Promise<void>;
  goTo(target: string): Promise<void>;
  prev(): Promise<void>;
  next(): Promise<void>;
  close(): void;
  lastLocation?: { cfi?: string; fraction?: number; tocItem?: Chapter };
  renderer: { setStyles?: (css: string) => void };
};

function protectMarkup(data: string, type: 'text/html' | 'application/xhtml+xml' | 'image/svg+xml') {
  const doc = new DOMParser().parseFromString(data, type);
  const ns = 'http://www.w3.org/1999/xhtml';
  // Chapter documents retain their own styles and local book resources, never executable content.
  doc.querySelectorAll('script, iframe, frame, object, embed, form, base, meta[http-equiv], foreignObject').forEach(el => el.remove());
  if (type === 'image/svg+xml') {
    const svg = new XMLSerializer().serializeToString(doc.documentElement);
    return protectMarkup(`<html xmlns="${ns}"><head></head><body>${svg}</body></html>`, 'application/xhtml+xml');
  }
  if (!doc.head) throw new Error('Invalid EPUB chapter');
  const policy = doc.createElementNS(ns, 'meta');
  policy.setAttribute('http-equiv', 'Content-Security-Policy');
  policy.setAttribute('content', "default-src 'none'; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline' blob: data:; base-uri 'none'; form-action 'none'");
  doc.head.prepend(policy);
  return new XMLSerializer().serializeToString(doc.documentElement);
}

export async function openEpub(host: HTMLElement, url: string, start: Position | null,
                               changed: (position: Position, percent: number | null) => void, signal: AbortSignal): Promise<Reader> {
  const { makeBook } = await import('foliate-js/view.js');
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Book file unavailable');
  const book = await makeBook(new File([await response.blob()], 'book.epub'));
  const view = document.createElement('foliate-view') as Foliate;
  const close = () => { view.close(); book.destroy(); view.remove(); };
  try {
    signal.throwIfAborted();
    book.transformTarget.addEventListener('load', (event: Event) => {
      const { detail } = event as CustomEvent<{ isScript: boolean; allow: boolean; type: string }>;
      detail.allow = !detail.isScript && /^(?:application\/(?:xhtml\+xml|(?:x-)?font-[\w-]+|vnd\.ms-opentype)|text\/(?:html|css)|(?:image|font|audio|video)\/[\w.+-]+)$/i.test(detail.type);
    });
    book.transformTarget.addEventListener('data', (event: Event) => {
      const { detail } = event as CustomEvent<{ data: string | Promise<string>; type: string; name: string }>;
      const type = detail.type;
      if (type === 'text/html' || type === 'application/xhtml+xml' || type === 'image/svg+xml') {
        if (type === 'image/svg+xml') {
          // SVG spine documents also need a CSP; embedded illustrations stay images.
          if (!book.sections.some(s => s.id === detail.name)) return;
          detail.type = 'application/xhtml+xml';
        }
        detail.data = Promise.resolve(detail.data).then(data => protectMarkup(data, type));
      }
    });
    view.addEventListener('external-link', event => event.preventDefault());
    host.append(view);
    await view.open(book);
    await view.init({ lastLocation: typeof start === 'string' ? start : undefined, showTextStart: true });
    signal.throwIfAborted();
    if (!view.lastLocation?.cfi) throw new Error('EPUB has no readable content');
    const report = () => {
      const { cfi, fraction } = view.lastLocation ?? {};
      if (cfi) changed(cfi, typeof fraction === 'number' && Number.isFinite(fraction)
        ? Math.round(Math.max(0, Math.min(1, fraction)) * 100) : null);
    };
    view.addEventListener('relocate', report);
    report();
    return {
      previous: () => view.prev(), next: () => view.next(), jump: pos => view.goTo(String(pos)),
      resize: async size => { view.renderer.setStyles?.(`html, body { font-size: ${size}px !important; }`); },
      label: () => view.lastLocation?.tocItem?.label || `${Math.round((view.lastLocation?.fraction || 0) * 100)}%`,
      chapters: book.toc, close,
    };
  } catch (error) { close(); throw error; }
}

async function loadPdf(url: string, signal: AbortSignal) {
  const pdfjs = await import('pdfjs-dist');
  signal.throwIfAborted();
  const assets = new URL(`/assets/book-reader-${pdfjs.version}/`, location.origin).href;
  pdfjs.GlobalWorkerOptions.workerSrc = assets + 'build/pdf.worker.mjs';
  return pdfjs.getDocument({ url, cMapUrl: assets + 'cmaps/', standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/', iccUrl: assets + 'iccs/', enableXfa: false });
}

export async function bookCover(url: string, format: 'epub' | 'pdf', signal: AbortSignal): Promise<Blob | null> {
  if (format === 'epub') {
    const { makeBook } = await import('foliate-js/view.js');
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const book = await makeBook(new File([await response.blob()], 'book.epub'));
    try {
      signal.throwIfAborted();
      const cover = await book.getCover();
      return cover && /^image\/(?:jpeg|png|gif|webp|avif|bmp|svg\+xml)$/i.test(cover.type) ? cover : null;
    } finally { book.destroy(); }
  }
  const task = await loadPdf(url, signal);
  const abort = () => { void task.destroy().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    const page = await (await task.promise).getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 360 / Math.max(base.width, base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  } finally {
    signal.removeEventListener('abort', abort);
    if (!signal.aborted) await task.destroy();
    else abort();
  }
}

function metadataText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(metadataText).filter(Boolean).join('、');
  if (value && typeof value === 'object') {
    const fields = value as Record<string, unknown>;
    return metadataText(fields.name ?? Object.values(fields)[0]);
  }
  return '';
}

export async function bookMetadata(url: string, format: 'epub' | 'pdf', signal: AbortSignal) {
  if (format === 'epub') {
    const { makeBook } = await import('foliate-js/view.js');
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error('Book file unavailable');
    const file = await response.blob();
    const book = await makeBook(new File([file], 'book.epub'));
    try {
      const m = book.metadata;
      return { title: metadataText(m.title), author: metadataText(m.author), language: metadataText(m.language),
        publisher: metadataText(m.publisher), published: metadataText(m.published), identifier: metadataText(m.identifier),
        description: metadataText(m.description), subject: metadataText(m.subject), bytes: file.size };
    } finally { book.destroy(); }
  }
  const task = await loadPdf(url, signal);
  const abort = () => { void task.destroy().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    const pdf = await task.promise;
    const result = await pdf.getMetadata();
    const { metadata } = result;
    const info = result.info as Record<string, unknown>;
    const bytes = 'contentLength' in result && typeof result.contentLength === 'number' ? result.contentLength : null;
    return { title: metadataText(info.Title), author: metadataText(info.Author), language: metadataText(info.Language),
      publisher: metadataText(metadata?.get('dc:publisher')), description: metadataText(metadata?.get('dc:description')),
      subject: metadataText(info.Subject), pages: pdf.numPages, bytes };
  } finally {
    signal.removeEventListener('abort', abort);
    if (!signal.aborted) await task.destroy();
  }
}

export async function openPdf(host: HTMLElement, url: string, start: Position | null,
                              changed: (position: Position, percent: number | null) => void, signal: AbortSignal): Promise<Reader> {
  const task = await loadPdf(url, signal);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'PDF 页面');
  let draw: import('pdfjs-dist').RenderTask | undefined;
  const close = () => { draw?.cancel(); void task.destroy().catch(() => {}); canvas.remove(); };
  signal.addEventListener('abort', close, { once: true });
  try {
    const pdf = await task.promise;
    let pageNumber = typeof start === 'number' ? Math.min(start, pdf.numPages) : 1;
    let scale = 1;
    host.append(canvas);
    const render = async (number: number) => {
      if (number < 1 || number > pdf.numPages) return;
      const page = await pdf.getPage(number);
      signal.throwIfAborted();
      const base = page.getViewport({ scale: 1 });
      const factor = (Math.min(host.clientWidth - 24, 900) || 600) / base.width;
      const viewport = page.getViewport({ scale: Math.max(0.1, factor) * scale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      draw = page.render({ canvas, viewport });
      await draw.promise;
      pageNumber = number;
      host.scrollTop = 0;
      changed(number, Math.round(number / pdf.numPages * 100));
    };
    await render(pageNumber);
    return {
      previous: () => render(pageNumber - 1), next: () => render(pageNumber + 1), jump: pos => render(Number(pos)),
      resize: async size => { scale = size / 100; await render(pageNumber); },
      pages: pdf.numPages, label: () => `${pageNumber} / ${pdf.numPages}`,
      close: () => { signal.removeEventListener('abort', close); close(); },
    };
  } catch (error) { if (!signal.aborted) close(); throw error; }
}
