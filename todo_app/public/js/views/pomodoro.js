// 番茄专注：番茄计时 / 正计时 + 右侧概览与专注记录
import { icon } from '../icons.js';
import { S } from '../store.js';
import { esc, pad, dayKey, isSameDay, fmtTime, beep, hexToRgba } from '../util.js';
import { menu, toast, confirmDialog } from '../ui.js';

const LS_KEY = 'dida.pomo.v3';
const CIRC = 2 * Math.PI * 142;

const P = {
  kind: 'pomodoro', // pomodoro | stopwatch
  running: false,
  remaining: 0,
  elapsed: 0,
  startedAt: null,
  total: 0,
  taskId: null,
  habitId: null,
  note: '',
  tick: null
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (!raw) return;
    Object.assign(P, {
      kind: raw.kind || 'pomodoro',
      taskId: raw.taskId || null,
      habitId: raw.habitId || null,
      total: raw.total || 0,
      note: raw.note || ''
    });
    if (raw.running && raw.startedAt) {
      const passed = Math.floor((Date.now() - raw.startedAt) / 1000);
      if (P.kind === 'pomodoro') {
        const left = (raw.total || 0) - passed;
        if (left > 0) {
          P.running = true;
          P.startedAt = raw.startedAt;
          P.remaining = left;
        } else {
          P.running = false;
          P.remaining = 0;
        }
      } else {
        P.running = true;
        P.startedAt = raw.startedAt;
        P.elapsed = passed;
      }
    } else {
      P.remaining = raw.remaining || 0;
      P.elapsed = raw.elapsed || 0;
    }
  } catch (_) {}
}
function save() {
  try {
    localStorage.setItem(
      LS_KEY,
      JSON.stringify({
        kind: P.kind,
        remaining: P.remaining,
        elapsed: P.elapsed,
        running: P.running,
        startedAt: P.startedAt,
        total: P.total,
        taskId: P.taskId,
        habitId: P.habitId,
        note: P.note
      })
    );
  } catch (_) {}
}
function focusSeconds() {
  const c = S.settings.pomo;
  return (c.focus || 25) * 60;
}

/* 绑定面板：任务 / 习惯 两个 tab + 搜索 */
function bindPanel(anchor, ctx) {
  const box = document.createElement('div');
  box.className = 'menu bind-panel';
  box.style.cssText = 'padding:0;width:300px';
  let tab = 'task';
  let q = '';

  const rowTask = (t) => `<div class="bind-row${t.id === P.taskId ? ' on' : ''}" data-t="${t.id}">
      <span class="bd-radio"></span>
      <span class="bd-emoji">${emojiOf(S.project(t.projectId))}</span>
      <span class="bd-name">${esc(t.title)}</span>
      <span class="bd-date ${t.dueDate && t.dueDate < startOfToday() ? 'late' : ''}">${t.dueDate ? dateShort(t.dueDate) : ''}</span>
    </div>`;
  const rowHabit = (h) => `<div class="bind-row${h.id === P.habitId ? ' on' : ''}" data-h="${h.id}">
      <span class="bd-radio"></span>
      <span class="bd-dot" style="background:${h.color || '#4772fa'}"></span>
      <span class="bd-name">${esc(h.name)}</span>
      <span class="bd-date">${h.icon || ''}</span>
    </div>`;

  const paint = () => {
    const today = S.todayTasks();
    const overdue = S.tasksAll().filter((t) => t.status !== 2 && t.dueDate && t.dueDate < startOfToday());
    const habits = (S.state.habits || []).filter((h) => !h.archived);
    const filt = (arr) => (q ? arr.filter((t) => String(t.title || t.name || '').toLowerCase().includes(q.toLowerCase())) : arr);

    box.innerHTML = `<div class="bind-tabs">
        <button data-tab="task" class="${tab === 'task' ? 'on' : ''}">任务</button>
        <button data-tab="habit" class="${tab === 'habit' ? 'on' : ''}">习惯</button>
      </div>
      <div class="bind-search">${icon('search', 15)}<input placeholder="搜索" value="${esc(q)}" /></div>
      <div class="bind-list">
        ${
          tab === 'task'
            ? `${
                filt(overdue).length
                  ? `<div class="bind-sub">已过期</div>${filt(overdue).map(rowTask).join('')}`
                  : ''
              }
              <div class="bind-group"><span class="bg-head">${icon('chevronDown', 13)}今天</span></div>
              ${filt(today).length ? filt(today).map(rowTask).join('') : `<div class="bind-empty">今天没有任务</div>`}`
            : habits.length
              ? `<div class="bind-sub">今日习惯</div>${filt(habits).map(rowHabit).join('')}`
              : `<div class="bind-empty">还没有习惯</div>`
        }
      </div>`;

    box.querySelectorAll('[data-tab]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        tab = b.dataset.tab;
        paint();
      })
    );
    const inp = box.querySelector('input');
    inp.addEventListener('input', () => {
      q = inp.value;
      paint();
      box.querySelector('input').focus();
    });
    box.querySelectorAll('[data-t]').forEach((r) =>
      r.addEventListener('click', (e) => {
        e.stopPropagation();
        P.taskId = r.dataset.t;
        P.habitId = null;
        save();
        box.remove();
        ctx.refreshList();
      })
    );
    box.querySelectorAll('[data-h]').forEach((r) =>
      r.addEventListener('click', (e) => {
        e.stopPropagation();
        P.habitId = r.dataset.h;
        P.taskId = null;
        save();
        box.remove();
        ctx.refreshList();
      })
    );
  };

  paint();
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(r.left - 268, window.innerWidth - 310)) + 'px';
  box.style.top = r.bottom + 6 + 'px';
  setTimeout(() => box.querySelector('input')?.focus(), 0);
  const close = (e) => {
    if (!box.contains(e.target)) {
      box.remove();
      document.removeEventListener('mousedown', close);
    }
  };
  setTimeout(() => document.addEventListener('mousedown', close), 0);
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function emojiOf(proj) {
  const m = String((proj && proj.name) || '').match(/^(\p{Extended_Pictographic}[\uFE0F]?)/u);
  return m ? m[1] : '';
}
function dateShort(ts) {
  const d = new Date(ts);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
  if (diff === 0) return '今天';
  if (diff === -1) return '昨天';
  if (diff === 1) return '明天';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/* 单条专注记录的详情弹窗 */
function recordPopover(anchor, rec) {
  const t = rec.taskId ? S.task(rec.taskId) : null;
  const h = rec.habitId ? (S.state.habits || []).find((x) => x.id === rec.habitId) : null;
  const name = t ? t.title : h ? h.name : '未绑定任务';
  const box = document.createElement('div');
  box.className = 'menu pomo-rec';
  box.innerHTML = `<div class="pr-head">
      <span class="pr-check">${icon('check', 11)}</span>
      <span class="pr-name">${esc(name)}</span>
      <span class="spacer"></span>
      <a class="pr-eye" href="#">${icon('eye', 15)}</a>
    </div>
    <div class="pr-row">${icon('clock', 14)}<span>${esc(fmtFull(rec.startTime))} - ${esc(fmtTime(rec.endTime || rec.startTime))}</span></div>
    <div class="pr-row">${icon('timer', 14)}<span>${fmtDur(rec.duration * 60)}</span></div>
    <textarea class="pr-note" placeholder="记录你的想法…">${esc(rec.note || '')}</textarea>
    <div class="pr-foot"><button class="icon-btn" data-del>${icon('trash', 15)}</button></div>`;
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(r.left - 300, window.innerWidth - 320)) + 'px';
  box.style.top = Math.min(r.top, window.innerHeight - 300) + 'px';
  box.querySelector('[data-del]').onclick = () => {
    S.state.pomodoros = S.state.pomodoros.filter((p) => p.id !== rec.id);
    S.touch();
    box.remove();
    document.dispatchEvent(new CustomEvent('dida:refresh'));
  };
  const note = box.querySelector('.pr-note');
  note.addEventListener('input', () => {
    rec.note = note.value;
    S.touch();
  });
  return box;
}

function fmtFull(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtDur(sec) {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}`;
}

export function renderPomodoro(container, ctx) {
  if (!P.total && P.kind === 'pomodoro') P.total = focusSeconds();
  if (!P.remaining && P.kind === 'pomodoro') P.remaining = P.total;

  const c = S.settings.pomo;
  const recs = (S.state.pomodoros || []).filter((p) => p.type === 'focus' || !p.type);
  const todayRecs = recs.filter((p) => isSameDay(p.startTime, new Date()));
  const todayMin = todayRecs.reduce((n, p) => n + (p.duration || 0), 0);
  const allMin = recs.reduce((n, p) => n + (p.duration || 0), 0);

  const task = P.taskId ? S.task(P.taskId) : null;
  const habit = P.habitId ? (S.state.habits || []).find((h) => h.id === P.habitId) : null;
  const boundName = task ? task.title : habit ? habit.name : '';

  const secs = P.kind === 'pomodoro' ? P.remaining : P.elapsed;
  const timeText = `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`;
  const prog = P.kind === 'pomodoro' && P.total ? 1 - P.remaining / P.total : 0;

  /* 右侧按日期分组的记录 */
  const byDate = new Map();
  for (const r of recs.slice().sort((a, b) => b.startTime - a.startTime)) {
    const k = dayKey(r.startTime);
    if (!byDate.has(k)) byDate.set(k, []);
    byDate.get(k).push(r);
  }

  container.innerHTML = `<div class="pomo-wrap2">
    <div class="pomo-l">
      <div class="pomo-lhead">
        <div class="pomo-kinds">
          <button data-kind="pomodoro" class="${P.kind === 'pomodoro' ? 'on' : ''}">番茄计时</button>
          <button data-kind="stopwatch" class="${P.kind === 'stopwatch' ? 'on' : ''}">正计时</button>
        </div>
        <span class="spacer"></span>
        <button class="icon-btn" data-immersive title="沉浸模式">${icon('expand', 17)}</button>
        <button class="icon-btn" data-bind title="绑定任务或习惯">${icon('plus', 18)}</button>
        <button class="icon-btn" data-act="more" title="更多">${icon('more', 18)}</button>
      </div>
      <button class="pomo-bound-line" data-bind>
        ${boundName ? `${emojiOf(S.project(task && task.projectId)) || '🍅'} <span>${esc(boundName)}</span>` : '专注'}
        ${icon('chevronRight', 13)}
      </button>
      <div class="pomo-center">
        <div class="pomo-ring2">
          <svg width="340" height="340" viewBox="0 0 340 340">
            <circle cx="170" cy="170" r="166" fill="none" stroke="var(--border)" stroke-width="1"/>
            ${
              P.kind === 'stopwatch' && P.running
                ? `<circle class="prog2" cx="170" cy="170" r="166" fill="none" stroke="var(--accent)" stroke-width="1.6"
                     stroke-linecap="round" stroke-dasharray="2 6" transform="rotate(-90 170 170)"/>`
                : `<circle class="prog2" cx="170" cy="170" r="166" fill="none" stroke="var(--accent)" stroke-width="1.6"
                     stroke-linecap="round" stroke-dasharray="${2 * Math.PI * 166}" stroke-dashoffset="${2 * Math.PI * 166 * (1 - prog)}"
                     transform="rotate(-90 170 170)"/>`
            }
          </svg>
          <div class="pomo-time2"><div class="t" data-pomo-time>${timeText}</div></div>
        </div>
        <button class="pomo-btn2 ${P.running ? 'running' : ''}" data-act="toggle">${P.running ? '暂停' : '开始'}</button>
      </div>
    </div>

    <aside class="pomo-r">
      <div class="pomo-rhead">
        <span class="pr-title">概览</span>
      </div>
      <div class="pomo-stat-grid">
        <div class="stat-cell"><div class="k">今日番茄</div><div class="v">${todayRecs.length}</div></div>
        <div class="stat-cell"><div class="k">今日专注时长</div><div class="v">${todayMin}<small> m</small></div></div>
        <div class="stat-cell"><div class="k">总番茄</div><div class="v">${recs.length}</div></div>
        <div class="stat-cell"><div class="k">总专注时长</div><div class="v">${allMin}<small> m</small></div></div>
      </div>

      <div class="pomo-rechead">
        <span class="pr-title">专注记录</span>
        <span class="spacer"></span>
        <button class="icon-btn" data-recadd title="补记">${icon('plus', 16)}</button>
        <button class="icon-btn" data-recmore title="更多">${icon('more', 16)}</button>
      </div>
      <div class="pomo-rec-list">
        ${
          byDate.size
            ? Array.from(byDate.entries())
                .map(
                  ([k, list]) => `<div class="rec-day">
                    <div class="rec-dh">${esc(dayTitle(k))}</div>
                    ${list
                      .map((r) => {
                        const t = r.taskId ? S.task(r.taskId) : null;
                        const h = r.habitId ? (S.state.habits || []).find((x) => x.id === r.habitId) : null;
                        const nm = t ? t.title : h ? h.name : '未绑定任务';
                        return `<div class="rec-item" data-rec="${r.id}">
                          <div class="rec-l">
                            <span class="rec-check">${icon('check', 9)}</span>
                            <span class="rec-ico">${emojiOf(S.project(t && t.projectId)) || '🍅'}</span>
                            <span class="rec-name">${esc(nm)}</span>
                          </div>
                          <div class="rec-ll">
                            <span class="rec-time" title="${esc(fmtFull(r.startTime))}">${fmtTime(r.startTime)} - ${fmtTime(r.endTime || r.startTime + (r.duration || 0) * 60000)}</span>
                            <span class="rec-dur">${fmtDur((r.duration || 0) * 60)}</span>
                          </div>
                        </div>`;
                      })
                      .join('')}
                  </div>`
                )
                .join('')
            : `<div class="rec-empty">还没有专注记录</div>`
        }
      </div>
    </aside>
  </div>`;

  const refresh = () => ctx.refreshList();
  document.addEventListener('dida:refresh', refresh, { once: true });

  container.querySelectorAll('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      P.kind = b.dataset.kind;
      P.running = false;
      P.startedAt = null;
      if (P.kind === 'pomodoro') {
        P.total = focusSeconds();
        P.remaining = P.total;
      } else {
        P.elapsed = 0;
      }
      save();
      ctx.refreshList();
    })
  );

  container.querySelectorAll('[data-bind]').forEach((b) => b.addEventListener('click', (e) => bindPanel(e.currentTarget, ctx)));

  container.querySelector('[data-act="more"]').addEventListener('click', (e) =>
    menu(
      e.currentTarget,
      [
        { label: '专注设置', icon: 'settings', onClick: () => ctx.openSettings && ctx.openSettings() },
        {
          label: '重置计时',
          icon: 'reset',
          onClick: () => {
            P.running = false;
            P.startedAt = null;
            P.total = focusSeconds();
            P.remaining = P.total;
            P.elapsed = 0;
            save();
            ctx.refreshList();
          }
        },
        { label: '结束并记录', icon: 'check', onClick: () => finish(ctx, false) }
      ],
      { align: 'right' }
    )
  );

  container.querySelector('[data-recadd]').addEventListener('click', async () => {
    const minutes = 25;
    S.addPomodoro({
      duration: minutes,
      type: 'focus',
      taskId: P.taskId,
      habitId: P.habitId || null,
      projectId: P.taskId ? (S.task(P.taskId) || {}).projectId : null,
      note: ''
    });
    toast(`已补记 ${minutes} 分钟专注`);
    ctx.refreshList();
  });
  container.querySelector('[data-recmore]').addEventListener('click', (e) =>
    menu(
      e.currentTarget,
      [
        {
          label: '清空全部记录',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            if (await confirmDialog({ title: '清空专注记录', message: '将删除所有专注记录，确定吗？', danger: true, okText: '清空' })) {
              S.state.pomodoros = [];
              S.touch();
              ctx.refreshList();
            }
          }
        }
      ],
      { align: 'right' }
    )
  );

  container.querySelectorAll('[data-rec]').forEach((row) =>
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      const rec = recs.find((r) => r.id === row.dataset.rec);
      if (rec) recordPopover(row, rec);
    })
  );

  container.querySelector('[data-act="toggle"]').addEventListener('click', () => toggleRun(ctx));

  container.querySelector('[data-immersive]').addEventListener('click', () => openImmersive(ctx));

  startTicker(ctx);
}

function toggleRun(ctx) {
  if (P.running) {
    P.running = false;
    P.startedAt = null;
  } else {
    if (P.kind === 'pomodoro' && P.remaining <= 0) P.remaining = P.total;
    P.running = true;
    P.startedAt = Date.now();
  }
  save();
  immSync();
  ctx.refreshList();
}

/* ------------------------------ 沉浸模式（翻页时钟） ------------------------------ */
let immEl = null;

function immSync() {
  if (!immEl) return;
  const btn = immEl.querySelector('[data-imm-toggle]');
  if (btn) btn.textContent = P.running ? '暂停' : P.kind === 'pomodoro' && P.remaining <= 0 ? '再来一轮' : '开始';
  const hint = immEl.querySelector('[data-imm-hint]');
  if (hint) hint.textContent = immHint();
}

function immHint() {
  const task = P.taskId ? S.task(P.taskId) : null;
  const habit = P.habitId ? (S.state.habits || []).find((h) => h.id === P.habitId) : null;
  const name = task ? task.title : habit ? habit.name : '';
  const kind = P.kind === 'pomodoro' ? '番茄计时' : '正计时';
  if (!P.running) return name ? `${kind} · ${name}` : `${kind} · 按开始进入专注`;
  return name ? `专注中 · ${name}` : '专注中';
}

export function closeImmersive() {
  if (!immEl) return;
  const el = immEl;
  immEl = null;
  el.classList.remove('in');
  document.removeEventListener('keydown', immKey);
  setTimeout(() => el.remove(), 220);
}

function immKey(e) {
  if (e.key === 'Escape') closeImmersive();
  if (e.code === 'Space' && e.target === document.body) {
    e.preventDefault();
    document.querySelector('[data-imm-toggle]')?.click();
  }
}

/* 一张卡片：整块背景 + 居中数字 + 中线 + 下半区压暗（见 CSS） */
function flipCardHtml(id) {
  return `<div class="flip-card">
      <span data-flip="${id}">00</span>
      <i class="flip-line"></i>
    </div>`;
}

function openImmersive(ctx) {
  if (immEl) return;
  const secs = P.kind === 'pomodoro' ? P.remaining : P.elapsed;

  immEl = document.createElement('div');
  immEl.className = 'pomo-imm';
  immEl.innerHTML = `<button class="imm-exit" data-imm-exit title="退出（Esc）">${icon('close', 18)}</button>
    <div class="imm-stage">
      <div class="imm-clock">
        ${flipCardHtml('m')}
        ${flipCardHtml('s')}
      </div>
      <p class="imm-hint" data-imm-hint>${esc(immHint())}</p>
      <div class="imm-acts">
        <button class="imm-btn primary" data-imm-toggle>${P.running ? '暂停' : '开始'}</button>
        <button class="imm-btn" data-imm-reset>重置</button>
        <button class="imm-btn" data-imm-done>结束并记录</button>
      </div>
    </div>`;

  document.body.appendChild(immEl);
  requestAnimationFrame(() => immEl && immEl.classList.add('in'));

  immEl.querySelector('[data-imm-exit]').addEventListener('click', closeImmersive);
  immEl.querySelector('[data-imm-toggle]').addEventListener('click', () => toggleRun(ctx));
  immEl.querySelector('[data-imm-reset]').addEventListener('click', () => {
    P.running = false;
    P.startedAt = null;
    P.total = focusSeconds();
    P.remaining = P.total;
    P.elapsed = 0;
    save();
    paintTime(P.kind === 'pomodoro' ? P.remaining : P.elapsed);
    immSync();
    ctx.refreshList();
  });
  immEl.querySelector('[data-imm-done]').addEventListener('click', () => finish(ctx, false));
  document.addEventListener('keydown', immKey);

  paintTime(secs, true);
}

function dayTitle(k) {
  const d = new Date(k + 'T00:00:00');
  if (isSameDay(d, new Date())) return '今天';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function startTicker(ctx) {
  if (P.tick) clearInterval(P.tick);
  P.tick = setInterval(() => {
    if (!P.running) return;
    const passed = Math.floor((Date.now() - P.startedAt) / 1000);
    if (P.kind === 'pomodoro') {
      const left = Math.max(0, P.total - passed);
      if (left === P.remaining) return;
      P.remaining = left;
      paintTime(left);
      if (left <= 0) finish(ctx, false);
    } else {
      if (passed === P.elapsed) return;
      P.elapsed = passed;
      paintTime(passed);
    }
  }, 500);
}

function paintTime(secs) {
  const text = `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`;
  document.querySelectorAll('[data-pomo-time]').forEach((n) => {
    n.textContent = text;
  });

  // 沉浸模式的翻页卡片：分钟/秒各两位
  const mm = pad(Math.floor(secs / 60));
  const ss = pad(secs % 60);
  for (const [id, val] of [['m', mm], ['s', ss]]) {
    const node = document.querySelector(`[data-flip="${id}"]`);
    if (!node || node.textContent === val) continue;
    node.textContent = val;
    const card = node.closest('.flip-card');
    if (card) {
      card.classList.remove('flip');
      void card.offsetWidth;
      card.classList.add('flip');
    }
  }

  const ring = document.querySelector('[data-imm-ring]');
  if (ring && P.kind === 'pomodoro') {
    const r = Number(ring.getAttribute('r')) || 210;
    const circ = 2 * Math.PI * r;
    const prog = P.total ? Math.min(1, Math.max(0, 1 - secs / P.total)) : 0;
    ring.style.strokeDasharray = String(circ);
    ring.style.strokeDashoffset = String(circ * (1 - prog));
  }
}

function finish(ctx, skipped) {
  const wasFocus = P.kind === 'pomodoro';
  const seconds = wasFocus ? P.total : P.elapsed;
  closeImmersive();
  P.running = false;
  P.startedAt = null;
  if (!skipped && seconds >= 60) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    S.addPomodoro({
      duration: minutes,
      type: 'focus',
      taskId: P.taskId,
      habitId: P.habitId || null,
      projectId: P.taskId ? (S.task(P.taskId) || {}).projectId : null,
      note: P.note || ''
    });
    if (S.settings.pomo.sound !== false) beep('done');
    if (window.Notification && Notification.permission === 'granted') {
      new Notification('专注完成', { body: `已记录 ${minutes} 分钟专注，休息一下吧`, silent: true });
    }
    toast(`已记录 ${minutes} 分钟专注`);
  }
  P.total = focusSeconds();
  P.remaining = P.total;
  P.elapsed = 0;
  P.note = '';
  save();
  ctx.refreshList();
}

/* 从任务右键菜单「开始专注」进入：绑定任务并开始计时 */
export function startFocusOn(taskId, minutes) {
  load();
  P.taskId = taskId;
  P.habitId = null;
  P.kind = minutes > 0 ? 'pomodoro' : 'stopwatch';
  P.running = true;
  P.startedAt = Date.now();
  P.note = '';
  if (P.kind === 'pomodoro') {
    P.total = minutes * 60;
    P.remaining = P.total;
  } else {
    P.total = 0;
    P.elapsed = 0;
  }
  save();
  toast(minutes > 0 ? `开始专注 ${minutes} 分钟` : '开始正计时', 'play');
}

export function pomoIsRunning() {
  load();
  return P.running;
}
