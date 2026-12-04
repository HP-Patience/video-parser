import { S } from '../store.js';
import { icon } from '../icons.js';
import { taskRowHtml, bindRows } from '../renderers.js';
import { bindTaskDrag } from '../task-drag.js';
import { QUADRANTS, quadrantFor } from '../quadrants.js';

export function renderMatrix(container, ctx) {
  const tasks = S.rootTasks();
  const grouped = Object.fromEntries(QUADRANTS.map((quadrant) => [quadrant.key, []]));
  for (const task of tasks) grouped[quadrantFor(task.priority).key].push(task);

  container.innerHTML = `<div class="matrix"><div class="mx-wrap">
    ${QUADRANTS.map((quadrant) => {
      const list = grouped[quadrant.key].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      return `<section class="mx-quad ${quadrant.key}" data-quadrant="${quadrant.priority}">
        <div class="mx-head">
          <div class="mx-head-l"><span class="mx-ico">${icon(quadrant.icon, 16)}</span><h3 class="mx-qtitle">${quadrant.title}</h3></div>
          <div class="mx-head-r"><span class="mx-gcount">${list.length}</span></div>
        </div>
        <div class="mx-body rows" data-priority="${quadrant.priority}">
          ${list.length ? list.map((task) => taskRowHtml(task, {
            selected: ctx.selectedTaskId === task.id,
            showList: true,
            noMore: true
          })).join('') : '<div class="mx-empty">暂无任务</div>'}
        </div>
      </section>`;
    }).join('')}
  </div></div>`;

  const matrix = container.querySelector('.matrix');
  bindRows(matrix, ctx, { draggable: false });
  bindTaskDrag(matrix, {
    item: '.task-row',
    zone: '.mx-body',
    list: (body) => body,
    commit(id, body, source, target, after, orderedIds) {
      if (!body || !orderedIds?.length) return;
      const priority = Number(body.dataset.priority);
      S.updateTask(id, { priority });
      S.settings.sortMode = 'manual';
      S.reorderList(orderedIds);
      ctx.refresh();
    }
  });
}
