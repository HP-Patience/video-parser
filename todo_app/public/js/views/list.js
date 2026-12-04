// 列表视图
import { icon } from '../icons.js';
import { S } from '../store.js';
import { esc, startOfDay, addDays, isSameDay, dayKey, WEEK_CN, endOfDay, fmtTime } from '../util.js';
import { taskRowHtml, bindRows } from '../renderers.js';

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
      if (view.id === 'today') return S.todayTasks();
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

function groupsFor(view, tasks, ctx) {
  const q = (ctx.searchQuery || '').toLowerCase();
  let list = tasks;
  if (q) {
    list = tasks.filter((t) => (t.title + ' ' + (t.content || '') + ' ' + (t.tags || []).join(' ')).toLowerCase().includes(q));
  }
  const mode = S.settings.sortMode || 'smart';

  if (view.type === 'smart' && view.id === 'today') {
    const todayStart = startOfDay().getTime();
    const todayEnd = endOfDay().getTime();
    const weekEnd = endOfDay(addDays(new Date(), 6)).getTime();
    const matchesQuery = (t) => !q || (t.title + ' ' + (t.content || '') + ' ' + (t.tags || []).join(' ')).toLowerCase().includes(q);
    const overdue = list.filter((t) => t.dueDate && t.dueDate < todayStart);
    const today = list.filter((t) => t.dueDate && t.dueDate >= todayStart && t.dueDate <= todayEnd);
    const weekAhead = S.rootTasks()
      .filter((t) => t.dueDate && t.dueDate > todayEnd && t.dueDate <= weekEnd)
      .filter(matchesQuery);
    const groups = [];
    groups.push({ key: 'today', title: overdue.length ? '今天' : '', tasks: sortTasks(today, mode === 'smart' ? 'due' : mode) });
    if (overdue.length) groups.push({ key: 'overdue', title: '已过期', tasks: sortTasks(overdue, mode === 'smart' ? 'due' : mode), accent: 'red' });
    groups.push({ key: 'week-ahead', title: '最近七天', tasks: sortTasks(weekAhead, 'due'), afterCompleted: true });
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

  const groups = groupsFor(view, tasks, ctx);
  const total = groups.reduce((n, g) => n + g.tasks.length, 0);
  const done = isCompleted || isAbandoned || isTrash ? [] : sortTasks(
    (view.type === 'smart' && view.id === 'today'
      ? S.todayTasks(true).filter((t) => t.status === 2 && !t.abandoned)
      : view.type === 'project'
        ? S.byProject(view.id, true).filter((t) => t.status === 2 && !t.abandoned)
        : view.type === 'tag'
          ? S.tasksWithTag(view.id, true).filter((t) => t.status === 2 && !t.abandoned)
          : []
    ), 'created');

  const collapsed = ctx.collapsedSections || new Set();
  const inner = document.createElement('div');
  inner.className = 'content-inner';
  const sectionHtml = (g) => {
    if (!g.tasks.length && !g.title) return '';
    const showHead = !!g.title;
    return `<div class="list-section" data-group="${g.key}">
      ${showHead ? `<div class="section-head ${collapsed.has(g.key) ? 'collapsed' : ''}" data-section="${g.key}">
        <span class="caret">${icon('chevronDown', 14)}</span>
        <span style="color:${g.accent === 'red' ? 'var(--p1)' : 'inherit'}">${esc(g.title)}</span>
        ${g.sub ? `<span style="color:var(--text-3);font-weight:400">${esc(g.sub)}</span>` : ''}
        <span class="s-count">${g.tasks.length}</span>
        <span class="s-line"></span>
      </div>` : ''}
      <div class="rows" ${collapsed.has(g.key) ? 'style="display:none"' : ''}>
        ${g.tasks.map((t) => taskRowHtml(t, { selected: ctx.selectedTaskId === t.id, highlight: ctx.searchQuery, showList: ctx.view.type !== 'project' })).join('')}
      </div>
    </div>`;
  };

  if (!total && !done.length) {
    inner.innerHTML = emptyState(view, ctx);
  } else {
    for (const g of groups.filter((group) => !group.afterCompleted)) inner.innerHTML += sectionHtml(g);

    if (!isCompleted && !isAbandoned && !isTrash && done.length && S.settings.showCompleted) {
      const k = 'completed';
      const expanded = collapsed.has(k);
      inner.innerHTML += `<div class="list-section" data-group="${k}">
        <div class="section-head ${expanded ? '' : 'collapsed'}" data-completed-toggle role="button" tabindex="0" aria-expanded="${expanded}">
          <span class="caret">${icon('chevronDown', 14)}</span>
          <span>已完成</span><span class="s-count">${done.length}</span>
        </div>
        <div class="rows" ${expanded ? '' : 'hidden'}>
          ${done.slice(0, 100).map((t) => taskRowHtml(t, { selected: ctx.selectedTaskId === t.id })).join('')}
        </div>
      </div>`;
    }

    for (const g of groups.filter((group) => group.afterCompleted)) inner.innerHTML += sectionHtml(g);
  }

  container.innerHTML = '';
  container.appendChild(inner);

  bindRows(inner, ctx);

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
  doneHead?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    toggleCompleted();
  });

  // 分组折叠
  inner.querySelectorAll('[data-section]').forEach((head) => {
    head.addEventListener('click', () => {
      const k = head.dataset.section;
      if (collapsed.has(k)) collapsed.delete(k);
      else collapsed.add(k);
      ctx.collapsedSections = collapsed;
      head.classList.toggle('collapsed');
      const rows = head.nextElementSibling;
      if (rows) rows.style.display = collapsed.has(k) ? 'none' : '';
    });
  });

  // 空白区域点击取消选中
  container.addEventListener('mousedown', (e) => {
    if (e.target === container || e.target.classList.contains('content-inner')) ctx.closeTask();
  });

  return { total };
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
