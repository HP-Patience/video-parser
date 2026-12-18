import { animateTaskPositions, taskGhost, taskPositions } from './task-motion.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const pose = (x, y, angle, scale) => `translate3d(${x}px, ${y}px, 0) rotate(${angle}deg) scale(${scale})`;

export function bindTaskDrag(surface, { item, zone, list, commit }) {
  let drag, suppressClick = false, landing;
  const root = surface.closest('#content') || surface;
  surface.tabIndex = -1;
  surface.classList.add('task-drag-surface');

  function follow(d, now) {
    if (!surface.isConnected) { finish(false); return; }
    const dt = Math.max(0, Math.min(32, now - d.frameTime)) / 1000;
    const lag = reduced.matches ? 1 : 1 - Math.exp(-31 * dt);
    const lean = reduced.matches ? 0 : d.lean * Math.exp(-Math.max(0, now - d.sampleTime - 24) / 100);
    d.offsetX += (d.aimX - d.offsetX) * lag;
    d.offsetY += (d.aimY - d.offsetY) * lag;
    d.angle = reduced.matches ? 0 : d.angle + (lean - d.angle) * (1 - Math.exp(-17 * dt));
    d.scale = reduced.matches ? 1 : d.scale + (1.014 - d.scale) * (1 - Math.exp(-24 * dt));
    d.ghost.style.transform = pose(d.offsetX, d.offsetY, d.angle, d.scale);
    d.frameTime = now;
    d.frame = requestAnimationFrame(time => follow(d, time));
  }

  surface.addEventListener('click', (e) => {
    if (suppressClick && e.detail) { e.stopPropagation(); suppressClick = false; }
  }, true);
  surface.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || drag) return;
    suppressClick = false;
    const card = e.target.closest(item);
    if (!card || e.target.closest('button:not(.task-title, .kb-title), input, textarea, a, .task-children')) return;
    landing?.cancel();
    drag = { card, source: card.closest(zone), pointer: e.pointerId, x: e.clientX, y: e.clientY };
    card.setPointerCapture(e.pointerId);
  });

  function preview(e) {
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const target = hit?.closest(zone);
    const nextZone = surface.contains(target) ? target : null;
    if (drag.zone !== nextZone && !list) {
      drag.zone?.classList.remove('drop');
      nextZone?.classList.add('drop');
    }
    drag.zone = nextZone;
    if (!nextZone || !list || hit.closest('.task-drag-slot')) return;
    const parent = list(nextZone, hit);
    if (!parent) { drag.zone = null; return; }
    const peers = [...parent.children].filter(el => el !== drag.card && el.matches(item));
    const next = peers.find(el => {
      const rect = el.getBoundingClientRect();
      return e.clientY < rect.top + rect.height / 2;
    }) || null;
    const slot = drag.slot;
    if (slot.parentNode === parent && (slot.nextElementSibling === next ||
      (slot.nextElementSibling === drag.card && drag.card.nextElementSibling === next))) return;
    const before = taskPositions(surface, item);
    parent.insertBefore(slot, next);
    animateTaskPositions(surface, before, item);
  }

  surface.addEventListener('pointermove', (e) => {
    const d = drag;
    if (d?.pointer !== e.pointerId) return;
    const { card } = d;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const now = performance.now();
    if (!d.ghost) {
      if (Math.hypot(dx, dy) < 5) return;
      surface.focus({ preventScroll: true });
      surface.setPointerCapture(e.pointerId);
      d.ghost = taskGhost(card);
      d.ghost.classList.add('task-drag-ghost');
      Object.assign(d, { offsetX: 0, offsetY: 0, aimX: 0, aimY: 0, angle: 0, scale: 1,
        lean: 0, vx: 0, vy: 0, sampleTime: now, frameTime: now });
      if (list) {
        d.slot = Object.assign(document.createElement('div'), { className: 'task-drag-slot' });
        d.slot.style.height = `${card.offsetHeight}px`;
        card.before(d.slot);
      }
      card.classList.add(list ? 'task-drag-source' : 'task-drag-hidden');
      suppressClick = true;
      d.frame = requestAnimationFrame(time => follow(d, time));
    }
    const elapsed = Math.max(8, Math.min(50, now - d.sampleTime));
    d.vx += ((dx - d.aimX) / elapsed - d.vx) * .59;
    d.vy += ((dy - d.aimY) / elapsed - d.vy) * .59;
    d.lean = Math.max(-5.5, Math.min(5.5, d.vx * 3.7 + d.vy * .34));
    Object.assign(d, { aimX: dx, aimY: dy, sampleTime: now });
    preview(e);
  });

  function finish(drop) {
    const d = drag;
    if (!d) return;
    drag = null;
    if (surface.hasPointerCapture(d.pointer)) surface.releasePointerCapture(d.pointer);
    const { card, slot, ghost } = d;
    if (!ghost) return;
    cancelAnimationFrame(d.frame);
    const siblings = [...(slot?.parentElement.children || [])];
    const orderedIds = slot?.parentElement
      ? [...slot.parentElement.children]
          .flatMap(el => (el === slot ? [card] : el !== card && el.matches(item) ? [el] : []))
          .map(el => el.dataset.id)
      : [];
    const index = siblings.indexOf(slot);
    const isPeer = el => el !== card && el.matches(item);
    const next = siblings.slice(index + 1).find(isPeer);
    const prev = next ? null : siblings.slice(0, index).findLast(isPeer);
    const before = list && surface.isConnected ? taskPositions(surface, item) : null;
    slot?.remove();
    card.classList.remove('task-drag-source', 'task-drag-hidden');
    if (!list) d.zone?.classList.remove('drop');
    if (!surface.isConnected) { ghost.remove(); return; }
    const id = card.dataset.id;
    if (drop && d.zone) commit(id, d.zone, d.source, (next || prev)?.dataset.id, !!prev, orderedIds);
    const dest = root.querySelector(`:is(${item})[data-id="${CSS.escape(id)}"]`);
    const end = dest?.getBoundingClientRect();
    if (before) {
      before.delete(id);
      animateTaskPositions(root, before, item);
    }
    if (!end || reduced.matches) { ghost.remove(); return; }
    const x = end.left - parseFloat(ghost.style.left), y = end.top - parseFloat(ghost.style.top);
    const frames = Array.from({ length: 27 }, (_, i) => {
      const t = i / 26 * .43;
      const r = i === 26 ? 0 : Math.exp(-t * 15) * (Math.cos(t * 13) + 15 / 13 * Math.sin(t * 13));
      return { transform: pose(x + (d.offsetX - x) * r, y + (d.offsetY - y) * r, d.angle * r, 1 + (d.scale - 1) * r) };
    });
    const hidden = dest.animate([{ opacity: 0 }, { opacity: 0 }], 430);
    const animation = ghost.animate(frames, { duration: 430, fill: 'forwards' });
    landing = animation;
    const cleanup = () => { hidden.cancel(); ghost.remove(); if (landing === animation) landing = null; };
    animation.finished.then(cleanup, cleanup);
  }

  surface.addEventListener('pointerup', e => { if (drag?.pointer === e.pointerId) finish(true); });
  surface.addEventListener('lostpointercapture', e => {
    if (e.target === surface && drag?.pointer === e.pointerId) finish(false);
  });
  surface.addEventListener('pointercancel', e => { if (drag?.pointer === e.pointerId) finish(false); });
  surface.addEventListener('keydown', e => { if (e.key === 'Escape' && drag) { e.stopPropagation(); finish(false); } });
}
