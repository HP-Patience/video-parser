// 看板视图：按清单 / 四象限 / 标签 / 日期 分组
import { icon, checkIcon } from '../icons.js';
import { S } from '../store.js';
import { esc, addDays, startOfDay, weekStartDate } from '../util.js';
import { metaHtml } from '../renderers.js';
import { datePicker } from '../ui.js';
import { collectTasks } from './list.js';
import { bindTaskDrag } from '../task-drag.js';
import { QUADRANTS } from '../quadrants.js';

const groupByMap = {};
function gbKey(view) {
  return view.type === 'smart' ? 'smart:' + view.id : view.type + ':' + view.id;
}

export function renderKanban(container, ctx) {
  const view = ctx.view;
  const key = gbKey(view);
  if (!groupByMap[key]) groupByMap[key] = view.type === 'project' || view.type === 'tag' || view.type === 'filter' ? 'priority' : 'project';
  const groupBy = groupByMap[key];
  const tasks = collectTasks(view, ctx).filter((t) => t.status !== 2)
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  let cols = [];

  if (groupBy === 'project') {
    const projects = S.projects().filter(p => !p.closed || tasks.some(t => t.projectId === p.id));
    cols = projects
      .map((p) => ({ key: p.id, name: p.name, color: p.color || '#4772FA', tasks: tasks.filter((t) => t.projectId === p.id) }));
  } else if (groupBy === 'priority') {
    const defs = QUADRANTS.map((quadrant) => ({
      key: quadrant.priority,
      name: quadrant.title,
      color: quadrant.color
    }));
    cols = defs.map((d) => ({ key: d.key, name: d.name, color: d.color, tasks: tasks.filter((t) => (t.priority || 0) === d.key) }));
  } else if (groupBy === 'tag') {
    const names = S.tagNames();
    cols = names.map((n) => ({ key: n, name: '#' + n, color: S.tagColor(n), tasks: tasks.filter((t) => (t.tags || []).includes(n)) }));
    cols.push({ key: '__none', name: '无标签', color: 'var(--text-3)', tasks: tasks.filter((t) => !(t.tags || []).length) });
  } else {
    const defs = [
      { key: 'overdue', name: '已逾期', color: 'var(--p1)' },
      { key: 'today', name: '今天', color: '#f5a623' },
      { key: 'tomorrow', name: '明天', color: 'var(--accent)' },
      { key: 'week', name: '本周', color: 'var(--text-2)' },
      { key: 'later', name: '以后', color: 'var(--text-3)' },
      { key: 'none', name: '未安排', color: 'var(--text-3)' }
    ];
    const today = startOfDay();
    const tomorrow = addDays(today, 1);
    const nextWeek = addDays(weekStartDate(today, S.settings.weekStart), 7);
    const bucket = (t) => {
      if (!t.dueDate) return 'none';
      if (t.dueDate < today) return 'overdue';
      if (t.dueDate < tomorrow) return 'today';
      if (t.dueDate < addDays(tomorrow, 1)) return 'tomorrow';
      if (t.dueDate < nextWeek) return 'week';
      return 'later';
    };
    cols = defs.map((d) => ({ key: d.key, name: d.name, color: d.color, tasks: tasks.filter((t) => bucket(t) === d.key) }));
  }

  if (!S.settings.showEmptyColumns) cols = cols.filter(c => c.tasks.length);
  const tools = document.getElementById('view-tools');
  tools.innerHTML = `<div class="row">
      <span style="font-size:12px;color:var(--text-3);margin-right:6px">分组</span>
      <div class="seg" data-gb>
        ${[
          ['project', '清单'],
          ['priority', '四象限'],
          ['tag', '标签'],
          ['date', '日期']
        ]
          .map(([k, label]) => `<button class="${groupBy === k ? 'on' : ''}" data-g="${k}">${label}</button>`)
          .join('')}
      </div>
    </div>`;

  tools.querySelectorAll('[data-g]').forEach(b => b.onclick = () => {
    groupByMap[key] = b.dataset.g;
    ctx.refreshList();
  });

  if (!cols.length) {
    container.innerHTML = `<div class="empty-wrap kb-empty">暂无任务<button class="btn primary">${icon('plus', 16)}添加任务</button></div>`;
    container.querySelector('button').onclick = () => document.getElementById('qa-input').focus();
    return;
  }

  container.innerHTML = `<div class="kb-wrap">
    <div class="kanban" style="--kb-count:${Math.max(1, cols.length)}">
      ${cols
        .map(
          (c) => `<div class="kb-col" data-col="${esc(String(c.key))}">
        <div class="kb-col-head">
          <span style="width:8px;height:8px;border-radius:2px;background:${c.color}"></span>
          <span>${esc(c.name)}</span><span class="cnt">${c.tasks.length}</span>
          <span class="spacer"></span>
          <button class="icon-btn" data-addcol title="添加任务" style="width:22px;height:22px">${icon('plus', 14)}</button>
        </div>
        <div class="kb-cards">
          ${c.tasks
            .map(
              (t) => `<div class="kb-card" data-id="${t.id}">
              <button class="check${t.priority ? ' p' + t.priority : ''}" data-check aria-label="完成 ${esc(t.title)}">${checkIcon(10)}</button>
              <div style="flex:1;min-width:0">
                <button class="kb-title">${esc(t.title)}</button>
                <div class="kb-meta">${metaHtml(t)}</div>
              </div>
            </div>`
            )
            .join('')}
        </div>
        <button class="kb-add">+ 添加任务</button>
      </div>`
        )
        .join('')}
    </div></div>`;

  container.querySelectorAll('.kb-card').forEach((card) => {
    const id = card.dataset.id;
    card.querySelector('[data-check]').addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.toggleTask(id);
    });
    card.addEventListener('click', (e) => {
      if (e.button !== 0) return;
      ctx.openTask(id, { keyboard: e.detail === 0 });
    });
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      ctx.closeTask();
      ctx.taskMenu(id, { x: e.clientX, y: e.clientY });
    });
  });

  // 模糊日期列在用户确认前不创建任务、不调整顺序。
  function place(col, { id, title, source, target, after }) {
    const colKey = col.dataset.col;
    const changeColumn = col !== source;
    const commit = (day, allDay) => {
      if (!id) {
        const projectId = view.type === 'project' ? view.id : S.inboxId();
        const tags = view.type === 'tag' ? [view.id] : [];
        const dueDate = view.type === 'smart' && ['today', 'week'].includes(view.id) ? +startOfDay() : null;
        id = S.addTask({ title, projectId, tags, dueDate }).id;
      }
      if (changeColumn && groupBy === 'date') S.reschedule(id, day, allDay);
      else if (changeColumn) applyDrop(id, colKey, groupBy);
      if (target) S.reorderBoardTask(id, target, after);
      ctx.refreshAll();
    };
    if (!changeColumn || groupBy !== 'date') return commit();
    if (colKey === 'none') return commit(null);
    if (colKey === 'today' || colKey === 'tomorrow') return commit(addDays(startOfDay(), colKey === 'today' ? 0 : 1));
    const task = id && S.task(id);
    datePicker(col.querySelector('.kb-col-head'), { value: task?.dueDate, allDay: task?.allDay, onPick: commit });
  }

  container.querySelectorAll('.kb-col').forEach((col) => {
    col.querySelector('[data-addcol]').onclick = () => col.querySelector('.kb-add').click();
    col.querySelector('.kb-add').addEventListener('click', () => {
      const cardBox = col.querySelector('.kb-cards');
      const input = document.createElement('input');
      input.className = 'input';
      input.style.height = '30px';
      input.placeholder = '任务标题，Enter 保存';
      cardBox.appendChild(input);
      input.focus();
      const commit = () => {
        if (!input.isConnected) return;
        const v = input.value.trim();
        input.removeEventListener('blur', commit);
        input.remove();
        if (!v) return;
        place(col, { title: v });
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { input.value = ''; input.blur(); }
      });
    });
  });
  bindTaskDrag(container.querySelector('.kanban'), {
    item: '.kb-card', zone: '.kb-col',
    list: (col) => col.querySelector('.kb-cards'),
    commit(id, col, source, target, after) {
      place(col, { id, source, target, after });
    }
  });
}

function applyDrop(taskId, colKey, groupBy) {
  if (groupBy === 'project') {
    if (S.project(colKey)) S.moveToProject(taskId, colKey);
  } else if (groupBy === 'priority') {
    S.updateTask(taskId, { priority: +colKey });
  } else if (groupBy === 'tag') {
    const t = S.task(taskId);
    if (!t) return;
    if (colKey === '__none') S.updateTask(taskId, { tags: [] });
    else {
      S.addTag(colKey);
      const tags = new Set(t.tags || []);
      tags.add(colKey);
      S.updateTask(taskId, { tags: Array.from(tags) });
    }
  }
}
