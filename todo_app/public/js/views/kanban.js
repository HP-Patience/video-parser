// 看板视图：按清单 / 优先级 / 标签 / 日期 分组
import { icon, checkIcon } from '../icons.js';
import { S } from '../store.js';
import { esc, dayKey, addDays, startOfDay, isSameDay } from '../util.js';
import { dateLabel, metaHtml } from '../renderers.js';
import { collectTasks } from './list.js';
import { bindTaskDrag } from '../task-drag.js';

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
    const projects = S.projects().filter((p) => !p.closed);
    cols = projects
      .map((p) => ({ key: p.id, name: p.name, color: p.color || '#4772FA', tasks: tasks.filter((t) => t.projectId === p.id) }));
  } else if (groupBy === 'priority') {
    const defs = [
      { key: 3, name: '高优先级', color: 'var(--p1)' },
      { key: 2, name: '中优先级', color: 'var(--p2)' },
      { key: 1, name: '低优先级', color: 'var(--p3)' },
      { key: 0, name: '无优先级', color: 'var(--text-3)' }
    ];
    cols = defs.map((d) => ({ key: d.key, name: d.name, color: d.color, tasks: tasks.filter((t) => (t.priority || 0) === d.key) }));
  } else if (groupBy === 'tag') {
    const names = S.tagNames();
    cols = names.map((n) => ({ key: n, name: '#' + n, color: S.tagColor(n), tasks: tasks.filter((t) => (t.tags || []).includes(n)) }));
    cols.push({ key: '__none', name: '无标签', color: 'var(--text-3)', tasks: tasks.filter((t) => !(t.tags || []).length) });
  } else {
    const defs = [
      { key: 'overdue', name: '已过期', color: 'var(--p1)' },
      { key: 'today', name: '今天', color: '#f5a623' },
      { key: 'tomorrow', name: '明天', color: 'var(--accent)' },
      { key: 'week', name: '本周', color: 'var(--text-2)' },
      { key: 'later', name: '以后', color: 'var(--text-3)' },
      { key: 'none', name: '未安排', color: 'var(--text-3)' }
    ];
    const bucket = (t) => {
      if (!t.dueDate) return 'none';
      const diff = Math.round((startOfDay(t.dueDate) - startOfDay()) / 86400000);
      if (diff < 0) return 'overdue';
      if (diff === 0) return 'today';
      if (diff === 1) return 'tomorrow';
      if (diff < 7) return 'week';
      return 'later';
    };
    cols = defs.map((d) => ({ key: d.key, name: d.name, color: d.color, tasks: tasks.filter((t) => bucket(t) === d.key) }));
  }

  const tools = document.getElementById('view-tools');
  tools.innerHTML = `<div class="row">
      <span style="font-size:12px;color:var(--text-3);margin-right:6px">分组</span>
      <div class="seg" data-gb>
        ${[
          ['project', '清单'],
          ['priority', '优先级'],
          ['tag', '标签'],
          ['date', '日期']
        ]
          .map(([k, label]) => `<button class="${groupBy === k ? 'on' : ''}" data-g="${k}">${label}</button>`)
          .join('')}
      </div>
    </div>`;

  container.innerHTML = `<div class="kb-wrap">
    <div class="kanban" style="--kb-count:${Math.max(1, cols.length)}">
      ${cols
        .map(
          (c) => `<div class="kb-col" data-col="${esc(String(c.key))}">
        <div class="kb-col-head">
          <span style="width:8px;height:8px;border-radius:2px;background:${c.color}"></span>
          <span>${esc(c.name)}</span><span class="cnt">${c.tasks.length}</span>
          <span class="spacer"></span>
          <button class="icon-btn" data-addcol style="width:22px;height:22px">${icon('plus', 14)}</button>
        </div>
        <div class="kb-cards">
          ${c.tasks
            .map(
              (t) => `<div class="kb-card" data-id="${t.id}">
              <div class="check${t.priority ? ' p' + t.priority : ''}" data-check>${checkIcon(10)}</div>
              <div style="flex:1;min-width:0">
                <div class="kb-title">${esc(t.title)}</div>
                ${metaHtml(t, { hideTags: true }) ? `<div class="kb-meta">${metaHtml(t, { hideTags: true })}</div>` : ''}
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

  tools.querySelectorAll('[data-g]').forEach((b) =>
    b.addEventListener('click', () => {
      groupByMap[key] = b.dataset.g;
      ctx.refreshList();
    })
  );

  container.querySelectorAll('.kb-card').forEach((card) => {
    const id = card.dataset.id;
    card.querySelector('[data-check]').addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.toggleTask(id);
    });
    card.addEventListener('click', (e) => {
      if (e.button !== 0) return;
      ctx.openTask(id);
    });
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      ctx.closeTask();
      ctx.taskMenu(id, { x: e.clientX, y: e.clientY });
    });
  });

  container.querySelectorAll('.kb-col').forEach((col) => {
    col.querySelector('[data-addcol]').addEventListener('click', (e) => {
      e.stopPropagation();
      const v = prompt('新任务标题');
      if (!v) return;
      const t = S.addTask({ title: v, projectId: S.inboxId() });
      applyDrop(t.id, col.dataset.col, groupBy);
      ctx.refreshAll();
    });
    col.querySelector('.kb-add').addEventListener('click', () => {
      const cardBox = col.querySelector('.kb-cards');
      const input = document.createElement('input');
      input.className = 'input';
      input.style.height = '30px';
      input.placeholder = '任务标题，Enter 保存';
      cardBox.appendChild(input);
      input.focus();
      const commit = () => {
        const v = input.value.trim();
        input.remove();
        if (!v) return;
        const t = S.addTask({ title: v, projectId: S.inboxId() });
        applyDrop(t.id, col.dataset.col, groupBy);
        ctx.refreshAll();
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') input.remove();
      });
    });
  });
  bindTaskDrag(container.querySelector('.kanban'), {
    item: '.kb-card', zone: '.kb-col',
    list: (col) => col.querySelector('.kb-cards'),
    commit(id, col, source, target, after) {
      if (col !== source) applyDrop(id, col.dataset.col, groupBy);
      if (target) S.reorderBoardTask(id, target, after);
      ctx.refreshAll();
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
  } else {
    const today = startOfDay();
    let d = null;
    if (colKey === 'today') d = today;
    else if (colKey === 'tomorrow') d = addDays(today, 1);
    else if (colKey === 'week') d = addDays(today, 3);
    else if (colKey === 'later') d = addDays(today, 10);
    else if (colKey === 'overdue') d = addDays(today, -1);
    S.updateTask(taskId, { dueDate: d ? d.getTime() : null });
  }
}
