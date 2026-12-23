(() => {
  const models = ['deepseek-chat', 'deepseek-reasoner'];
  const levels = ['简单', '中度', '深度'];
  const efforts = ['low', 'medium', 'high'];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const spring = (ms, duration, stiffness, damping, delay = 0) => {
    const t = (ms - delay) / 1000;
    if (t <= 0) return 0;
    if (t >= duration) return 1;
    const decay = damping / 2;
    const frequency = Math.sqrt(stiffness - decay ** 2);
    return 1 - Math.exp(-decay * t) * (Math.cos(frequency * t) + decay / frequency * Math.sin(frequency * t));
  };
  const shellFrames = (from, to, opening) => {
    const duration = opening ? 917 : 710;
    const frames = Array.from({ length: 61 }, (_, i) => {
      const ms = duration * i / 60;
      const x = opening ? spring(ms, .7, 306.25, 28) : spring(ms, .64, 400, 33, 70);
      const y = opening ? spring(ms, .86, 196, 18.34, 57) : spring(ms, .62, 600.25, 40);
      const shell = 1 - (1 - Math.min(1, ms / 220)) ** 3;
      return {
        width: `${mix(from.width, to.width, x)}px`, height: `${mix(from.height, to.height, y)}px`,
        transform: `translate(${mix(from.x, to.x, shell)}px, ${mix(from.y, to.y, shell)}px)`,
        borderRadius: `${mix(from.radius, to.radius, shell)}px`,
      };
    });
    return { frames, duration };
  };
  const permissions = [
    ['请求批准', '编辑外部文件和使用互联网时始终询问'],
    ['替我审批', '仅对检测到的风险操作请求批准'],
    ['完全访问权限', '可不受限制地访问互联网和您电脑上的任何文件'],
  ];
  const settingsKey = 'vl-composer-settings';
  const firstKey = 'vl-composer-first:';
  let settings = {};
  try { settings = JSON.parse(localStorage.getItem(settingsKey)) || {}; } catch { /* storage unavailable */ }
  const sections = new WeakMap();
  const options = () => ({ model: models.includes(settings.model) ? settings.model : undefined, effort: efforts.includes(settings.effort) ? settings.effort : undefined });
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text || '' });
  const button = (text) => Object.assign(el('button', text), { type: 'button' });

  function slidingOptions(list, items, current) {
    const highlight = el('div');
    highlight.className = 'ask-option-highlight';
    highlight.setAttribute('aria-hidden', 'true');
    list.prepend(highlight);
    const move = (item = current()) => {
      highlight.style.height = `${item.offsetHeight}px`;
      highlight.style.transform = `translateY(${item.offsetTop}px)`;
    };
    for (const item of items) item.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') move(item);
    });
    list.addEventListener('pointerleave', () => move());
    return move;
  }

  function animateTrack(canvas, track) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    let width = 0, height = 0, frame = 0, last = 0, phase = 0;
    const draw = (time) => {
      const ratio = Number(track.style.getPropertyValue('--effort-ratio')) || 0;
      if (!width || !height) return;
      if (time && last) phase += Math.min((time - last) / 1000, .05) * (.16 + ratio * .85) * (track.hasAttribute('data-dragging') ? 2 : 1);
      last = time;
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        for (let x = 0; x <= width + 4; x += 4) {
          const y = height * (.12 + i * .15) + Math.sin(x * .034 + phase + i * 1.8) * 5 + Math.sin(x * .079 - phase * .6 + i) * 2 - x * .035;
          if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.lineWidth = 2 + i % 3 * 2;
        ctx.strokeStyle = `rgb(255 255 255 / ${.06 + ratio * .025})`;
        ctx.stroke();
      }
      for (let i = 0; i < 64; i++) {
        const speed = .3 + i % 7 * .1;
        const x = (i * .618034 + phase * speed * .08) % 1 * width;
        const y = ((i * .754878 - phase * speed * .04) % 1 + 1) % 1 * height;
        ctx.fillStyle = `rgb(255 255 255 / ${Math.min(1, x / 55) * (.45 + Math.sin(phase * 2 + i * 1.9) * .25) * (.4 + ratio * .6)})`;
        ctx.beginPath();
        ctx.ellipse(x, y, (.35 + i % 5 * .13) * (1 + ratio * .5), .35, -.45, 0, 2 * Math.PI);
        ctx.fill();
      }
    };
    const tick = (time) => { draw(time); frame = requestAnimationFrame(tick); };
    const sync = () => {
      cancelAnimationFrame(frame);
      last = 0;
      draw(0);
      if (!reduced.matches && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const resize = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      const density = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * density));
      canvas.height = Math.max(1, Math.round(height * density));
      ctx.setTransform(density, 0, 0, density, 0, 0);
      draw(0);
    });
    resize.observe(canvas);
    reduced.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      reduced.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }

  for (const bar of document.querySelectorAll('.ask-tools')) {
    const row = bar.closest('.ask-row');
    const field = row.querySelector('textarea');
    const add = bar.querySelector('.ask-add');
    const permission = bar.querySelector('.ask-tools-left button:nth-child(2)');
    const model = bar.querySelector('.ask-model');
    const ring = button();
    ring.className = 'ask-pill ask-context';
    ring.setAttribute('aria-label', '上下文用量');
    ring.title = '上下文用量';
    bar.querySelector('.ask-context').replaceWith(ring);
    const panel = el('div');
    panel.className = 'ask-panel';
    panel.hidden = true;
    panel.id = 'ask-options';
    const inner = el('div');
    inner.className = 'ask-panel-inner';
    panel.append(inner);
    bar.append(panel);
    const files = [];
    const picker = el('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = '.txt,.md,.csv,.json,.log,text/plain';
    picker.hidden = true;
    const chips = el('div');
    chips.className = 'ask-files';
    chips.hidden = true;
    const status = el('small');
    status.setAttribute('role', 'status');
    row.insertBefore(chips, bar);
    row.append(picker);
    let trigger, shell, reveal, stopTrack;
    const cancelMotion = () => { shell?.cancel(); reveal?.cancel(); shell = reveal = null; delete panel.dataset.animating; };
    const box = (target, kind) => {
      const area = bar.getBoundingClientRect();
      const anchor = target.getBoundingClientRect();
      const zoom = area.width / bar.offsetWidth || 1;
      const size = Math.min({ permissions: 288, model: 264, context: 240 }[kind], area.width / zoom);
      const origin = kind === 'permissions' ? anchor.left : anchor.right - size * zoom;
      const left = clamp(origin, area.left, area.right - size * zoom);
      panel.style.setProperty('--panel-left', `${(left - area.left) / zoom}px`);
      panel.style.setProperty('--panel-bottom', `${(area.bottom - anchor.bottom) / zoom}px`);
      panel.style.setProperty('--panel-max-height', `${Math.max(24, (anchor.bottom - 16) / zoom - 2)}px`);
      panel.style.setProperty('--panel-content-width', `${Math.max(0, size - 2)}px`);
      return { width: kind === 'context' ? size : anchor.width / zoom, height: kind === 'context' ? panel.offsetHeight : anchor.height / zoom,
        x: kind === 'context' ? 0 : (anchor.left - left) / zoom, y: kind === 'context' ? 6 : 0, radius: 16 };
    };
    const finishClose = (target) => {
      panel.hidden = true;
      delete target.dataset.morphing;
      cancelMotion();
    };
    const close = (focus = false) => {
      if (!trigger) return;
      const target = trigger;
      trigger = null;
      target.setAttribute('aria-expanded', 'false');
      if (focus) target.focus({ preventScroll: true });
      panel.inert = true;
      stopTrack?.();
      stopTrack = null;
      if (reduced.matches) return finishClose(target);
      const rect = panel.getBoundingClientRect();
      const css = getComputedStyle(panel);
      const radius = parseFloat(css.borderTopLeftRadius);
      const isContext = panel.dataset.kind === 'context';
      cancelMotion();
      const compact = box(target, panel.dataset.kind);
      const end = panel.getBoundingClientRect();
      const zoom = end.width / panel.offsetWidth || 1;
      const from = { width: rect.width / zoom, height: rect.height / zoom, x: (rect.left - end.left) / zoom, y: (rect.bottom - end.bottom) / zoom, radius };
      panel.dataset.animating = '';
      const { frames, duration } = shellFrames(from, compact, false);
      shell = panel.animate(isContext ? [{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }] : frames, { duration: isContext ? 180 : duration, fill: 'both' });
      reveal = inner.animate([{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(5px)' }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
      shell.onfinish = () => finishClose(target);
    };
    const open = (target, kind, fill) => {
      if (trigger === target) return close();
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
      stopTrack?.();
      stopTrack = null;
      cancelMotion();
      bar.querySelectorAll('[data-morphing]').forEach((b) => { delete b.dataset.morphing; });
      trigger = target;
      target.setAttribute('aria-expanded', 'true');
      panel.dataset.kind = kind;
      inner.replaceChildren();
      const positionHighlight = fill();
      panel.hidden = false;
      panel.inert = false;
      inner.scrollTop = 0;
      const compact = box(target, kind);
      positionHighlight?.();
      if (!reduced.matches) {
        panel.dataset.animating = '';
        const { frames, duration } = shellFrames(compact, { width: panel.offsetWidth, height: panel.offsetHeight, x: 0, y: 0, radius: 16 }, true);
        shell = panel.animate(kind === 'context' ? [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }] : frames, { duration: kind === 'context' ? 240 : duration, fill: 'both' });
        if (kind !== 'context') {
          target.dataset.morphing = '';
          reveal = inner.animate([{ opacity: 0, filter: 'blur(5px)' }, { opacity: 1, filter: 'blur(0px)' }], { delay: 120, duration: 240, easing: 'ease-out', fill: 'backwards' });
        }
        shell.onfinish = cancelMotion;
      } else if (kind !== 'context') target.dataset.morphing = '';
      inner.querySelector('button, input')?.focus({ preventScroll: true });
    };
    window.addEventListener('resize', () => { if (trigger) { cancelMotion(); box(trigger, panel.dataset.kind); } });
    reduced.addEventListener('change', () => { if (trigger) { cancelMotion(); box(trigger, panel.dataset.kind); } else if (!panel.hidden) { panel.hidden = true; bar.querySelectorAll('[data-morphing]').forEach((b) => { delete b.dataset.morphing; }); cancelMotion(); } });
    for (const target of [permission, model, ring]) {
      target.disabled = false;
      target.removeAttribute('title');
      target.setAttribute('aria-controls', panel.id);
      target.setAttribute('aria-expanded', 'false');
    }
    const save = () => { try { localStorage.setItem(settingsKey, JSON.stringify(settings)); } catch { /* storage unavailable */ } };
    const update = () => {
      model.querySelector('strong').textContent = options().model || 'deepseek-chat';
      model.querySelector('.ask-effort').textContent = levels[efforts.indexOf(options().effort || 'medium')];
    };
    update();
    permission.addEventListener('click', () => open(permission, 'permissions', () => {
      const list = el('div');
      list.className = 'ask-permission-list';
      const notice = el('p');
      notice.setAttribute('role', 'status');
      notice.hidden = true;
      const items = permissions.map(([name, description], i) => {
        const item = button(name);
        const icon = el('span', ['♧', '♢', 'ⓘ'][i]);
        icon.className = 'ask-option-icon';
        icon.setAttribute('aria-hidden', 'true');
        item.prepend(icon);
        item.append(el('small', description));
        item.setAttribute('aria-pressed', String(i === 0));
        item.addEventListener('click', () => {
          if (i === 0) return close(true);
          notice.hidden = false;
          notice.textContent = '学习页固定使用受限权限，不能启用此模式。';
        });
        list.append(item);
        return item;
      });
      inner.append(list, notice);
      return slidingOptions(list, items, () => items[0]);
    }));
    model.addEventListener('click', () => open(model, 'model', () => {
      const list = el('div');
      list.className = 'ask-model-list';
      const selected = models.indexOf(options().model || models[0]);
      inner.append(el('h3', '模型'), list);
      const items = models.map((name) => {
        const item = button(name);
        item.setAttribute('aria-pressed', String((options().model || models[0]) === name));
        item.addEventListener('click', () => {
          settings.model = name;
          save();
          update();
          items.forEach((b) => b.setAttribute('aria-pressed', String(b === item)));
          slide(item);
        });
        list.append(item);
        return item;
      });
      const slide = slidingOptions(list, items, () => items[models.indexOf(options().model || models[0])]);
      inner.append(el('h3', '推理强度'));
      const track = el('div');
      track.className = 'ask-effort-track';
      const fill = el('div'), marks = el('div'), thumb = el('div');
      fill.className = 'ask-effort-fill';
      const canvas = el('canvas');
      fill.append(canvas);
      marks.className = 'ask-effort-marks';
      thumb.className = 'ask-effort-thumb';
      marks.append(...levels.map(() => el('i')));
      for (const part of [fill, marks, thumb]) part.setAttribute('aria-hidden', 'true');
      let committed = efforts.indexOf(options().effort || 'medium');
      let pointer;
      const slider = Object.assign(el('input'), { type: 'range', min: 0, max: 2, step: .001, value: committed });
      slider.setAttribute('aria-label', '推理强度');
      const scale = el('div');
      scale.className = 'ask-scale';
      const stops = levels.map((label, i) => {
        const stop = button(label);
        stop.addEventListener('click', () => commit(i));
        return stop;
      });
      const draw = (value) => {
        const nearest = Math.round(value);
        track.style.setProperty('--effort-ratio', value / 2);
        track.toggleAttribute('data-maximum', nearest === 2);
        slider.setAttribute('aria-valuetext', levels[nearest]);
        stops.forEach((stop, i) => stop.setAttribute('aria-pressed', String(i === nearest)));
      };
      const commit = (value) => {
        committed = clamp(Math.round(value), 0, 2);
        slider.value = committed;
        draw(committed);
        settings.effort = efforts[committed];
        save();
        update();
      };
      const deform = (velocity) => {
        const strength = Math.min(.46, Math.abs(velocity) * .17 + (velocity ? .045 : 0));
        const lean = Math.sign(velocity) * strength;
        track.style.setProperty('--effort-x', 1 + strength);
        track.style.setProperty('--effort-y', 1 - strength * .3);
        track.style.setProperty('--effort-offset', `${-lean * 9}px`);
        track.style.setProperty('--effort-skew', `${-lean * 12}deg`);
      };
      slider.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        pointer = { id: e.pointerId, x: e.clientX, time: e.timeStamp };
        track.dataset.dragging = '';
      });
      slider.addEventListener('pointermove', (e) => {
        if (pointer?.id !== e.pointerId || reduced.matches) return;
        deform((e.clientX - pointer.x) / Math.max(8, e.timeStamp - pointer.time));
        pointer.x = e.clientX;
        pointer.time = e.timeStamp;
      });
      const release = (cancelled) => {
        if (!pointer) return;
        pointer = null;
        delete track.dataset.dragging;
        deform(0);
        if (cancelled) { slider.value = committed; draw(committed); }
        else commit(Number(slider.value));
      };
      slider.addEventListener('pointerup', () => release(false));
      slider.addEventListener('pointercancel', () => release(true));
      slider.addEventListener('lostpointercapture', () => release(true));
      slider.addEventListener('input', () => pointer ? draw(Number(slider.value)) : commit(Number(slider.value)));
      slider.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[e.key];
        if (!step && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        commit(step ? committed + step : e.key === 'Home' ? 0 : 2);
      });
      track.append(fill, marks, thumb, slider);
      scale.append(...stops);
      inner.append(track, scale);
      draw(committed);
      stopTrack = animateTrack(canvas, track);
      return slide;
    }));
    ring.addEventListener('click', () => open(ring, 'context', () => {
      inner.append(el('h3', '上下文用量'), el('p', `草稿 ${[...field.value].length} 字 · 附件 ${files.length} 个`), el('p', '模型未提供实际上下文用量。'));
    }));
    const renderFiles = () => {
      chips.replaceChildren(...files.map((file, i) => {
        const remove = button(file.name + ' ×');
        remove.setAttribute('aria-label', '移除 ' + file.name);
        remove.addEventListener('click', () => { files.splice(i, 1); status.textContent = ''; renderFiles(); add.focus(); });
        return remove;
      }), status);
      chips.hidden = !files.length && !status.textContent;
    };
    add.disabled = false;
    add.title = '添加文件';
    add.addEventListener('click', () => { close(); picker.click(); });
    picker.addEventListener('change', async () => {
      const selected = [...picker.files];
      picker.value = '';
      status.textContent = '';
      for (const file of selected) {
        if (!/\.(txt|md|csv|json|log)$/i.test(file.name) || files.length >= 3 || file.size > 32000) {
          status.textContent = '最多添加 3 个文本文件，每个不超过 32 KB。';
          continue;
        }
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
          if (text.includes('\0')) throw new Error();
          if (files.length < 3) files.push({ name: file.name, text });
        } catch { status.textContent = '读不了这个文件，请选择 UTF-8 文本。'; }
      }
      renderFiles();
    });
    sections.set(field, { files, clear: (sent) => {
      for (const file of sent) {
        const i = files.indexOf(file);
        if (i >= 0) files.splice(i, 1);
      }
      status.textContent = '';
      renderFiles();
    } });
    document.addEventListener('click', (e) => { if (!bar.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); close(true); }
    });
  }
  window.vlComposer = {
    options,
    files: (field) => sections.get(field)?.files.slice() || [],
    clear: (field, sent) => sections.get(field)?.clear(sent),
    stash: (slug, data) => { try { sessionStorage.setItem(firstKey + slug, JSON.stringify(data)); } catch { /* storage unavailable */ } },
    take: (slug) => {
      try {
        const data = sessionStorage.getItem(firstKey + slug);
        sessionStorage.removeItem(firstKey + slug);
        return JSON.parse(data) || {};
      } catch { return {}; }
    },
  };
})();
