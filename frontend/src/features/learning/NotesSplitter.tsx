import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

const STORAGE_KEY = 'video-parser:notes-ai-width';
const DEFAULT_WIDTH = 380;
const MIN_WIDTH = 300;
const MAX_WIDTH = 560;
const STEP = 24;

function clamp(value: number, min: number, max: number) { return Math.min(Math.max(value, min), Math.max(min, max)); }
function savedWidth() {
  try {
    const value = Math.round(Number(localStorage.getItem(STORAGE_KEY)));
    return Number.isFinite(value) && value >= MIN_WIDTH ? clamp(value, MIN_WIDTH, MAX_WIDTH) : DEFAULT_WIDTH;
  } catch { return DEFAULT_WIDTH; }
}

export default function NotesSplitter() {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number; pointerId: number } | null>(null);
  const [width, setWidth] = useState(savedWidth);
  const layout = () => handle.current?.closest<HTMLElement>('.notes-layout') ?? null;
  const bounds = () => {
    const size = layout()?.clientWidth ?? 0;
    return { min: MIN_WIDTH, max: Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(size * .48))) };
  };
  const railWidth = () => Math.round(handle.current?.closest<HTMLElement>('.notes-ai-rail')?.getBoundingClientRect().width ?? DEFAULT_WIDTH);
  const apply = (value: number) => layout()?.style.setProperty('--notes-ai-width', `${value}px`);
  useLayoutEffect(() => { apply(width); try { localStorage.setItem(STORAGE_KEY, String(width)); } catch { /* Optional browser preference. */ } }, [width]);
  useEffect(() => () => document.body.classList.remove('is-resizing-notes-ai'), []);
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width: railWidth(), pointerId: event.pointerId };
    document.body.classList.add('is-resizing-notes-ai');
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    const { min, max } = bounds(); apply(clamp(origin.width - (event.clientX - origin.x), min, max));
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null; document.body.classList.remove('is-resizing-notes-ai');
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setWidth(railWidth());
  }
  function keydown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Home') { event.preventDefault(); setWidth(DEFAULT_WIDTH); return; }
    const direction = event.key === 'ArrowLeft' ? 1 : event.key === 'ArrowRight' ? -1 : 0;
    if (!direction) return;
    event.preventDefault(); const { min, max } = bounds(); setWidth(value => clamp(value + direction * STEP, min, max));
  }
  return <div ref={handle} className="notes-splitter" role="separator" aria-orientation="vertical" aria-label="调整笔记与 AI 面板宽度"
    aria-valuenow={width} aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH} aria-valuetext={'AI 面板 ' + width + ' 像素宽'} tabIndex={0}
    title="拖动调整 AI 面板宽度，双击恢复默认" onPointerDown={start} onPointerMove={move} onPointerUp={end}
    onPointerCancel={end} onLostPointerCapture={end} onKeyDown={keydown} onDoubleClick={() => setWidth(DEFAULT_WIDTH)} />;
}
