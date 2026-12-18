import { S } from '../store.js';
import { esc, dayKey, startOfDay, addDays, fmtTime, fmtFullDate, WEEK_CN } from '../util.js';
import { icon } from '../icons.js';

let cursor = startOfDay();
let agenda = false;

function monthHtml(days) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const gridStart = addDays(first, -offset);
  const today = startOfDay().getTime();

  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = addDays(gridStart, index);
    const currentMonth = date.getMonth() === month;
    const featured = (days.get(dayKey(date)) || []).sort((a, b) => a.status - b.status);
    const shown = featured.slice(0, 3);
    return `<div class="cal-cell${currentMonth ? '' : ' other'}${date.getTime() === today ? ' today' : ''}" data-date="${+date}">
      <button class="cal-day" aria-label="${fmtFullDate(date)}">${date.getDate()}</button>
      <div class="cal-events">
        ${shown.map((task) => `<button class="cal-event${task.status === 2 ? ' done' : ''}" data-task="${esc(task.id)}">
          <span class="cal-event-title">${esc(task.title)}</span>
        </button>`).join('')}
        ${featured.length > shown.length ? `<button class="cal-more">还有 ${featured.length - shown.length} 项</button>` : ''}
      </div>
    </div>`;
  }).join('');

  return `<div class="cal-month">
      <div class="cal-week">${['一', '二', '三', '四', '五', '六', '日'].map((day) => `<span>周${day}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
    </div>`;
}

function agendaHtml(days, next) {
  const today = dayKey(new Date());
  const sections = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(cursor, index);
    const key = dayKey(date);
    const tasks = days.get(key) || [];
    if (index && !tasks.length) return '';
    return `<section class="ag-day">
      <div class="ag-date${key === today ? ' today' : ''}">
        <b>${date.getDate()}</b><span>${date.getMonth() + 1}月 ${key === today ? '今天' : '周' + WEEK_CN[date.getDay()]}</span>
      </div>
      <div class="ag-list">${tasks.map(t => `<button class="ag-row${t.status === 2 ? ' done' : ''}" data-task="${esc(t.id)}">
        <span class="ag-time">${t.allDay ? '全天' : fmtTime(t.dueDate)}</span>
        <span class="ag-bar"><span class="ag-t">${esc(t.title)}</span>${t.status === 2 ? icon('check', 15) : ''}</span>
      </button>`).join('') || '<span class="ag-empty">暂无安排</span>'}</div>
    </section>`;
  });
  return `<div class="agenda">${sections.join('')}
    ${next ? `<button class="ch-btn ag-next" data-date="${+next}">下次安排：${fmtFullDate(next)}${icon('chevronRight', 15)}</button>` : ''}
  </div>`;
}

export function renderCalendar(container, ctx) {
  const tasks = S.rootTasks(true).filter(t => t.dueDate && !t.abandoned)
    .sort((a, b) => a.dueDate - b.dueDate || a.status - b.status);
  const days = new Map();
  for (const task of tasks) {
    const key = dayKey(task.dueDate);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(task);
  }
  const end = addDays(cursor, 7);
  const upcoming = agenda && tasks.find(t => t.dueDate >= cursor);
  const next = upcoming && upcoming.dueDate >= end ? startOfDay(upcoming.dueDate) : null;
  const short = d => `${d.getMonth() + 1}/${d.getDate()}`;
  const title = agenda ? `${cursor.getFullYear()}年 ${short(cursor)} – ${short(addDays(cursor, 6))}`
    : `${cursor.getFullYear()} 年 ${cursor.getMonth() + 1} 月`;
  container.innerHTML = `<div class="cal-wrap2">
    <div class="cal-head2">
      <button class="ch-prev" data-nav="-1" title="${agenda ? '前 7 天' : '上个月'}">${icon('chevronLeft', 16)}</button>
      <div class="ch-title">${title}</div>
      <button class="ch-prev" data-nav="1" title="${agenda ? '后 7 天' : '下个月'}">${icon('chevronRight', 16)}</button>
      <button class="ch-btn" data-today>今天</button>
      <span class="spacer"></span>
      <div class="cal-switch">
        <button data-mode="month" aria-pressed="${!agenda}" class="${agenda ? '' : 'on'}">月历</button>
        <button data-mode="agenda" aria-pressed="${agenda}" class="${agenda ? 'on' : ''}">日程</button>
      </div>
    </div>
    ${agenda ? agendaHtml(days, next) : monthHtml(days)}
  </div>`;

  const wrap = container.querySelector('.cal-wrap2');
  wrap.addEventListener('click', event => {
    const target = event.target.closest('button, .cal-cell');
    if (!target) return;
    const { task, nav, mode } = target.dataset;
    if (task) return ctx.openTask(task);
    if (mode) agenda = mode === 'agenda';
    else if (nav) cursor = agenda ? addDays(cursor, 7 * Number(nav))
      : new Date(cursor.getFullYear(), cursor.getMonth() + Number(nav), 1);
    else if (target.hasAttribute('data-today')) cursor = startOfDay();
    else {
      cursor = new Date(Number(target.closest('[data-date]').dataset.date));
      agenda = true;
    }
    renderCalendar(container, ctx);
  });
  wrap.addEventListener('contextmenu', event => {
    const task = event.target.closest('[data-task]');
    if (!task) return;
    event.preventDefault();
    event.stopPropagation();
    ctx.closeTask();
    ctx.taskMenu(task.dataset.task, { x: event.clientX, y: event.clientY });
  });
}
