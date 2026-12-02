import { S } from '../store.js';
import { esc, endOfDay } from '../util.js';
import { icon, checkIcon } from '../icons.js';

const QUADRANTS = [
  { key: 'q1', title: '紧急且重要', icon: 'fire' },
  { key: 'q2', title: '重要不紧急', icon: 'target' },
  { key: 'q3', title: '紧急不重要', icon: 'bell' },
  { key: 'q4', title: '不紧急不重要', icon: 'list' }
];

function quadrantFor(task) {
  const urgent = Boolean(task.dueDate && task.dueDate <= endOfDay().getTime());
  const important = (task.priority || 0) >= 2;
  if (important) return urgent ? 'q1' : 'q2';
  return urgent ? 'q3' : 'q4';
}

export function renderMatrix(container, ctx) {
  const tasks = S.rootTasks();
  const grouped = Object.fromEntries(QUADRANTS.map((quadrant) => [quadrant.key, []]));
  for (const task of tasks) grouped[quadrantFor(task)].push(task);

  container.innerHTML = `<div class="matrix"><div class="mx-wrap">
    ${QUADRANTS.map((quadrant) => {
      const list = grouped[quadrant.key].sort((a, b) => (b.priority || 0) - (a.priority || 0) || (a.dueDate || Number.MAX_SAFE_INTEGER) - (b.dueDate || Number.MAX_SAFE_INTEGER));
      return `<section class="mx-quad ${quadrant.key}">
        <div class="mx-head">
          <div class="mx-head-l"><span class="mx-ico">${icon(quadrant.icon, 16)}</span><h3 class="mx-qtitle">${quadrant.title}</h3></div>
          <div class="mx-head-r"><span class="mx-gcount">${list.length}</span></div>
        </div>
        <div class="mx-body">
          ${list.length ? list.map((task) => `<div class="mx-task" data-id="${esc(task.id)}">
            <span class="mx-check"><span class="mx-cb">${checkIcon(11)}</span></span>
            <span class="mx-tin">
              <span class="mx-title">${esc(task.title)}</span>
              <span class="mx-tips">
                ${task.priority ? `<span class="mx-flag p${task.priority}">${icon(`priority-${task.priority}`, 13)}</span>` : ''}
              </span>
            </span>
          </div>`).join('') : '<div class="mx-empty">暂无任务</div>'}
        </div>
      </section>`;
    }).join('')}
  </div></div>`;

  container.querySelectorAll('.mx-task').forEach((node) => {
    const id = node.dataset.id;
    node.querySelector('.mx-check').addEventListener('click', (event) => {
      event.stopPropagation();
      ctx.toggleTask(id);
    });
    node.addEventListener('click', () => ctx.openTask(id));
    node.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      ctx.closeTask();
      ctx.taskMenu(id, { x: event.clientX, y: event.clientY });
    });
  });
}
