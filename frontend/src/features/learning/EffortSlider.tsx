import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import Icon from '../../components/Icon';
import './effort-slider.css';

const labels: Record<string, string> = {
  low: '简单', medium: '中度', high: '深度', xhigh: '超深', max: '最大', ultra: '极限',
};

// The wave and speckle layer only runs while the picker is open.
function EffortWaves() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    function draw(time: number) {
      if (!ctx) return;
      const phase = time / 1200;
      ctx.clearRect(0, 0, 252, 30);
      ctx.strokeStyle = 'rgb(255 255 255 / .08)';
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        for (let x = 0; x <= 252; x += 4) {
          const y = 4 + i * 4.5 + Math.sin(x * .034 + phase + i * 1.8) * 5 + Math.sin(x * .079 - phase * .6 + i) * 2 - x * .035;
          ctx.lineTo(x, y);
        }
        ctx.lineWidth = 2 + i % 3 * 2;
        ctx.stroke();
      }
      for (let i = 0; i < 64; i++) {
        const speed = .3 + i % 7 * .1;
        const x = (i * .618034 + phase * speed * .08) % 1 * 252;
        const y = ((i * .754878 - phase * speed * .04) % 1 + 1) % 1 * 30;
        ctx.fillStyle = `rgb(255 255 255 / ${.45 + Math.sin(phase * 2 + i * 1.9) * .25})`;
        ctx.beginPath();
        ctx.ellipse(x, y, .5 + i % 5 * .18, .4, -.45, 0, 2 * Math.PI);
        ctx.fill();
      }
      if (!reduced.matches) frame = requestAnimationFrame(draw);
    }
    function sync() { cancelAnimationFrame(frame); draw(0); }
    sync();
    reduced.addEventListener('change', sync);
    return () => { cancelAnimationFrame(frame); reduced.removeEventListener('change', sync); };
  }, []);
  return <canvas ref={canvas} width={504} height={60} />;
}

type Props = { levels: string[]; value: string; disabled: boolean; onSelect: (level: string) => void };

export default function EffortSlider({ levels, value, disabled, onSelect }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const last = levels.length - 1;
  const selected = levels.indexOf(value);
  const position = drag ?? (selected < 0 ? last / 2 : selected);
  const active = drag === null ? selected : Math.round(drag);
  const label = (i: number) => i < 0 ? '默认' : labels[levels[i]] ?? levels[i];
  function commit(index: number) {
    setDrag(null);
    onSelect(levels[Math.round(index)]);
  }
  return <>
    <button type="button" className="effort-trigger" popoverTarget={id} disabled={disabled} aria-label="推理强度"
      aria-description={label(selected)} title="推理强度"><span>{label(selected)}</span><Icon name="chevron-down" /></button>
    {!disabled && <div id={id} className="effort-popup" popover="auto" onToggle={event => {
      setOpen(event.newState === 'open'); setDrag(null);
    }}>
      <div className="effort-heading"><strong>推理强度</strong>
        <button type="button" aria-pressed={active < 0} onClick={() => onSelect('')}>默认</button>
      </div>
      {last > 0 && <div className="effort-track" data-dragging={drag !== null} data-default={active < 0}
        style={{ '--ratio': position / last } as CSSProperties}>
        <div className="effort-fill" aria-hidden="true">{open && <EffortWaves />}</div>
        <div className="effort-marks" aria-hidden="true">{levels.map((level, i) => <i key={level} style={{ opacity: i <= active ? 0 : 1 }} />)}</div>
        <div className="effort-thumb" aria-hidden="true" />
        <input type="range" aria-label="推理强度" aria-valuetext={label(active)} min={0} max={last} step="any" value={position}
          onPointerDown={event => { if (event.isPrimary && event.button === 0) setDrag(position); }}
          onChange={event => drag === null ? commit(event.target.valueAsNumber) : setDrag(event.target.valueAsNumber)}
          onPointerUp={event => { if (event.isPrimary && event.button === 0) commit(event.currentTarget.valueAsNumber); }}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={event => {
            const keys: Record<string, number> = { Home: 0, End: last, ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1 };
            if (!(event.key in keys)) return;
            event.preventDefault();
            const next = keys[event.key] + (event.key === 'Home' || event.key === 'End' ? 0 : position);
            commit(Math.max(0, Math.min(last, next)));
          }} />
      </div>}
      <div className="effort-scale" translate="no">{levels.map((level, i) => <button type="button" key={level} title={level}
        aria-pressed={active === i} onClick={() => commit(i)}>{level === 'xhigh' ? 'XHigh' : level.charAt(0).toUpperCase() + level.slice(1)}</button>)}</div>
    </div>}
  </>;
}
