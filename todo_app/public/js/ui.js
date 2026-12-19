// 通用 UI 组件：提示、菜单、弹窗、日期选择器
import { icon } from './icons.js';
import { quadrantPriority, quadrantFor } from './quadrants.js';
import { esc, pad, startOfDay, addDays, addMonths, isSameDay, weekStartDate, WEEK_CN, fmtTime } from './util.js';

/* -------------------------------- Toast -------------------------------- */
export function toast(msg, ico = 'check', ms = 2200) {
  const root = document.getElementById('toast-root');
  const node = document.createElement('div');
  node.className = 'toast';
  node.innerHTML = `${icon(ico, 15)}<span>${esc(msg)}</span>`;
  root.appendChild(node);
  setTimeout(() => {
    node.classList.add('leaving');
    const exit = node.getAnimations().find((animation) => animation.animationName === 'toastOut' || animation.animationName === 'fadeOut');
    if (exit) exit.finished.then(() => node.remove(), () => node.remove());
    else node.remove();
  }, ms);
}

/* -------------------------------- 菜单 -------------------------------- */
let openMenuEl = null;
let openSubEl = null;
let menuTrigger = null;
let hoverTimer;
let closeTimer;
export function closeMenu() {
  clearTimeout(hoverTimer);
  clearTimeout(closeTimer);
  const restore = openMenuEl?.contains(document.activeElement) || openSubEl?.contains(document.activeElement);
  if (openSubEl) { openSubEl.remove(); openSubEl = null; }
  if (openMenuEl) {
    openMenuEl.remove();
    openMenuEl = null;
  }
  if (restore) menuTrigger?.focus({ preventScroll: true });
  menuTrigger = null;
}

export function menu(anchor, items, opts = {}) {
  closeMenu();
  const box = document.createElement('div');
  box.className = 'menu';
  const cascade = items.some(it => typeof it?.sub === 'function' || Array.isArray(it?.sub));
  const branches = new Map();
  let activeRow, origin, hovered;
  const activate = (row, click = false) => {
    clearTimeout(hoverTimer);
    if (activeRow === row && openSubEl) return;
    openSubEl?.remove();
    openSubEl = null;
    activeRow?.classList.remove('active');
    activeRow = row;
    row?.classList.add('active');
    const branch = branches.get(row);
    const list = typeof branch === 'function' ? branch(row) : branch;
    if (list?.length) {
      const child = subMenu(row.getBoundingClientRect(), list);
      child.onpointerenter = () => { clearTimeout(hoverTimer); clearTimeout(closeTimer); hovered = null; };
      child.onpointerleave = leave;
    } else if (click && branch) toast('暂无可选项', 'info');
  };
  const leave = (e) => {
    clearTimeout(hoverTimer);
    hovered = null;
    if (e.pointerType !== 'mouse' || box.contains(e.relatedTarget) || openSubEl?.contains(e.relatedTarget)) return;
    closeTimer = setTimeout(closeMenu, 360);
  };
  if (cascade) {
    box.classList.add('menu-cascade');
    box.onpointerleave = leave;
    box.onpointerenter = () => clearTimeout(closeTimer);
    box.onpointermove = (e) => {
      if (e.pointerType !== 'mouse') return;
      const row = e.target.closest('.menu-item');
      if (row === activeRow || !origin) origin = { x: e.clientX, y: e.clientY };
      if (row === hovered) return;
      hovered = row;
      clearTimeout(hoverTimer);
      if (row === activeRow) return;
      const rect = openSubEl?.getBoundingClientRect();
      const edge = rect && (rect.left > origin.x ? rect.left : rect.right);
      const ratio = edge == null ? 0 : (e.clientX - origin.x) / (edge - origin.x);
      const safe = ratio > 0 && ratio <= 1 &&
        e.clientY >= origin.y + (rect.top - 6 - origin.y) * ratio &&
        e.clientY <= origin.y + (rect.bottom + 6 - origin.y) * ratio;
      hoverTimer = setTimeout(() => activate(row), safe ? 1200 : branches.has(row) ? 220 : 0);
    };
  }
  if (opts.width) box.style.minWidth = opts.width + 'px';
  for (const it of items) {
    if (!it) continue;
    if (it.sep) {
      box.appendChild(Object.assign(document.createElement('div'), { className: 'menu-sep' }));
      continue;
    }
    if (it.label2) {
      const l = document.createElement('div');
      l.className = 'menu-label';
      l.textContent = it.label2;
      box.appendChild(l);
      continue;
    }
    if (it.icons) {
      const row = document.createElement('div');
      row.className = 'menu-icons';
      row.innerHTML = it.icons
        .map((b, i) => `<button class="${b.active ? 'on' : ''}${b.bg ? ' soft' : ''}" title="${esc(b.title || '')}"
          data-i="${i}" style="${b.color ? `color:${b.color}` : ''}">${icon(b.ico, b.size || 19, b.fill ? 'fill' : '')}</button>`)
        .join('');
      row.querySelectorAll('button').forEach((btn, i) =>
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeMenu();
          it.icons[i].run();
        })
      );
      box.appendChild(row);
      continue;
    }
    const row = document.createElement('button');
    row.className = 'menu-item' + (it.danger ? ' danger' : '');
    if (typeof it.sub === 'function' || Array.isArray(it.sub)) branches.set(row, it.sub);
    row.innerHTML = `${it.icon ? icon(it.icon, 16) : '<span style="width:16px"></span>'}<span>${esc(it.label)}</span>${
      it.checked
        ? `<span class="m-check">${icon('check', 15)}</span>`
        : `${it.hint ? `<span class="m-hint">${esc(it.hint)}</span>` : ''}${it.sub ? `<span class="m-arrow">${icon('chevronRight', 14)}</span>` : ''}`
    }`;
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      // 二级菜单：贴着右侧再开一层
      if (branches.has(row)) {
        origin = { x: e.clientX, y: e.clientY };
        activate(row, true);
        if (!e.detail) openSubEl?.querySelector('button')?.focus({ preventScroll: true });
        return;
      }
      if (it.sub === true) { it.onClick?.(row); return; }
      closeMenu();
      it.onClick && it.onClick();
    });
    box.appendChild(row);
  }
  document.body.appendChild(box);
  openMenuEl = box;
  menuTrigger = anchor instanceof HTMLElement ? anchor : null;

  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, top: anchor.y, bottom: anchor.y, right: anchor.x, width: 0, height: 0 };
  const bw = box.offsetWidth;
  const bh = box.offsetHeight;
  let left = opts.align === 'right' ? r.right - bw : r.left;
  let top = r.bottom + 4;
  if (opts.side === 'right') {
    left = r.right + 4;
    top = r.top;
  }
  if (left + bw > window.innerWidth - 8) left = window.innerWidth - bw - 8;
  if (left < 8) left = 8;
  if (top + bh > window.innerHeight - 8) top = Math.max(8, r.top - bh - 4);
  box.style.left = left + 'px';
  box.style.top = top + 'px';
  box.querySelector('button')?.focus({ preventScroll: true });
  return box;
}

/* 让旧页面里的原生 <select> 使用与菜单一致的深色/浅色主题展开层。 */
export function enhanceSelect(select) {
  if (!select || select.dataset.themed === '1' || !select.parentNode) return;
  select.dataset.themed = '1';
  const wrap = document.createElement('div');
  wrap.className = 'themed-select';
  if (select.style.width) wrap.style.width = select.style.width;
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'themed-select-trigger';
  trigger.setAttribute('aria-haspopup', 'menu');
  const label = select.id ? document.querySelector(`label[for="${select.id}"]`) : null;
  const aria = select.getAttribute('aria-label') || label?.textContent?.trim();
  if (aria) trigger.setAttribute('aria-label', aria);
  const value = document.createElement('span');
  value.className = 'themed-select-value';
  const chevron = document.createElement('span');
  chevron.className = 'themed-select-chevron';
  chevron.innerHTML = icon('chevronDown', 15);
  trigger.append(value, chevron);
  wrap.append(trigger);
  const sync = () => {
    value.textContent = select.selectedOptions[0]?.textContent || '';
  };
  trigger.addEventListener('click', () => {
    const items = Array.from(select.options).filter(option => !option.disabled).map(option => ({
      label: option.textContent || '',
      checked: option.value === select.value,
      onClick: () => {
        if (select.value === option.value) return;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      }
    }));
    menu(trigger, items, { width: Math.max(trigger.offsetWidth, 212) });
  });
  sync();
  select.classList.add('native-select-hidden');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.parentNode.insertBefore(wrap, select);
  if (label) label.addEventListener('click', (event) => {
    event.preventDefault();
    trigger.click();
  });
}

/* 二级菜单：独立一层，贴在被点击项的右侧 */
function subMenu(rect, items) {
  if (openSubEl) { openSubEl.remove(); openSubEl = null; }
  const box = document.createElement('div');
  box.className = 'menu';
  for (const it of items) {
    if (!it) continue;
    if (it.sep) {
      box.appendChild(Object.assign(document.createElement('div'), { className: 'menu-sep' }));
      continue;
    }
    const row = document.createElement('button');
    row.className = 'menu-item' + (it.danger ? ' danger' : '');
    row.innerHTML = `${it.icon ? icon(it.icon, 16) : '<span style="width:16px"></span>'}<span>${esc(it.label)}</span>${
      it.checked ? `<span class="m-check">${icon('check', 15)}</span>` : ''
    }`;
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAllMenus();
      it.onClick && it.onClick();
    });
    box.appendChild(row);
  }
  document.body.appendChild(box);
  openSubEl = box;
  const bw = box.offsetWidth;
  const bh = box.offsetHeight;
  let left = rect.right + 2;
  let top = rect.top - 5;
  if (left + bw > window.innerWidth - 8) left = rect.left - bw - 2;
  if (left < 8) left = 8;
  if (top + bh > window.innerHeight - 8) top = Math.max(8, window.innerHeight - bh - 8);
  box.style.left = left + 'px';
  box.style.top = top + 'px';
  return box;
}

function closeAllMenus() {
  if (openSubEl) { openSubEl.remove(); openSubEl = null; }
  closeMenu();
}

document.addEventListener('mousedown', (e) => {
  if (openSubEl && openSubEl.contains(e.target)) return;
  if (openMenuEl && !openMenuEl.contains(e.target)) closeMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openMenuEl) { closeMenu(); e.stopImmediatePropagation(); }
}, true);
window.addEventListener('resize', closeMenu);
document.addEventListener('scroll', e => {
  if (!openMenuEl?.contains(e.target) && !openSubEl?.contains(e.target)) closeMenu();
}, true);
// 供外部（如详情面板）在关闭前判断菜单归属
export function isMenuOpen() {
  return !!openMenuEl;
}

/* -------------------------------- 弹窗 -------------------------------- */
export function modal({ title, body, footer, width, onMount, className = '' }) {
  closeMenu();
  const overlay = document.getElementById('overlay');
  overlay.classList.remove('hidden');
  const root = document.getElementById('modal-root');
  const box = document.createElement('div');
  box.className = 'modal ' + className;
  if (width) box.style.width = width + 'px';
  box.innerHTML = `
    <div class="modal-head"><h2>${esc(title || '')}</h2>
      <button class="icon-btn" data-close>${icon('close', 17)}</button></div>
    <div class="modal-body">${body || ''}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}`;
  root.innerHTML = '';
  root.appendChild(box);

  const close = () => {
    box.remove();
    root.innerHTML = '';
    if (!root.children.length) overlay.classList.add('hidden');
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  box.querySelector('[data-close]').addEventListener('click', close);
  overlay.onmousedown = (e) => {
    if (e.target === overlay) close();
  };
  if (onMount) onMount(box, close);
  return { box, close };
}

export function confirmDialog({ title = '确认', message = '', okText = '确定', danger = false }) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      width: 400,
      body: `<div style="font-size:13px;color:var(--text-2);line-height:21px">${esc(message)}</div>`,
      footer: `<button class="btn" data-no>取消</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okText)}</button>`
    });
    m.box.querySelector('[data-no]').onclick = () => {
      m.close();
      resolve(false);
    };
    m.box.querySelector('[data-yes]').onclick = () => {
      m.close();
      resolve(true);
    };
  });
}

export function promptDialog({ title = '输入', value = '', placeholder = '', okText = '确定', danger = false }) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      width: 420,
      body: `<input class="input" id="pd-input" value="${esc(value)}" placeholder="${esc(placeholder)}" />`,
      footer: `<button class="btn" data-no>取消</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okText)}</button>`
    });
    const input = m.box.querySelector('#pd-input');
    input.focus();
    input.select();
    const done = (ok) => {
      const v = input.value.trim();
      m.close();
      resolve(ok ? v : null);
    };
    m.box.querySelector('[data-no]').onclick = () => done(false);
    m.box.querySelector('[data-yes]').onclick = () => done(true);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
    });
  });
}

/* ------------------------------ 日期选择器 ----------------------------- */
export function datePicker(anchor, opts = {}) {
  closeMenu();
  const value = opts.value ? new Date(opts.value) : null;
  const allDay = opts.allDay !== false;
  let view = startOfDay(value || new Date());
  view.setDate(1);
  let selDate = value ? startOfDay(value) : null;
  let hour = value ? value.getHours() : 9;
  let minute = value ? value.getMinutes() : 0;
  let isAllDay = value ? allDay : true;

  const box = document.createElement('div');
  box.className = 'menu';
  box.style.cssText = 'padding:0;width:284px;';
  document.body.appendChild(box);
  openMenuEl = box;
  menuTrigger = anchor;

  function render() {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const gridStart = weekStartDate(first, 1);
    const days = [];
    for (let i = 0; i < 42; i++) days.push(addDays(gridStart, i));
    const today = startOfDay();
    box.innerHTML = `
      <div style="padding:10px 12px 6px">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
          <button class="icon-btn" data-nav="-1" style="width:24px;height:24px">${icon('chevronLeft', 15)}</button>
          <div style="flex:1;text-align:center;font-size:13px;font-weight:600">${view.getFullYear()} 年 ${view.getMonth() + 1} 月</div>
          <button class="icon-btn" data-nav="1" style="width:24px;height:24px">${icon('chevronRight', 15)}</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);font-size:11px;color:var(--text-3);text-align:center;margin-bottom:2px">
          ${['一', '二', '三', '四', '五', '六', '日'].map((d) => `<span>${d}</span>`).join('')}
        </div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:1px">
          ${days
            .map((d) => {
              const other = d.getMonth() !== view.getMonth();
              const isToday = isSameDay(d, today);
              const sel = selDate && isSameDay(d, selDate);
              return `<button data-day="${d.getTime()}" style="height:28px;border-radius:6px;font-size:12px;
                color:${other ? 'var(--text-3)' : 'var(--text)'};
                background:${sel ? 'var(--accent)' : isToday ? 'var(--bg-active)' : 'transparent'};
                color:${sel ? '#fff' : other ? 'var(--text-3)' : 'var(--text)'};font-weight:${isToday ? 600 : 400}">${d.getDate()}</button>`;
            })
            .join('')}
        </div>
      </div>
      <div class="menu-sep"></div>
      <div style="display:flex;gap:4px;padding:6px 8px;flex-wrap:wrap">
        <button class="btn ghost" data-quick="0" style="height:26px;padding:0 8px;font-size:12px">今天</button>
        <button class="btn ghost" data-quick="1" style="height:26px;padding:0 8px;font-size:12px">明天</button>
        <button class="btn ghost" data-quick="2" style="height:26px;padding:0 8px;font-size:12px">后天</button>
        <button class="btn ghost" data-quick="7" style="height:26px;padding:0 8px;font-size:12px">下周</button>
      </div>
      <div class="menu-sep"></div>
      <div style="display:flex;align-items:center;gap:6px;padding:6px 8px 10px">
        <div class="switch ${isAllDay ? 'on' : ''}" data-toggle-allday style="cursor:pointer"></div>
        <span style="font-size:12px;color:var(--text-2)">全天</span>
        <span style="flex:1"></span>
        ${
          isAllDay
            ? ''
            : `<input class="input" data-h style="width:42px;height:26px;text-align:center;padding:0" value="${pad(hour)}" maxlength="2" />
               <span style="color:var(--text-3)">:</span>
               <input class="input" data-m style="width:42px;height:26px;text-align:center;padding:0" value="${pad(minute)}" maxlength="2" />`
        }
        <button class="btn primary" data-ok style="height:28px;padding:0 12px;font-size:12px">确定</button>
        ${value ? `<button class="icon-btn" data-clear title="清除日期">${icon('trash', 15)}</button>` : ''}
      </div>`;
    bind();
  }

  function bind() {
    box.querySelectorAll('[data-nav]').forEach((b) =>
      b.addEventListener('click', () => {
        view = addMonths(view, +b.dataset.nav);
        render();
      })
    );
    box.querySelectorAll('[data-day]').forEach((b) =>
      b.addEventListener('click', () => {
        selDate = new Date(+b.dataset.day);
        if (selDate.getMonth() !== view.getMonth()) view = new Date(selDate.getFullYear(), selDate.getMonth(), 1);
        render();
      })
    );
    box.querySelectorAll('[data-quick]').forEach((b) =>
      b.addEventListener('click', () => {
        selDate = addDays(startOfDay(), +b.dataset.quick);
        view = new Date(selDate.getFullYear(), selDate.getMonth(), 1);
        render();
      })
    );
    const tg = box.querySelector('[data-toggle-allday]');
    if (tg)
      tg.addEventListener('click', () => {
        isAllDay = !isAllDay;
        if (isAllDay) {
          hour = 0;
          minute = 0;
        }
        render();
      });
    const hi = box.querySelector('[data-h]');
    const mi = box.querySelector('[data-m]');
    if (hi) hi.addEventListener('input', () => (hour = Math.min(23, Math.max(0, parseInt(hi.value, 10) || 0))));
    if (mi) mi.addEventListener('input', () => (minute = Math.min(59, Math.max(0, parseInt(mi.value, 10) || 0))));
    box.querySelector('[data-ok]').addEventListener('click', () => {
      if (!selDate) selDate = startOfDay();
      const d = new Date(selDate);
      if (isAllDay) d.setHours(0, 0, 0, 0);
      else d.setHours(hour, minute, 0, 0);
      closeMenu();
      opts.onPick && opts.onPick(d.getTime(), isAllDay);
    });
    const clr = box.querySelector('[data-clear]');
    if (clr)
      clr.addEventListener('click', () => {
        closeMenu();
        opts.onPick && opts.onPick(null, true);
      });
  }

  render();

  const r = anchor.getBoundingClientRect();
  const bw = box.offsetWidth;
  const bh = box.offsetHeight;
  let left = r.left;
  let top = r.bottom + 4;
  if (left + bw > window.innerWidth - 8) left = window.innerWidth - bw - 8;
  if (top + bh > window.innerHeight - 8) top = Math.max(8, r.top - bh - 4);
  box.style.left = left + 'px';
  box.style.top = top + 'px';
  box.querySelector('[data-day]')?.focus({ preventScroll: true });
  return box;
}

/* ------------------------------ 小工具 ------------------------------ */
export function dueChipHtml(task) {
  if (!task.dueDate) return '';
  const d = new Date(task.dueDate);
  const today = startOfDay();
  const diff = Math.round((startOfDay(d) - today) / 86400000);
  let cls = 'date';
  if (diff < 0) cls += ' overdue';
  else if (diff === 0) cls += ' today';
  else if (diff === 1) cls += ' tomorrow';
  const label = task.allDay ? fmtDateShort(d, diff) : `${fmtDateShort(d, diff)} ${fmtTime(d)}`;
  return `<span class="meta-chip ${cls}">${icon('clock', 12)}${esc(label)}</span>`;
}

function fmtDateShort(d, diff) {
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  if (diff === -1) return '昨天';
  if (diff > 2 && diff < 7) return '周' + WEEK_CN[d.getDay()];
  if (diff < -1 && diff > -7) return '周' + WEEK_CN[d.getDay()];
  if (d.getFullYear() === new Date().getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function prioHtml(p) {
  const priority = quadrantPriority(p);
  return `<span class="prio-flag p${priority}" title="${quadrantFor(priority).title}">${icon(`priority-${priority}`, 13)}</span>`;
}
