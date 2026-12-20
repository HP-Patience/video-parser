import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

const DEFAULT_HEIGHT = 620;
const MIN_HEIGHT = 420;
const MAX_HEIGHT = 820;
const STEP = 24;

function clamp(value: number, min: number, max: number) { return Math.min(Math.max(value, min), Math.max(min, max)); }
function savedHeight(storageKey: string) {
  try {
    const value = Math.round(Number(localStorage.getItem(storageKey)));
    return Number.isFinite(value) && value >= MIN_HEIGHT ? clamp(value, MIN_HEIGHT, MAX_HEIGHT) : null;
  } catch { return null; }
}

type Props = { target?: string; storageKey?: string; label?: string; heightVariable?: string };

export default function NotesHeightSplitter({ target = 'notes-ai-rail', storageKey = 'video-parser:notes-ai-height', label = '调整 AI 面板高度', heightVariable = '--notes-ai-height' }: Props) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; height: number; pointerId: number } | null>(null);
  const [height, setHeight] = useState(() => savedHeight(storageKey));
  const rail = () => handle.current?.closest<HTMLElement>('.' + target) ?? null;
  const bounds = () => {
    const element = rail();
    if (!element) return { min: MIN_HEIGHT, max: MAX_HEIGHT };
    const rect = element.getBoundingClientRect();
    return { min: MIN_HEIGHT, max: Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, window.innerHeight - rect.top - 24)) };
  };
  const measuredHeight = () => Math.round(rail()?.getBoundingClientRect().height ?? DEFAULT_HEIGHT);
  const apply = (value: number) => rail()?.style.setProperty(heightVariable, `${value}px`);
  useLayoutEffect(() => {
    const element = rail();
    if (!element) return;
    const { min, max } = bounds();
    const next = clamp(height ?? measuredHeight(), min, max);
    if (next !== height) setHeight(next);
    apply(next);
  }, [height]);
  useEffect(() => () => document.body.classList.remove('is-resizing-notes-ai-height'), []);
  useEffect(() => {
    const element = rail();
    if (!element || height !== null) return;
    const observer = new ResizeObserver(() => setHeight(measuredHeight()));
    observer.observe(element);
    return () => observer.disconnect();
  }, [height]);
  function commit(value: number) {
    const next = Math.round(value);
    setHeight(next); apply(next);
    try { localStorage.setItem(storageKey, String(next)); } catch { /* Optional browser preference. */ }
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    const element = rail();
    if (event.button !== 0 || !element) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, height: element.getBoundingClientRect().height, pointerId: event.pointerId };
    document.body.classList.add('is-resizing-notes-ai-height');
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    const { min, max } = bounds(); apply(clamp(origin.height + event.clientY - origin.y, min, max));
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    drag.current = null; document.body.classList.remove('is-resizing-notes-ai-height');
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    commit(measuredHeight());
  }
  function keydown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Home') { event.preventDefault(); commit(DEFAULT_HEIGHT); return; }
    const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!direction) return;
    event.preventDefault(); const { min, max } = bounds(); commit(clamp(measuredHeight() + direction * STEP, min, max));
  }
  const value = height ?? DEFAULT_HEIGHT;
  return <div ref={handle} className="notes-ai-height-resizer" role="separator" aria-orientation="horizontal"
    aria-label={label} aria-valuenow={value} aria-valuemin={MIN_HEIGHT} aria-valuemax={MAX_HEIGHT}
    aria-valuetext={label + ' ' + value + ' 像素高'} tabIndex={0} title={'拖动' + label + '，双击恢复默认'}
    onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    onKeyDown={keydown} onDoubleClick={() => commit(DEFAULT_HEIGHT)} />;
}
