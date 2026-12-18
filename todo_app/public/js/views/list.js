// 列表视图
import { icon } from '../icons.js';
import { S } from '../store.js';
import { esc, startOfDay, addDays, isSameDay, dayKey, WEEK_CN, endOfDay, fmtTime } from '../util.js';
import { taskRowHtml, bindRows } from '../renderers.js';
import { menu, confirmDialog, toast } from '../ui.js';
import { QUADRANTS } from '../quadrants.js';

export function sortTasks(tasks, mode) {
  const arr = tasks.slice();
  const dueVal = (t) => (t.dueDate == null ? Number.MAX_SAFE_INTEGER : t.dueDate);
  const cmp = {
    smart: (a, b) =>
      (b.pinnedTime ? 1 : 0) - (a.pinnedTime ? 1 : 0) ||
      dueVal(a) - dueVal(b) ||
      (b.priority || 0) - (a.priority || 0) ||
      (a.sortOrder || 0) - (b.sortOrder || 0),
    due: (a, b) => dueVal(a) - dueVal(b) || (b.priority || 0) - (a.priority || 0),
    priority: (a, b) => (b.priority || 0) - (a.priority || 0) || dueVal(a) - dueVal(b),
    created: (a, b) => (b.createdTime || 0) - (a.createdTime || 0),
    title: (a, b) => String(a.title).localeCompare(String(b.title), 'zh'),
    manual: (a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)
  };
  return arr.sort(cmp[mode] || cmp.smart);
}

export function collectTasks(view, ctx) {
  switch (view.type) {
    case 'smart':
      if (view.id === 'inbox') return S.byProject(S.inboxId());
      if (view.id === 'today') {
        const end = endOfDay(addDays(new Date(), 7)).getTime();
        return S.rootTasks().filter(t => t.dueDate && t.dueDate <= end);
      }
      if (view.id === 'week') return S.weekTasks();
      if (view.id === 'all') return S.rootTasks();
      if (view.id === 'abandoned') return S.abandonedTasks();
      return [];
    case 'project':
      return S.byProject(view.id);
    case 'tag':
      return S.tasksWithTag(view.id);
    case 'filter':
      return S.applyFilter(view.id);
    default:
      return [];
  }
}

function groupsFor(view, list) {
  const mode = S.settings.sortMode || 'smart';

  if (view.type === 'smart' && view.id === 'today') {
    const todayStart = startOfDay().getTime();
    const todayEnd = endOfDay().getTime();
    const overdue = list.filter((t) => t.dueDate && t.dueDate < todayStart);
    const today = list.filter((t) => t.dueDate && t.dueDate >= todayStart && t.dueDate <= todayEnd);
    const weekAhead = list.filter(t => t.dueDate > todayEnd);
    const groups = [];
    if (overdue.length) groups.push({ key: 'overdue', title: '已逾期', tasks: sortTasks(overdue, mode === 'smart' ? 'due' : mode), accent: 'red' });
    if (today.length) groups.push({ key: 'today', title: '今天', tasks: sortTasks(today, mode === 'smart' ? 'due' : mode) });
    if (weekAhead.length) groups.push({ key: 'week-ahead', title: '接下来 7 天', tasks: sortTasks(weekAhead, 'due'), afterCompleted: true });
    return groups;
  }

  if (view.type === 'smart' && view.id === 'week') {
    const groups = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(new Date(), i);
      const dayTasks = list.filter((t) => t.dueDate && isSameDay(t.dueDate, day));
      if (!dayTasks.length) continue;
      groups.push({
        key: dayKey(day),
        title: i === 0 ? '今天' : i === 1 ? '明天' : `周${WEEK_CN[day.getDay()]}`,
        sub: `${day.getMonth() + 1}/${day.getDate()}`,
        tasks: sortTasks(dayTasks, 'due')
      });
    }
    return groups;
  }

  if (view.type === 'smart' && (view.id === 'completed' || view.id === 'abandoned' || view.id === 'trash')) {
    return [{ key: 'x', title: '', tasks: list }];
  }

  return [{ key: 'all', title: '', tasks: sortTasks(list, mode) }];
}

export function renderList(container, ctx) {
  const view = ctx.view;
  const isCompleted = view.type === 'smart' && view.id === 'completed';
  const isAbandoned = view.type === 'smart' && view.id === 'abandoned';
  const isTrash = view.type === 'smart' && view.id === 'trash';

  let tasks;
  if (isCompleted) tasks = S.completedTasks();
  else if (isAbandoned) tasks = S.abandonedTasks();
  else if (isTrash) tasks = S.trashTasks();
  else tasks = collectTasks(view, ctx);

  const query = (ctx.searchQuery || '').trim().toLowerCase();
  const matches = t => !query || `${t.title} ${t.content || ''} ${(t.tags || []).join(' ')}`.toLowerCase().includes(query);
  const groups = groupsFor(view, tasks.filter(matches));
  const total = groups.reduce((n, g) => n + g.tasks.length, 0);
  const done = ctx.selecting || isCompleted || isAbandoned || isTrash ? [] : sortTasks(
    (view.type === 'smart' && view.id === 'today'
      ? S.todayTasks(true).filter((t) => t.status === 2 && !t.abandoned)
      : view.type === 'project'
        ? S.byProject(view.id, true).filter((t) => t.status === 2 && !t.abandoned)
        : view.type === 'tag'
          ? S.tasksWithTag(view.id, true).filter((t) => t.status === 2 && !t.abandoned)
          : []
    ).filter(matches), 'created');

  const collapsed = ctx.collapsedSections || new Set();
  const inner = document.createElement('div');
  inner.className = 'content-inner';
  const sectionHtml = (g) => {
    if (!g.tasks.length && !g.title) return '';
    const showHead = !!g.title;
    return `<div class="list-section" data-group="${g.key}">
      ${showHead ? `<button class="section-head ${collapsed.has(g.key) ? 'collapsed' : ''}" data-section="${g.key}" aria-expanded="${!collapsed.has(g.key)}">
        <span class="caret">${icon('chevronDown', 14)}</span>
        <span style="color:${g.accent === 'red' ? 'var(--p1)' : 'inherit'}">${esc(g.title)}</span>
        ${g.sub ? `<span style="color:var(--text-3);font-weight:400">${esc(g.sub)}</span>` : ''}
        <span class="s-count">${g.tasks.length}</span>
        <span class="s-line"></span>
      </button>` : ''}
      <div class="rows" ${collapsed.has(g.key) ? 'style="display:none"' : ''}>
        ${g.tasks.map((t) => taskRowHtml(t, { selecting: ctx.selecting, selected: ctx.selectedTaskId === t.id, highlight: ctx.searchQuery, showList: ctx.view.type !== 'project' })).join('')}
      </div>
    </div>`;
  };

  if (!total && !(done.length && S.settings.showCompleted)) {
    inner.innerHTML = query ? '<div class="empty-wrap">没有匹配的任务</div>' : emptyState(view, ctx);
  } else {
    for (const g of groups.filter((group) => !group.afterCompleted)) inner.innerHTML += sectionHtml(g);

    if (!isCompleted && !isAbandoned && !isTrash && done.length && S.settings.showCompleted) {
      const k = 'completed';
      const expanded = collapsed.has(k);
      inner.innerHTML += `<div class="list-section" data-group="${k}">
        <button class="section-head ${expanded ? '' : 'collapsed'}" data-completed-toggle aria-expanded="${expanded}">
          <span class="caret">${icon('chevronDown', 14)}</span>
          <span>已完成</span><span class="s-count">${done.length}</span>
        </button>
        <div class="rows" ${expanded ? '' : 'hidden'}>
          ${done.slice(0, 100).map((t) => taskRowHtml(t, { selected: ctx.selectedTaskId === t.id, showList: view.type !== 'project' })).join('')}
        </div>
      </div>`;
    }

    for (const g of groups.filter((group) => group.afterCompleted)) inner.innerHTML += sectionHtml(g);
  }

  container.innerHTML = '';
  container.appendChild(inner);

  if (ctx.selecting) bindSelection(inner, ctx);
  else bindRows(inner, ctx);

  const doneHead = inner.querySelector('[data-completed-toggle]');
  const toggleCompleted = () => {
    const rows = doneHead.nextElementSibling;
    const expand = rows.hidden;
    if (expand) collapsed.add('completed');
    else collapsed.delete('completed');
    ctx.collapsedSections = collapsed;
    rows.hidden = !expand;
    doneHead.classList.toggle('collapsed', !expand);
    doneHead.setAttribute('aria-expanded', String(expand));
  };
  doneHead?.addEventListener('click', toggleCompleted);

  // 分组折叠
  inner.querySelectorAll('[data-section]').forEach((head) => {
    head.addEventListener('click', () => {
      const k = head.dataset.section;
      if (collapsed.has(k)) collapsed.delete(k);
      else collapsed.add(k);
      ctx.collapsedSections = collapsed;
      head.classList.toggle('collapsed');
      head.setAttribute('aria-expanded', String(!collapsed.has(k)));
      const rows = head.nextElementSibling;
      if (rows) rows.style.display = collapsed.has(k) ? 'none' : '';
    });
  });

  return { total };
}

function bindSelection(inner, ctx) {
  const bar = document.createElement('div');
  bar.className = 'batch-bar';
  bar.innerHTML = `<span class="batch-count" aria-live="polite"></span>
    <button data-batch-action="date" title="调整日期">${icon('calendar', 18)}</button>
    <button data-batch-action="move" title="移动到清单">${icon('folder', 18)}</button>
    <button data-batch-action="priority" title="设置优先级">${icon('priority-3', 18)}</button>
    <button data-batch-action="delete" title="删除">${icon('trash', 18)}</button>
    <button data-cancel title="取消多选">${icon('close', 18)}</button>`;
  inner.prepend(bar);
  const ids = new Set();
  const paint = () => {
    bar.querySelector('.batch-count').textContent = `已选 ${ids.size} 项`;
    bar.querySelectorAll('[data-batch-action]').forEach(b => b.disabled = !ids.size);
  };
  paint();
  inner.querySelectorAll('.select-check').forEach(check => {
    const row = check.closest('.task-row');
    row.onclick = e => { if (e.target !== check) check.click(); };
    check.onchange = () => {
      if (check.checked) ids.add(row.dataset.id);
      else ids.delete(row.dataset.id);
      paint();
    };
  });
  async function apply(change, label) {
    const tasks = S.rootTasks().filter(t => ids.has(t.id));
    tasks.forEach(change);
    ctx.endSelection();
    if (await S.save()) toast(`${label} · ${tasks.length} 项`);
  }
  bar.querySelector('[data-cancel]').onclick = ctx.endSelection;
  bar.querySelector('[data-batch-action="date"]').onclick = e => menu(e.currentTarget,
    ['顺延到今天', '顺延到明天', '移除日期'].map((label, i) => ({ label,
      onClick: () => apply(t => S.reschedule(t.id, i === 2 ? null : addDays(startOfDay(), i)), label)
    })));
  bar.querySelector('[data-batch-action="move"]').onclick = e => menu(e.currentTarget,
    S.projects(false).map(p => ({ label: p.name, onClick: () => apply(t => S.moveToProject(t.id, p.id), '已移动') })));
  bar.querySelector('[data-batch-action="priority"]').onclick = e => menu(e.currentTarget,
    QUADRANTS.map(({ title, priority }) => ({ label: title, icon: `priority-${priority}`,
      onClick: () => apply(t => S.updateTask(t.id, { priority }), '已设置优先级') })));
  bar.querySelector('[data-batch-action="delete"]').onclick = async () => {
    if (await confirmDialog({ title: '删除任务', message: `将选中的 ${ids.size} 项任务移入垃圾桶？`, danger: true, okText: '删除' })) {
      apply(t => S.removeTask(t.id), '已移入垃圾桶');
    }
  };
}

function emptyState(view, ctx) {
  let title = '暂无任务';
  let sub = '按 Enter 快速添加第一条任务';
  if (view.type === 'smart' && view.id === 'today') {
    title = '今天没有安排';
    sub = '享受空闲，或安排一件想做的事';
  } else if (view.type === 'smart' && view.id === 'completed') {
    title = '还没有已完成的任务';
    sub = '完成任务后会显示在这里';
  } else if (view.type === 'smart' && view.id === 'abandoned') {
    title = '还没有放弃的任务';
    sub = '主动放下的任务会保留在这里，也可以随时恢复';
  } else if (view.type === 'smart' && view.id === 'trash') {
    title = '垃圾桶是空的';
    sub = '删除的任务会先进入这里';
  } else if (view.type === 'smart' && view.id === 'inbox') {
    title = '收集箱是空的';
    sub = '临时想法先记在这里，稍后再安排';
  }
  return `<div class="empty-wrap"><div class="empty-state">
    <svg width="72" height="72" viewBox="0 0 72 72" fill="none">
      <rect x="12" y="18" width="48" height="40" rx="8" stroke="currentColor" stroke-width="1.6" stroke-dasharray="4 4"/>
      <path d="M26 36h20M26 44h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="36" cy="30" r="2" fill="currentColor"/>
    </svg>
    <div class="big">${esc(title)}</div>
    <div>${esc(sub)}</div>
  </div></div>`;
}
