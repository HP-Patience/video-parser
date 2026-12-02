import { S } from '../store.js';
import { esc, dayKey, startOfDay, addDays } from '../util.js';
import { icon } from '../icons.js';

let cursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

function monthTasks(tasks, date) {
  const key = dayKey(date);
  return tasks.filter((task) => dayKey(new Date(task.dueDate)) === key);
}

function renderCalendarView(container, ctx) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const gridStart = addDays(first, -offset);
  const today = startOfDay().getTime();
  const tasks = S.rootTasks(true).filter((task) => task.dueDate && !task.abandoned);

  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = addDays(gridStart, index);
    const currentMonth = date.getMonth() === month;
    const featured = monthTasks(tasks, date).sort((a, b) => a.status - b.status || a.dueDate - b.dueDate);
    const shown = featured.slice(0, 3);
    return `<div class="cal-cell${currentMonth ? '' : ' other'}${date.getTime() === today ? ' today' : ''}">
      <div class="cal-day">${date.getDate()}</div>
      <div class="cal-events">
        ${shown.map((task) => `<div class="cal-event${task.status === 2 ? ' done' : ''}" data-task="${esc(task.id)}" tabindex="0">
          <span class="cal-event-title">${esc(task.title)}</span>
        </div>`).join('')}
        ${featured.length > shown.length ? `<div class="cal-more">还有 ${featured.length - shown.length} 项</div>` : ''}
      </div>
    </div>`;
  }).join('');

  container.innerHTML = `<div class="cal-wrap2">
    <div class="cal-head2">
      <button class="ch-prev" data-nav="-1" title="上个月">${icon('chevronLeft', 16)}</button>
      <div class="ch-title">${year} 年 ${month + 1} 月</div>
      <button class="ch-prev" data-nav="1" title="下个月">${icon('chevronRight', 16)}</button>
      <span class="spacer"></span>
      <button class="ch-btn" data-today>今天</button>
    </div>
    <div class="cal-month">
      <div class="cal-week">${['一', '二', '三', '四', '五', '六', '日'].map((day) => `<span>周${day}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
    </div>
  </div>`;

  container.querySelectorAll('[data-nav]').forEach((button) => {
    button.addEventListener('click', () => {
      cursor = new Date(year, month + Number(button.dataset.nav), 1);
      renderCalendarView(container, ctx);
    });
  });
  container.querySelector('[data-today]')?.addEventListener('click', () => {
    const now = new Date();
    cursor = new Date(now.getFullYear(), now.getMonth(), 1);
    renderCalendarView(container, ctx);
  });

  container.querySelectorAll('[data-task]').forEach((node) => {
    const id = node.dataset.task;
    node.addEventListener('click', () => ctx.openTask(id));
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        ctx.openTask(id);
      }
    });
    node.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      ctx.closeTask();
      ctx.taskMenu(id, { x: event.clientX, y: event.clientY });
    });
  });
}

export function renderCalendar(container, ctx) {
  renderCalendarView(container, ctx);
}
