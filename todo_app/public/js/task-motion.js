const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const settle = 'cubic-bezier(.22, 1, .36, 1)';
const effects = {
  burn: [{ clipPath: 'inset(0 0 0 0)' }, { filter: 'sepia(.7) brightness(.72)', clipPath: 'inset(0 45% 0 0)', offset: .5 }, { filter: 'brightness(.25)', clipPath: 'inset(0 100% 0 0)' }],
  plume: [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 55% 0)', opacity: .85, offset: .55 }, { clipPath: 'inset(0 0 100% 0)', opacity: 0 }],
  peel: [{ transform: 'none' }, { transform: 'perspective(480px) rotateX(16deg) rotateY(-32deg)', offset: .55 }, { transform: 'perspective(480px) translate(28px, -36px) rotateX(48deg) rotateY(-65deg) rotateZ(-9deg)', opacity: 0 }]
};

function fireFront(rect, kind, duration) {
  const layer = document.createElement('div');
  layer.className = `task-fire task-fire-${kind}`;
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  document.body.append(layer);
  const vertical = kind === 'burn';
  const front = layer.appendChild(document.createElement('i'));
  front.className = 'task-fire-front';
  const travel = vertical ? `translateX(${-rect.width}px)` : `translateY(${-rect.height}px)`;
  for (let i = 0; i < 12; i++) {
    const spark = layer.appendChild(document.createElement('i'));
    spark.className = 'task-fire-spark';
    const t = i / 15;
    spark.style.left = `${vertical ? (1 - t) * 100 : (i * 37) % 100}%`;
    spark.style.top = `${vertical ? (i * 37) % 100 : (1 - t) * 100}%`;
    spark.animate([{ transform: 'none', opacity: 0 }, { opacity: 1, offset: .15 },
      { transform: `translate(${(i % 5 - 2) * 8}px, ${-18 - i % 4 * 7}px)`, opacity: 0 }],
    { duration: duration * .4, delay: t * duration * .76, easing: 'ease-out' });
  }
  const animation = front.animate([{ transform: 'none', opacity: 0 }, { opacity: 1, offset: .12 },
    { transform: travel, opacity: 0 }], { duration, easing: 'ease-in' });
  animation.finished.then(() => layer.remove(), () => layer.remove());
  return layer;
}

export function taskPositions(root, selector = '.task-row, .kb-card') {
  return new Map([...root.querySelectorAll(selector)].map(el => [el.dataset.id, el.getBoundingClientRect()]));
}

export function animateTaskPositions(root, before, selector = '.task-row, .kb-card') {
  if (reduced.matches) return;
  for (const el of root.querySelectorAll(selector)) {
    const old = before.get(el.dataset.id);
    if (!old || el.classList.contains('task-drag-source')) continue;
    el.getAnimations().filter(a => a.id === 'task-shift').forEach(a => a.cancel());
    const now = el.getBoundingClientRect();
    const x = old.left - now.left, y = old.top - now.top;
    if (Math.abs(x) + Math.abs(y) > 1) {
      el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 250, easing: settle, id: 'task-shift' });
    }
  }
}

export function taskGhost(el, rect = el.getBoundingClientRect()) {
  const ghost = el.cloneNode(true);
  ghost.removeAttribute('data-id');
  ghost.classList.remove('selected', 'task-drag-source', 'task-drag-hidden');
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'fixed', zIndex: 160, margin: 0, pointerEvents: 'none',
    left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
    background: getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)' ? 'var(--bg)' : getComputedStyle(el).backgroundColor
  });
  document.body.append(ghost);
  return ghost;
}

export function animateTaskExit(root, id, effect, commit) {
  const el = root.querySelector(`:is(.task-row, .kb-card)[data-id="${CSS.escape(id)}"]`);
  if (!el || reduced.matches) return commit();
  const before = taskPositions(root);
  const rect = el.getBoundingClientRect();
  const ghost = taskGhost(el, rect);
  ghost.classList.add('task-exit');
  ghost.dataset.effect = effect;
  ghost.dataset.taskExitId = id;
  commit();
  if (root.querySelector(`:is(.task-row, .kb-card)[data-id="${CSS.escape(id)}"]`)) {
    ghost.remove();
    return;
  }
  animateTaskPositions(root, before);
  const crowded = document.querySelectorAll('.task-exit').length > 3;
  const duration = crowded ? 150 : { burn: 950, plume: 740, blocks: 650, peel: 620 }[effect];
  const fire = !crowded && (effect === 'burn' || effect === 'plume') ? fireFront(rect, effect, duration) : null;
  if (effect === 'peel') ghost.style.transformOrigin = 'left bottom';
  if (!crowded && effect === 'blocks') {
    for (let i = 0; i < 6; i++) {
      const piece = ghost.cloneNode(false);
      piece.innerHTML = el.innerHTML;
      piece.classList.remove('task-exit');
      delete piece.dataset.taskExitId;
      ghost.append(piece);
      const col = i % 3, row = Math.floor(i / 3);
      piece.style.clipPath = `inset(${row * 50}% ${(2 - col) * 100 / 3}% ${(1 - row) * 50}% ${col * 100 / 3}%)`;
      const x = (col - 1) * 32, y = 24 + row * 20, angle = (i - 2) * 7;
      piece.animate([{ transform: 'none' },
        { transform: `translate(${x}px, ${y}px) rotate(${angle}deg)`, offset: .58 },
        { transform: `translate(${x * 1.1}px, ${y - 7}px) rotate(${angle * 1.1}deg)`, offset: .74 },
        { transform: `translate(${x * 1.2}px, ${y + 2}px) rotate(${angle * 1.2}deg)`, opacity: 0 }],
      { duration, fill: 'forwards' });
    }
    ghost.style.background = 'transparent';
    ghost.style.borderColor = 'transparent';
    ghost.style.boxShadow = 'none';
    [...ghost.children].filter(child => !child.inert).forEach(child => { child.style.visibility = 'hidden'; });
  }
  const cleanup = () => { ghost.remove(); fire?.remove(); };
  if (fire) fire.dataset.taskExitId = id;
  ghost.animate(crowded || effect === 'blocks' ? [{ opacity: 1 }, { opacity: 0 }] : effects[effect],
    { duration, easing: 'ease-in', fill: 'forwards' }).finished.then(cleanup, cleanup);
}

export function cancelTaskExit(id) {
  document.querySelectorAll(`[data-task-exit-id="${CSS.escape(id)}"]`).forEach(el => el.remove());
}
