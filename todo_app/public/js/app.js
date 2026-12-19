// 主程序：图标导航、清单面板、顶栏、路由、快捷键、设置
import { S } from './store.js';
import { datedCalendarIcon, icon } from './icons.js';
import {
  esc, startOfDay, addDays, dayKey, fmtDateTime, WEEK_CN, PROJECT_COLORS, beep
} from './util.js';
import { menu, toast, modal, confirmDialog, promptDialog, datePicker, closeMenu, enhanceSelect } from './ui.js';
import { parseQuickAdd, describeParse } from './nlp.js';
import { renderList, collectTasks } from './views/list.js';
import { renderKanban } from './views/kanban.js';
import { renderPomodoro, startFocusOn, closeImmersive } from './views/pomodoro.js';
import { renderCalendar } from './views/calendar.js';
import { renderMatrix } from './views/matrix.js';
import { renderStats } from './views/stats.js';
import { renderDetail } from './detail.js';
import { taskMenuItems, dateLabel } from './renderers.js';
import { animateTaskExit, cancelTaskExit } from './task-motion.js';
import { QUADRANTS } from './quadrants.js';

/* ------------------------------- 元素引用 ------------------------------- */
const railTop = document.getElementById('rail-top');
const railMain = document.getElementById('rail-main');
const railFoot = document.getElementById('rail-foot');
const railEl = document.getElementById('rail');
const panelEl = document.getElementById('panel');
const panelNav = document.getElementById('panel-nav');
const panelFoot = document.getElementById('panel-foot');
const contentEl = document.getElementById('content');
const detailEl = document.getElementById('detail-card');
const topName = document.getElementById('tb-name');
const topCount = document.getElementById('tb-count');
const topPanel = document.getElementById('tb-panel-slot');
const topActions = document.getElementById('tb-actions');
const addbarWrap = document.getElementById('addbar-wrap');
const addbarEl = document.getElementById('addbar');
const viewTools = document.getElementById('view-tools');
const qaInput = document.getElementById('qa-input');
const qaHint = document.getElementById('qa-hint');
const qaDateBtn = document.getElementById('qa-date');
const quickMode = new URLSearchParams(location.search).get('mode') === 'quick-add';
const quickApp = document.getElementById('quick-add-app');
const quickInput = document.getElementById('quick-input');
const quickHint = document.getElementById('quick-hint');
let hostTheme = new URLSearchParams(location.search).get('theme');

const FULL_WIDTH = ['calendar', 'matrix', 'pomodoro', 'stats'];
const ARCHIVE = ['abandoned', 'completed', 'trash'];

function isNarrowLayout() {
  return window.matchMedia('(max-width: 900px)').matches;
}

function applyPanelState() {
  const taskView = !(view.type === 'smart' && FULL_WIDTH.includes(view.id));
  panelEl.classList.toggle('collapsed', !taskView || (!isNarrowLayout() && Boolean(S.settings.panelCollapsed)));
  if (!isNarrowLayout()) document.body.classList.remove('panel-open');
  panelEl.inert = isNarrowLayout() && !document.body.classList.contains('panel-open');
}

function togglePanel(open) {
  if (isNarrowLayout()) document.body.classList.toggle('panel-open', open);
  else {
    S.settings.panelCollapsed = !open;
    S.touch();
  }
  applyPanelState();
  renderTopbar();
  const target = open ? panelEl.querySelector('.active .p-name') || panelEl.querySelector('.p-name') : topPanel.querySelector('[data-act="panel"]');
  target?.focus({ preventScroll: true });
}

function toggleRail(open) {
  S.settings.railCollapsed = !open;
  S.touch();
  renderRail();
  renderTopbar();
  const target = topPanel.querySelector('[data-act="rail-toggle"]');
  target?.focus({ preventScroll: true });
}

const SMART = {
  inbox: { name: '收集箱', ico: 'inbox' },
  today: { name: '今天', ico: 'today' },
  week: { name: '计划', ico: 'week' },
  all: { name: '所有', ico: 'list' },
  calendar: { name: '日历', ico: 'calendar' },
  matrix: { name: '四象限', ico: 'matrix' },
  pomodoro: { name: '番茄专注', ico: 'timer' },
  stats: { name: '统计', ico: 'chart' },
  completed: { name: '已完成', ico: 'checkCircle' },
  abandoned: { name: '已放弃', ico: 'abandon' },
  trash: { name: '垃圾桶', ico: 'trash' }
};

const TODAY = { type: 'smart', id: 'today' };
let view = TODAY;
let searchOrigin = null;
let selectedTaskId = null;
let searchQuery = '';
let collapsedSections = new Set(['week-ahead']);
let selecting = false;
let mdPreview = true;
let lastMenuAnchor = null;
let detailCloseTimer = null;

function saveView() {
  try {
    localStorage.setItem('dida.view2', JSON.stringify(view));
  } catch (_) {}
}
function viewKey(v = view) {
  return v.type === 'smart' ? 'smart:' + v.id : v.type + ':' + v.id;
}
function getViewMode() {
  if (view.type === 'smart' && ARCHIVE.includes(view.id)) return 'list';
  const modes = S.settings.viewModes || (S.settings.viewModes = {});
  return modes[viewKey()] === 'kanban' ? 'kanban' : 'list';
}
function setViewMode(m) {
  const modes = S.settings.viewModes || (S.settings.viewModes = {});
  modes[viewKey()] = m;
  S.touch();
}

const ctx = {
  get view() { return view; },
  get selectedTaskId() { return selectedTaskId; },
  get searchQuery() { return searchQuery; },
  get selecting() { return selecting; },
  endSelection: () => { selecting = false; refreshAll(); },
  get collapsedSections() { return collapsedSections; },
  set collapsedSections(v) { collapsedSections = v; },
  get mdPreview() { return mdPreview; },
  set mdPreview(v) { mdPreview = v; },
  refresh: () => refreshAll(),
  refreshAll: () => refreshAll(),
  refreshList: () => { renderTopbar(); renderContent(); },
  setView: (v) => setView(v),
  openTask: (id, opts = {}) => openTask(id, opts),
  closeTask: () => closeTask(),
  toast: (msg, ico) => toast(msg, ico),
  taskMenu: (id, anchor) => openTaskMenu(id, anchor),
  prioMenu: (id) => openPrioMenu(id),
  moveTaskMenu: (id) => openMoveMenu(id),
  pickDateFor: (id) => openQuickDate(id),
  duplicateTask: (id) => duplicateTask(id),
  purgeTask: (id) => purgeTask(id),
  deleteTask: (id) => exitTask(id, 'peel', () => S.removeTask(id), true),
  restoreTask: (id) => { cancelTaskExit(id); S.restoreTask(id); refreshAll(); },
  toggleTask: (id) => exitTask(id, 'plume', () => S.toggleTask(id)),
  abandonTask: (id) => exitTask(id, 'blocks', () => S.abandonTask(id), true),
  restoreAbandoned: (id) => { S.restoreAbandonedTask(id); refreshAll(); },
  exitTask,
  tagMenuItems: (id) => tagMenuItems(id),
  startFocus: (id, minutes) => startFocus(id, minutes)
};

/* -------------------------------- 主题 -------------------------------- */
function isDark() {
  return hostTheme === 'dark';
}
function applyTheme() {
  document.body.dataset.theme = isDark() ? 'dark' : 'light';
  document.documentElement.style.setProperty('--accent', S.settings.accent || '#4772FA');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = isDark() ? '#1b1b1b' : '#ffffff';
}
window.addEventListener('message', (event) => {
  if (event.data?.type !== 'video-parser-theme') return;
  if (event.data.theme !== 'light' && event.data.theme !== 'dark') return;
  hostTheme = event.data.theme;
  if (S.state) applyTheme();
});

/* ------------------------------ 图标导航栏 ------------------------------ */
// 番茄在官方侧栏是个纯圆环图形（非 sprite）：外圈 r=170 sw=60，内圆 r=72
const POMO_CIRCLE = `<svg width="28" height="28" viewBox="0 0 400 400" class="r-pomo"><circle cx="200" cy="200" r="170" stroke-width="60" fill="none" stroke="currentColor" opacity=".45"/><circle cx="200" cy="200" r="72" fill="currentColor"/></svg>`;

// 官方侧栏图标是 28 网格
const OFFICIAL_META_28 = ['list-sidebar', 'calendar-sidebar', 'matrix-sidebar', 'v1_TabAI', 'search-sidebar', 'sidebar-sync', 'notification-sidebar', 'question-sidebar'];

function railItem({ key, ico, off, count, active, cls = '', title, act }) {
  const name = off || ico;
  const body = name === 'pomodoro-circle' ? POMO_CIRCLE : icon(name, OFFICIAL_META_28.includes(name) ? 28 : 20);
  return `<button class="rail-item ${cls}${active ? ' active' : ''}" ${active ? 'aria-current="page"' : ''} ${key ? `data-view="${key}"` : ''} ${
    act ? `data-act="${act}"` : ''
  } title="${esc(title || '')}">${body}${count ? `<span class="r-count">${count}</span>` : ''}</button>`;
}

function renderRail() {
  const k = viewKey();
  const railCollapsed = Boolean(S.settings.railCollapsed);
  railEl.classList.toggle('collapsed', railCollapsed);
  railTop.innerHTML = '';

  // 参考滴答清单：左侧图标栏承载全局视图，清单面板承载内容导航与分类。
  railMain.innerHTML = [
    railItem({ act: 'tasks', off: 'list-sidebar', active: view.type !== 'smart' || !FULL_WIDTH.includes(view.id), cls: 'task-rail', title: '任务' }),
    railItem({ key: 'smart:calendar', off: 'calendar-sidebar', active: k === 'smart:calendar', title: '日历' }),
    railItem({ key: 'smart:matrix', off: 'matrix-sidebar', active: k === 'smart:matrix', title: '四象限' }),
    railItem({ key: 'smart:pomodoro', off: 'pomodoro-circle', active: k === 'smart:pomodoro', title: '番茄专注' }),
    railItem({ key: 'smart:stats', ico: 'chart', active: k === 'smart:stats', title: '统计' }),
    `<button class="rail-item" data-act="search" title="搜索" aria-label="搜索">${icon('search-sidebar', 28)}</button>`
  ].join('');

  railFoot.innerHTML = '';

  document.getElementById('rail').querySelectorAll('[data-view]').forEach((node) => {
    node.addEventListener('click', () => {
      if (isNarrowLayout()) {
        document.body.classList.remove('panel-open');
      } else if (!S.settings.panelCollapsed) {
        S.settings.panelCollapsed = true;
        S.touch();
        applyPanelState();
      }
      const [type, ...rest] = node.dataset.view.split(':');
      setView({ type, id: rest.join(':') });
      railMain.querySelector('[aria-current]')?.focus({ preventScroll: true });
    });
  });
  document.querySelectorAll('.rail-item[data-act]').forEach((node) => {
    node.addEventListener('click', () => {
      const act = node.dataset.act;
      if (act === 'tasks') {
        setView(TODAY);
        togglePanel(true);
      }
      if (act === 'search') openSearch();
      if (act === 'settings') openSettings();
      if (act === 'help') {
        menu(node, [
          { label: '在新窗口打开', icon: 'external', onClick: () => window.open(location.href, '_blank') },
          { label: '快捷键', icon: 'layout', onClick: () => openShortcuts() }
        ]);
      }
      if (act === 'sync') toast('数据已保存在本机 data/store.json');
      if (act === 'notice') toast('提醒会在任务时间到达时弹出');
      if (act === 'profile') openSettings();
    });
  });
}

/* -------------------------------- 清单面板 ------------------------------- */
function renderPanel() {
  const k = viewKey();
  const projects = S.projects().filter((p) => !p.isInbox && !p.closed);
  const archivedProjects = S.projects().filter((p) => !p.isInbox && p.closed);
  const tags = S.tagNames();
  const filters = S.state.filters || [];
  const collapsedGroups = S.settings.panelGroups || {};

  const row = (key, name, opts = {}) => {
    const active = k === key;
    return `<div class="p-item${active ? ' active' : ''}" data-view="${esc(key)}">
      ${opts.calendarLabel ? `<span class="p-ico">${datedCalendarIcon(opts.calendarLabel)}</span>` : opts.emoji ? `<span class="p-emoji" aria-hidden="true">${esc(opts.emoji)}</span>` : opts.ico ? `<span class="p-ico">${icon(opts.ico, 18)}</span>` : ''}
      <button class="p-name" ${active ? 'aria-current="page"' : ''}>${esc(name)}</button>
      ${opts.count ? `<span class="p-count">${opts.count}</span>` : ''}
      ${opts.more ? `<button class="p-more" data-more="${esc(opts.more)}" aria-label="更多操作：${esc(name)}">${icon('more', 15)}</button>` : ''}
    </div>`;
  };

  const group = (key, label, action, body, collapsible = false) => {
    const collapsed = collapsible && (collapsedGroups[key] ?? (key === 'archive'));
    return `<div class="p-group${collapsible ? ' p-group-collapsible' : ''}${collapsed ? ' is-collapsed' : ''}" data-group="${key}">
      <div class="p-group-head">
        ${collapsible
          ? `<button class="p-group-toggle" type="button" data-group-toggle="${key}" aria-expanded="${!collapsed}">
              <span class="p-group-caret">${icon('chevronDown', 14)}</span>
              <span class="label">${label}</span>
            </button>`
          : `<span class="label">${label}</span>`}
        ${action ? `<button class="icon-btn" data-act="${action}" title="${action === 'add-project' ? '新建清单' : action === 'add-tag' ? '新建标签' : '新建过滤器'}">${icon('plus', 15)}</button>` : ''}
      </div>
      <div class="p-group-body">${body}</div>
    </div>`;
  };

  const today = new Date();
  panelNav.innerHTML = `
    ${row('smart:inbox', '收集箱', { ico: 'inbox', count: S.byProject(S.inboxId()).length })}
    ${row('smart:today', '今天', { calendarLabel: today.getDate(), count: S.todayTasks().length })}
    ${row('smart:week', SMART.week.name, { ico: SMART.week.ico, count: S.weekTasks().length })}
    <div class="p-sep"></div>

    ${group('projects', '清单', 'add-project', projects
        .map((p) =>
          row('project:' + p.id, nameOfProject(p.name), {
            emoji: emojiOfName(p.name),
            ico: 'list',
            count: S.byProject(p.id).length,
            more: p.id
          })
        )
        .join('') || '<div class="p-empty">暂无清单</div>', true)}

    ${group('tags', '标签', 'add-tag',
        tags.length
          ? tags
              .map((t) => row('tag:' + t, '#' + t, { count: S.tasksWithTag(t).length, more: 't:' + t }))
              .join('')
          : '<div class="p-empty">暂无标签</div>', true)}

    ${group('filters', '过滤器', 'add-filter',
        filters.length
          ? filters.map((f) => row('filter:' + f.id, f.name, { ico: 'filter', count: S.applyFilter(f.id).length, more: 'f:' + f.id })).join('')
          : '<div class="p-empty">暂无过滤器</div>', true)}`;
  panelNav.innerHTML += archivedProjects.length
    ? group('archived', '已归档', '', archivedProjects.map((p) => row('project:' + p.id, nameOfProject(p.name), {
          emoji: emojiOfName(p.name),
          count: S.byProject(p.id).length,
          more: p.id
        })).join(''))
    : '';

  const counts = { abandoned: S.abandonedTasks().length, completed: S.completedTasks().length, trash: S.trashTasks().length };
  panelFoot.innerHTML = group('archive', '归档与恢复', '', ARCHIVE.map(id =>
    row('smart:' + id, SMART[id].name, { ico: SMART[id].ico, count: counts[id] })
  ).join(''), true);

  panelEl.querySelectorAll('.p-item[data-view]').forEach((node) => {
    const name = node.querySelector('.p-name');
    name.addEventListener('mouseenter', () => {
      if (name.scrollWidth > name.clientWidth) name.title = name.textContent;
      else name.removeAttribute('title');
    });
    node.addEventListener('click', (e) => {
      if (e.target.closest('[data-more]')) return;
      const [type, ...rest] = node.dataset.view.split(':');
      setView({ type, id: rest.join(':') });
      const target = isNarrowLayout() ? topPanel.querySelector('[data-act="panel"]') : panelEl.querySelector('[aria-current]');
      target?.focus({ preventScroll: true });
    });
  });

  panelEl.querySelectorAll('[data-group-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.groupToggle;
      const collapsed = btn.getAttribute('aria-expanded') === 'true';
      S.settings.panelGroups[key] = collapsed;
      S.touch();
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.closest('.p-group')?.classList.toggle('is-collapsed', collapsed);
    });
  });

  panelEl.querySelectorAll('[data-more]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const v = btn.dataset.more;
      if (v.startsWith('f:')) openFilterMenu(v.slice(2), btn);
      else if (v.startsWith('t:')) openTagMenu(v.slice(2), btn);
      else openProjectMenu(v, btn);
    })
  );

  panelNav.querySelector('[data-act="add-project"]')?.addEventListener('click', () => newProjectDialog());
  panelNav.querySelector('[data-act="add-filter"]')?.addEventListener('click', () => editFilter(null));
  panelNav.querySelector('[data-act="add-tag"]')?.addEventListener('click', async () => {
    const name = await promptDialog({ title: '新建标签', placeholder: '标签名' });
    if (name) {
      S.addTag(name);
      refreshAll();
    }
  });

  // 清单拖拽排序
  let dragPid = null;
  panelNav.querySelectorAll('.p-item[data-view^="project:"]').forEach((node) => {
    node.draggable = true;
    node.addEventListener('dragstart', (e) => {
      dragPid = node.dataset.view.split(':')[1];
      e.dataTransfer.effectAllowed = 'move';
    });
    node.addEventListener('dragover', (e) => {
      e.preventDefault();
      node.classList.add('drag-over');
    });
    node.addEventListener('dragleave', () => node.classList.remove('drag-over'));
    node.addEventListener('drop', (e) => {
      e.preventDefault();
      node.classList.remove('drag-over');
      const target = node.dataset.view.split(':')[1];
      if (dragPid && dragPid !== target) {
        S.reorderProjects(dragPid, target);
        renderPanel();
      }
    });
  });
}

/* -------------------------------- 顶栏 -------------------------------- */
function currentMeta() {
  if (view.type === 'smart') return SMART[view.id] || { name: '任务', ico: 'list' };
  if (view.type === 'project') {
    const p = S.project(view.id);
    return { name: p ? p.name : '清单', ico: null, color: p ? p.color : null };
  }
  if (view.type === 'tag') return { name: '#' + view.id, ico: 'tag' };
  if (view.type === 'filter') {
    const f = S.state.filters.find((x) => x.id === view.id);
    return { name: f ? f.name : '过滤器', ico: 'filter' };
  }
  return { name: '任务', ico: 'list' };
}

function renderTopbar() {
  const meta = currentMeta();
  topName.textContent = meta.name;

  const fullWidth = view.type === 'smart' && FULL_WIDTH.includes(view.id);
  const n = view.type === 'smart' && view.id === 'completed' ? S.completedTasks().length
    : view.type === 'smart' && view.id === 'abandoned' ? S.abandonedTasks().length
    : view.type === 'smart' && view.id === 'trash' ? S.trashTasks().length
    : view.type === 'smart' && view.id === 'matrix' ? S.tasks().length
    : view.type === 'smart' && view.id === 'today' ? S.todayTasks().length
    : fullWidth ? 0 : collectTasks(view, ctx).length;
  topCount.textContent = n ? n : '';

  const actions = [];
  const taskView = !(view.type === 'smart' && FULL_WIDTH.includes(view.id));
  const panelExpanded = isNarrowLayout()
    ? document.body.classList.contains('panel-open')
    : !S.settings.panelCollapsed;
  const railCollapsed = Boolean(S.settings.railCollapsed);
  const railToggleLabel = railCollapsed ? '展开主导航' : '收起主导航';
  topPanel.innerHTML = `<button class="icon-btn tb-rail-toggle" data-act="rail-toggle" title="${railToggleLabel}" aria-label="${railToggleLabel}" aria-expanded="${!railCollapsed}">${icon('chevronsHorizontal', 18)}</button>`;
  if (taskView) {
    topPanel.insertAdjacentHTML('beforeend', `<button class="icon-btn tb-panel-toggle" data-act="panel" title="${panelExpanded ? '收起侧边栏' : '展开侧边栏'}" aria-expanded="${panelExpanded}">${icon('layout', 20)}</button>`);
  }
  if (searchOrigin) {
    topPanel.insertAdjacentHTML('beforeend', `<button class="icon-btn" data-back title="返回原视图">${icon('chevronLeft', 20)}</button>`);
    topPanel.querySelector('[data-back]').onclick = () => setView(searchOrigin);
  }
  if (!fullWidth) {
    if (getViewMode() === 'list' && !(view.type === 'smart' && ARCHIVE.includes(view.id))) {
      actions.push(`<button class="icon-btn${selecting ? ' active' : ''}" data-act="select" title="多选任务" aria-pressed="${selecting}">${icon('checkCircle', 20)}</button>`);
    }
    actions.push(`<button class="icon-btn" data-act="display" title="显示设置">${icon('display', 20)}</button>`);
    actions.push(`<button class="icon-btn" data-act="sort" title="排序">${icon('sort', 20)}</button>`);
    actions.push(`<button class="icon-btn" data-act="more" title="更多">${icon('more', 20)}</button>`);
  }
  topActions.innerHTML = actions.join('');
  topActions.querySelector('[data-act="select"]')?.addEventListener('click', () => {
    if (selectedTaskId) closeTask();
    selecting = !selecting;
    refreshAll();
    topActions.querySelector('[data-act="select"]').focus();
  });

  topActions.querySelector('[data-act="display"]')?.addEventListener('click', () => openDisplaySettings());
  topPanel.querySelector('[data-act="rail-toggle"]')?.addEventListener('click', () => toggleRail(railCollapsed));
  topPanel.querySelector('[data-act="panel"]')?.addEventListener('click', () => togglePanel(!panelExpanded));
  topActions.querySelector('[data-act="sort"]')?.addEventListener('click', (e) => openSortMenu(e.currentTarget));
  topActions.querySelector('[data-act="more"]')?.addEventListener('click', (e) => openViewMenu(e.currentTarget));

  addbarWrap.classList.toggle('hidden', fullWidth || selecting || S.settings.showAddbar === false);
}

function openSortMenu(anchor) {
  const cur = S.settings.sortMode || 'smart';
  const groupBy = S.settings.groupBy || 'time';
  menu(anchor, [
    {
      label: '分组', icon: 'rows', hint: { time: '时间', list: '清单', priority: '四象限', tag: '标签', none: '不分组' }[groupBy],
      onClick: (e) => {
        const box = menu(anchor, [
          { label: '时间', checked: groupBy === 'time', onClick: () => { S.settings.groupBy = 'time'; S.touch(); refreshAll(); } },
          { label: '清单', checked: groupBy === 'list', onClick: () => { S.settings.groupBy = 'list'; S.touch(); refreshAll(); } },
          { label: '四象限', checked: groupBy === 'priority', onClick: () => { S.settings.groupBy = 'priority'; S.touch(); refreshAll(); } },
          { label: '标签', checked: groupBy === 'tag', onClick: () => { S.settings.groupBy = 'tag'; S.touch(); refreshAll(); } },
          { label: '不分组', checked: groupBy === 'none', onClick: () => { S.settings.groupBy = 'none'; S.touch(); refreshAll(); } }
        ]);
      }
    },
    {
      label: '排序', icon: 'sort', hint: { smart: '智能', due: '时间', priority: '四象限', created: '创建时间', title: '标题', manual: '手动' }[cur],
      onClick: () => {
        menu(anchor, [
          { label: '智能', checked: cur === 'smart', onClick: () => { S.settings.sortMode = 'smart'; S.touch(); refreshAll(); } },
          { label: '时间', checked: cur === 'due', onClick: () => { S.settings.sortMode = 'due'; S.touch(); refreshAll(); } },
          { label: '四象限', checked: cur === 'priority', onClick: () => { S.settings.sortMode = 'priority'; S.touch(); refreshAll(); } },
          { label: '创建时间', checked: cur === 'created', onClick: () => { S.settings.sortMode = 'created'; S.touch(); refreshAll(); } },
          { label: '标题', checked: cur === 'title', onClick: () => { S.settings.sortMode = 'title'; S.touch(); refreshAll(); } },
          { label: '手动', checked: cur === 'manual', onClick: () => { S.settings.sortMode = 'manual'; S.touch(); refreshAll(); } }
        ]);
      }
    },
    {
      label: '顺序', icon: 'sortAsc', hint: S.settings.sortReverse ? '从新到旧' : '从旧到新',
      onClick: () => { S.settings.sortReverse = !S.settings.sortReverse; S.touch(); refreshAll(); }
    }
  ]);
}

function openViewMenu(anchor) {
  const items = [];
  if (view.type !== 'smart' || !ARCHIVE.includes(view.id)) {
    const mode = getViewMode();
    items.push({ label2: '视图' });
    items.push({
      icons: [
        { ico: 'list', active: mode === 'list', title: '列表视图', run: () => { setViewMode('list'); refreshAll(); } },
        { ico: 'kanban', active: mode === 'kanban', title: '看板视图', run: () => { setViewMode('kanban'); refreshAll(); } }
      ]
    });
    items.push({ sep: true });
    if (mode === 'kanban') {
      items.push({ label: '显示空列', checked: S.settings.showEmptyColumns, onClick: () => {
        S.settings.showEmptyColumns = !S.settings.showEmptyColumns;
        S.touch();
        refreshAll();
      } });
    }
    items.push({
      label: S.settings.showCompleted ? '隐藏已完成' : '显示已完成',
      icon: 'checkCircle',
      onClick: () => { S.settings.showCompleted = !S.settings.showCompleted; S.touch(); refreshAll(); }
    });
  }
  items.push({ label: SMART.all.name, icon: SMART.all.ico, checked: viewKey() === 'smart:all', onClick: () => setView({ type: 'smart', id: 'all' }) });
  items.push({ label: '打印', icon: 'printer', hint: '打印标题和内容', onClick: () => window.print() });
  items.push({ sep: true });
  if (view.type === 'project') {
    const p = S.project(view.id);
    items.push({ label: '编辑清单', icon: 'edit', onClick: () => projectDialog(p) });
    items.push({ label: '删除清单', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog({ title: '删除清单', message: `删除「${p.name}」？其中的任务会移入垃圾桶。`, danger: true, okText: '删除' })) {
        S.removeProject(p.id);
        setView({ type: 'smart', id: 'today' });
      }
    } });
  } else if (view.type === 'smart' && view.id === 'completed') {
    items.push({ label: '清除全部已完成', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog({ title: '清除已完成', message: '将永久删除所有已完成任务，确定吗？', danger: true, okText: '清除' })) {
        S.state.tasks = S.state.tasks.filter((t) => t.status !== 2);
        S.touch();
        refreshAll();
      }
    } });
  } else if (view.type === 'smart' && view.id === 'trash') {
    items.push({ label: '清空垃圾桶', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog({ title: '清空垃圾桶', message: '将永久删除垃圾桶中的任务，确定吗？', danger: true, okText: '清空' })) {
        S.state.tasks = S.state.tasks.filter((t) => !t.deleted);
        S.touch();
        refreshAll();
      }
    } });
  } else {
    items.push({ label: '新建清单', icon: 'plus', onClick: () => newProjectDialog() });
    items.push({ sep: true });
    items.push({ label: '设置', icon: 'settings', onClick: () => openSettings() });
  }
  menu(anchor, items, { align: 'right', width: 190 });
}

function openShortcuts() {
  const rows = (list) => list.map(([k, v]) => `<div class="ks-row"><span>${esc(k)}</span><kbd>${esc(v)}</kbd></div>`).join('');
  const m = modal({
    title: '快捷键',
    width: 400,
    className: 'ks-modal',
    body: `<div class="ks-group"><div class="ks-h">通用</div>
        ${rows([['保存', 'Ctrl+S'], ['关闭弹窗或详情', 'Esc'], ['打印', 'Ctrl+P'], ['打开指令菜单', 'Ctrl+K'], ['搜索', 'Ctrl+F'], ['快捷键', '?']])}
      </div>
      <div class="ks-group"><div class="ks-h">添加任务</div>
        ${rows([['快速添加', 'Alt+Shift+A'], ['聚焦添加栏', 'Q'], ['返回今天', 'T']])}
      </div>`
  });
}

function openDisplaySettings() {
  const m = modal({
    title: '显示设置',
    width: 520,
    className: 'display-modal',
    body: `<div class="ds-card">
        <span class="ds-label">日期显示为</span>
        <button class="ds-select" id="ds-date">
          <span id="ds-date-val">${S.settings.dateFormat === 'due' ? '截止时间' : '任务时间'}</span>
          ${icon('chevronDown', 15)}
        </button>
      </div>
      <div class="ds-card">
        <div class="ds-card-title">任务详情样式</div>
        <div class="ds-card-sub">左键点击任务时，详情会出现在窗口右侧；窗口宽度不足 1180px 时自动改为弹窗显示。</div>
        <div class="ds-styles" id="ds-styles">
          <button data-s="sidebar" class="${S.settings.detailStyle !== 'popover' ? 'on' : ''}">
            <div class="ds-thumb sidebar">
              <div class="th-rail"></div>
              <div class="th-list"></div>
              <div class="th-side"></div>
            </div>
            <span class="ds-name">侧边栏</span>
            <span class="ds-check">${icon('check', 12)}</span>
          </button>
          <button data-s="popover" class="${S.settings.detailStyle === 'popover' ? 'on' : ''}">
            <div class="ds-thumb popover">
              <div class="th-rail"></div>
              <div class="th-list"></div>
              <div class="th-pop"></div>
            </div>
            <span class="ds-name">弹窗</span>
            <span class="ds-check">${icon('check', 12)}</span>
          </button>
        </div>
      </div>`,
    footer: ''
  });

  const paint = () => {
    const pop = S.settings.detailStyle === 'popover';
    m.box.querySelectorAll('#ds-styles button').forEach((b) => b.classList.toggle('on', (b.dataset.s === 'popover') === pop));
  };

  m.box.querySelectorAll('#ds-styles button').forEach((b) =>
    b.addEventListener('click', () => {
      S.settings.detailStyle = b.dataset.s;
      S.touch();
      void S.save();
      paint();
      detailEl.classList.toggle('popover', isPopover());
      if (selectedTaskId) {
        renderDetail(detailEl, ctx);
        positionDetail();
      } else {
        closeTask();
      }
    })
  );

  m.box.querySelector('#ds-date').addEventListener('click', (e) => {
    menu(e.currentTarget, [
      { label: '任务时间', checked: S.settings.dateFormat !== 'due', onClick: () => { S.settings.dateFormat = 'task'; S.touch(); m.box.querySelector('#ds-date-val').textContent = '任务时间'; refreshAll(); } },
      { label: '截止时间', checked: S.settings.dateFormat === 'due', onClick: () => { S.settings.dateFormat = 'due'; S.touch(); m.box.querySelector('#ds-date-val').textContent = '截止时间'; refreshAll(); } }
    ], { align: 'right' });
  });
}

/* -------------------------------- 内容 -------------------------------- */
function renderContent() {
  contentEl.innerHTML = '';
  const mode = getViewMode();
  if (view.type === 'smart') {
    if (view.id === 'calendar') return renderCalendar(contentEl, ctx);
    if (view.id === 'matrix') return renderMatrix(contentEl, ctx);
    if (view.id === 'pomodoro') return renderPomodoro(contentEl, ctx);
    if (view.id === 'stats') return renderStats(contentEl, ctx);
  }
  if (mode === 'kanban') return renderKanban(contentEl, ctx);
  return renderList(contentEl, ctx);
}

function refreshAll() {
  if (getViewMode() === 'kanban') selecting = false;
  // 官方：四象限视图整页底色 #fafafa，标题为 20px/600
  const isMatrix = view.type === 'smart' && view.id === 'matrix';
  document.body.classList.toggle('view-matrix', isMatrix);
  // 供 CSS 判断「当前是画布类页面还是内容列页面」
  document.body.dataset.view = view.type === 'smart' ? view.id : view.type;
  document.body.dataset.mode = getViewMode();
  renderRail();
  renderPanel();
  applyPanelState();
  renderTopbar();
  viewTools.innerHTML = '';
  renderContent();
  renderDetail(detailEl, ctx);
}

function setView(v, fromSearch = false) {
  const valid =
    (v.type === 'smart' && Object.hasOwn(SMART, v.id)) ||
    (v.type === 'project' && Boolean(S.project(v.id))) ||
    (v.type === 'tag' && S.tagNames().includes(v.id)) ||
    (v.type === 'filter' && (S.state.filters || []).some((filter) => filter.id === v.id));
  if (!valid) return;
  searchOrigin = fromSearch && viewKey(v) !== viewKey() ? view : null;
  document.body.classList.remove('panel-open');
  closeImmersive();
  selecting = false;
  view = v;
  searchQuery = '';
  saveView();
  if (v.type === 'smart' && FULL_WIDTH.includes(v.id)) selectedTaskId = null;
  refreshAll();
}

function isPopover() {
  return window.innerWidth < 1180 || S.settings.detailStyle !== 'sidebar';
}

function positionDetail() {
  if (!selectedTaskId || detailEl.classList.contains('hidden')) return;
  if (!isPopover()) {
    // 侧边栏模式：由 flex 布局常驻右侧，不参与绝对定位
    detailEl.style.left = '';
    detailEl.style.top = '';
    detailEl.style.width = '';
    detailEl.style.maxHeight = '';
    return;
  }
  const row = contentEl.querySelector(
    `.task-row[data-id="${selectedTaskId}"], .kb-card[data-id="${selectedTaskId}"]`
  );
  const W = window.innerWidth;
  const H = window.innerHeight;
  const cw = detailEl.offsetWidth || 430;
  const ch = detailEl.offsetHeight || 520;
  let left;
  let top;
  if (row) {
    const r = row.getBoundingClientRect();
    // 浮层贴在行左侧，向上对齐；空间不足时贴右
    left = r.left + 96;
    top = r.top - 46;
    if (left + cw > W - 16) left = Math.max(16, r.left - cw + 60);
  } else {
    left = (W - cw) / 2;
    top = 90;
  }
  left = Math.max(12, Math.min(left, W - cw - 12));
  top = Math.max(12, Math.min(top, H - ch - 12));
  detailEl.style.left = left + 'px';
  detailEl.style.top = top + 'px';
}

function openTask(id, opts = {}) {
  clearTimeout(detailCloseTimer);
  detailEl.classList.remove('closing');
  const same = selectedTaskId === id;
  selectedTaskId = id;
  if (!same) mdPreview = true;
  detailEl.classList.toggle('popover', isPopover());
  renderDetail(detailEl, ctx);
  positionDetail();
  contentEl.querySelectorAll('.selected').forEach((r) => r.classList.remove('selected'));
  const row = contentEl.querySelector(`.task-row[data-id="${id}"], .kb-card[data-id="${id}"]`);
  if (row) row.classList.add('selected');
  if (opts.keyboard) detailEl.querySelector('.dc-date')?.focus({ preventScroll: true });
  if (opts.focusTitle) {
    setTimeout(() => {
      const ta = detailEl.querySelector('.dc-title');
      if (ta) { ta.focus(); ta.select(); }
    }, 40);
  }
  if (opts.focusSub) {
    setTimeout(() => detailEl.querySelector('[data-subadd]')?.focus(), 40);
  }
}

function closeTask() {
  const returnFocus = detailEl.contains(document.activeElement);
  const title = contentEl.querySelector('.task-row.selected .task-title, .kb-card.selected .kb-title');
  S.pruneEmpty();
  selectedTaskId = null;
  contentEl.querySelectorAll('.selected').forEach((r) => r.classList.remove('selected'));
  if (returnFocus) title?.focus({ preventScroll: true });

  clearTimeout(detailCloseTimer);
  if (detailEl.classList.contains('hidden')) return;
  detailEl.classList.add('closing');
  const finish = () => {
    if (!detailEl.classList.contains('closing')) return;
    detailEl.classList.remove('closing');
    detailEl.classList.add('hidden');
    detailEl.innerHTML = '';
  };
  detailCloseTimer = setTimeout(finish, 280);
}

/* ------------------------------ 任务菜单 ------------------------------ */
function openTaskMenu(id, anchor) {
  lastMenuAnchor = anchor;
  menu(anchor, taskMenuItems(id, ctx), { align: 'right' });
}
function openPrioMenu(id) {
  const t = S.task(id);
  const a = lastMenuAnchor;
  setTimeout(() => {
    menu(a, QUADRANTS.map((quadrant) => ({
      label: quadrant.title,
      icon: `priority-${quadrant.priority}`,
      checked: (t.priority || 0) === quadrant.priority,
      onClick: () => { S.updateTask(id, { priority: quadrant.priority }); refreshAll(); }
    })));
  }, 0);
}
function openMoveMenu(id) {
  const t = S.task(id);
  const a = lastMenuAnchor;
  setTimeout(() => {
    menu(a, S.projects().map((p) => ({
      label: p.name, icon: 'folder', checked: p.id === t.projectId,
      onClick: () => { S.moveToProject(id, p.id); refreshAll(); }
    })));
  }, 0);
}
function openQuickDate(id) {
  const t = S.task(id);
  const a = lastMenuAnchor;
  setTimeout(() => {
    datePicker(a, { value: t.dueDate, allDay: t.allDay, onPick: (ts, allDay) => { S.updateTask(id, { dueDate: ts, allDay }); refreshAll(); } });
  }, 0);
}
function duplicateTask(id) {
  const t = S.task(id);
  if (!t) return;
  copyTaskTree(t, { title: t.title + '（副本）', status: 0, completedTime: null, abandoned: false, abandonedTime: null });
  refreshAll();
  toast('已复制任务');
}

function copyTaskTree(source, overrides = {}) {
  const { id: _id, ...base } = source;
  const now = Date.now();
  const copy = S.addTask(Object.assign({}, base, { createdTime: now, modifiedTime: now }, overrides));
  for (const child of S.children(source.id)) {
    copyTaskTree(child, { parentId: copy.id, projectId: copy.projectId });
  }
  return copy;
}
function exitTask(id, effect, commit, close = false) {
  let result;
  animateTaskExit(contentEl, id, effect, () => {
    result = commit();
    if (close && selectedTaskId === id) closeTask();
    refreshAll();
  });
  return result;
}

async function purgeTask(id) {
  if (await confirmDialog({ title: '彻底删除', message: '该任务将被永久删除，无法恢复。', danger: true, okText: '删除' })) {
    exitTask(id, 'burn', () => S.purgeTask(id), true);
  }
}

/* ---------------------------- 右键菜单支撑 ---------------------------- */
/* 标签二级菜单：已有标签勾选 + 新建 */
function tagMenuItems(id) {
  const t = S.task(id);
  if (!t) return [];
  const names = S.tagNames();
  const cur = t.tags || [];
  const list = names.map((n) => ({
    label: '#' + n,
    icon: 'tag',
    checked: cur.includes(n),
    onClick: () => {
      const next = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n];
      S.updateTask(id, { tags: next });
      refreshAll();
    }
  }));
  list.push({ sep: true });
  list.push({
    label: '新建标签…',
    icon: 'plus',
    onClick: async () => {
      const v = await promptDialog({ title: '新建标签', placeholder: '标签名', okText: '添加' });
      if (!v) return;
      S.updateTask(id, { tags: [...cur.filter((x) => x !== v), v] });
      refreshAll();
    }
  });
  return list;
}

function startFocus(id, minutes) {
  const t = S.task(id);
  if (!t) return;
  startFocusOn(id, minutes);
  setView({ type: 'smart', id: 'pomodoro' });
  refreshAll();
}

/* ------------------------------ 快速添加 ------------------------------ */
function currentProjectId() {
  return view.type === 'project' ? view.id : S.inboxId();
}

function tauriWindow() {
  return window.__TAURI__?.window?.getCurrentWindow?.() || null;
}

async function hideQuickWindow() {
  const current = tauriWindow();
  if (current) await current.hide();
  else quickApp?.classList.add('hidden');
}

function clearQuickInput(input, hint) {
  input.value = '';
  hint.innerHTML = '';
}

function addQuickTask(text, opts = {}) {
  const p = parseQuickAdd(text);
  let projectId = opts.projectId || currentProjectId();
  if (p.projectName) {
    const found = S.projects().find((x) => x.name === p.projectName || x.name.includes(p.projectName));
    if (found) projectId = found.id;
  }
  let dueDate = p.dueDate;
  if (dueDate == null && opts.dueDate) dueDate = opts.dueDate.ts;
  if (!dueDate && !quickMode && view.type === 'smart' && (view.id === 'today' || view.id === 'week')) {
    dueDate = startOfDay().getTime();
  }
  const allDay = p.dueDate != null ? p.allDay : opts.dueDate ? opts.dueDate.allDay : p.allDay;
  for (const g of p.tags) S.addTag(g);
  return S.addTask({ title: p.title || text, projectId, priority: p.priority, dueDate, allDay, repeat: p.repeat, tags: p.tags, startDate: dueDate });
}

/* 新建行上的日期：只作用于下一次添加；文字里显式写了日期以文字为准 */
let qaDue = null;

function qaDateText(ts) {
  const d = new Date(ts);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - startOfDay()) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  if (diff === -1) return '昨天';
  if (d.getFullYear() === new Date().getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function paintQaDate() {
  if (!qaDateBtn) return;
  qaDateBtn.classList.toggle('on', !!qaDue);
  qaDateBtn.innerHTML = `${icon('calendar', 13)}<span>${qaDue ? esc(qaDateText(qaDue.ts)) : '日期'}</span>`;
}

function resetQaDue() {
  qaDue = null;
  paintQaDate();
}

paintQaDate();

qaDateBtn.addEventListener('click', () => {
  datePicker(qaDateBtn, {
    value: qaDue ? qaDue.ts : null,
    allDay: qaDue ? qaDue.allDay : true,
    onPick: (ts, allDay) => {
      qaDue = ts ? { ts, allDay } : null;
      paintQaDate();
      qaInput.focus();
    }
  });
});

qaInput.addEventListener('input', () => {
  const p = parseQuickAdd(qaInput.value);
  const bits = describeParse(p);
  qaHint.innerHTML = bits.map((b) => `<span class="chip ${b.cls}">${esc(b.text)}</span>`).join('');
});

qaInput.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape') {
    qaInput.value = '';
    qaHint.innerHTML = '';
    resetQaDue();
    qaInput.blur();
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    const raw = qaInput.value.trim();
    if (!raw) return;
    const t = addQuickTask(raw, { dueDate: qaDue });
    clearQuickInput(qaInput, qaHint);
    resetQaDue();
    refreshAll();
    if (t && (e.ctrlKey || e.metaKey)) openTask(t.id, { focusTitle: true });
    qaInput.focus();
  }
});

async function bindQuickMode() {
  if (!quickInput || !quickHint) return;
  document.querySelector('#quick-add-app .qa-plus').innerHTML = icon('plus', 18);
  const updateHint = () => {
    const bits = describeParse(parseQuickAdd(quickInput.value));
    quickHint.innerHTML = bits.map((b) => `<span class="chip ${b.cls}">${esc(b.text)}</span>`).join('');
  };
  let saving = false;
  const toggle = () => {
    quickApp.classList.remove('hidden');
    quickInput.focus();
  };
  quickInput.addEventListener('input', updateHint);
  quickApp.addEventListener('mousedown', (e) => {
    if (e.target === quickApp && !saving) hideQuickWindow().catch(console.error);
  });
  quickInput.addEventListener('keydown', async (e) => {
    if (e.isComposing || e.keyCode === 229 || saving) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      clearQuickInput(quickInput, quickHint);
      await hideQuickWindow().catch(console.error);
      return;
    }
    if (e.key !== 'Enter' || !quickInput.value.trim()) return;
    e.preventDefault();
    saving = true;
    quickInput.readOnly = true;
    try {
      await S.init();
      const lastView = tauriWindow() ? loadView() : null;
      const projectId = lastView?.type === 'project' && S.project(lastView.id) ? lastView.id : S.inboxId();
      const task = addQuickTask(quickInput.value.trim(), { projectId });
      if (!(await S.save())) throw new Error('任务未保存');
      clearQuickInput(quickInput, quickHint);
      const tags = S.state.tags.filter((tag) => task.tags.includes(tag.name));
      window.__TAURI__?.event?.emitTo('main', 'quick-add-saved', { task, tags }).catch(console.error);
      await hideQuickWindow().catch(console.error);
    } catch (err) {
      console.error(err);
      quickHint.textContent = '保存失败，请重试';
    } finally {
      quickInput.readOnly = false;
      saving = false;
    }
  });
  if (window.__TAURI__?.event?.listen) {
    await window.__TAURI__.event.listen('quick-add-toggle', toggle);
  }
  window.addEventListener('focus', toggle);
  toggle();
}

async function bindMainTauriEvents() {
  if (!window.__TAURI__?.event?.listen) return;
  let closing = false;
  await tauriWindow().onCloseRequested(async (event) => {
    if (closing) return event.preventDefault();
    closing = true;
    if (!(await S.save())) {
      event.preventDefault();
      closing = false;
    }
  });
  await window.__TAURI__.event.listen('quick-add-saved', ({ payload: { task, tags } }) => {
    if (!S.task(task.id)) {
      S.state.tasks.push(task);
      S.base.tasks.push({ ...task });
    }
    for (const tag of tags) {
      if (S.state.tags.some((item) => item.id === tag.id)) continue;
      S.state.tags.push(tag);
      S.base.tags.push({ ...tag });
    }
    renderPanel();
    ctx.refreshList();
    toast('任务已添加');
  });
}

/* ------------------------------ 快捷键 ------------------------------ */
const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

document.addEventListener('keydown', (e) => {
  if (quickMode) return;
  const mod = e.ctrlKey || e.metaKey;
  if ((e.altKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) ||
      (!tauriWindow() && e.ctrlKey && e.shiftKey && e.code === 'Space')) {
    e.preventDefault();
    addbarWrap.classList.remove('hidden');
    qaInput.focus();
    return;
  }
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); openSearch(); return; }
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); S.save().then(() => toast('已保存')); return; }
  if (e.key === 'Escape') {
    if (document.body.classList.contains('panel-open')) {
      return togglePanel(false);
    }
    if (!document.getElementById('palette').classList.contains('hidden')) return closePalette();
    if (document.querySelector('.search-panel')) return closeSearch();
    if (document.getElementById('modal-root').children.length) return;
    if (selectedTaskId) return closeTask();
    if (selecting) {
      ctx.endSelection();
      return topActions.querySelector('[data-act="select"]')?.focus();
    }
    return;
  }
  if (isTyping(document.activeElement)) return;
  if (mod || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 't') setView({ type: 'smart', id: 'today' });
  else if (k === 'q') { addbarWrap.classList.remove('hidden'); qaInput.focus(); }
  else if (k === '/') { e.preventDefault(); openSearch(); }
  else if (k === 'delete' || k === 'backspace') {
    if (selectedTaskId) ctx.deleteTask(selectedTaskId);
  }
});

/* ------------------------------ 指令菜单 ------------------------------ */
let paletteItems = [];
let paletteIndex = 0;

function openPalette() {
  const box = document.getElementById('palette');
  box.classList.remove('hidden');
  box.innerHTML = `<input class="palette-input" placeholder="搜索任务、清单，或输入指令…" /><div class="palette-list"></div>`;
  const input = box.querySelector('input');
  input.focus();
  const render = (q = '') => {
    paletteItems = buildPalette(q);
    paletteIndex = 0;
    const list = box.querySelector('.palette-list');
    if (!paletteItems.length) { list.innerHTML = `<div class="palette-empty">没有匹配项</div>`; return; }
    list.innerHTML = paletteItems
      .map((it, i) => `<div class="palette-item${i === 0 ? ' on' : ''}" data-i="${i}">
        <span class="pi-ico">${icon(it.icon || 'list', 17)}</span><span>${esc(it.label)}</span>
        <span class="pi-hint">${esc(it.hint || '')}</span></div>`)
      .join('');
    list.querySelectorAll('.palette-item').forEach((node) =>
      node.addEventListener('click', () => {
        const it = paletteItems[+node.dataset.i];
        closePalette();
        it.run();
      })
    );
  };
  input.addEventListener('input', () => render(input.value.trim()));
  input.addEventListener('keydown', (e) => {
    const list = box.querySelector('.palette-list');
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(paletteItems.length - 1, paletteIndex + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(0, paletteIndex - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const it = paletteItems[paletteIndex];
      if (it) { closePalette(); it.run(); }
      return;
    } else if (e.key === 'Escape') return closePalette();
    else return;
    list.querySelectorAll('.palette-item').forEach((n, i) => n.classList.toggle('on', i === paletteIndex));
    list.querySelector('.palette-item.on')?.scrollIntoView({ block: 'nearest' });
  });
  render('');
}
function closePalette() {
  const el = document.getElementById('palette');
  el.classList.add('hidden');
  el.innerHTML = '';
}
function buildPalette(q) {
  const items = [];
  for (const [id, meta] of Object.entries(SMART)) {
    items.push({ label: meta.name, icon: meta.ico, hint: '前往', run: () => setView({ type: 'smart', id }) });
  }
  items.push({ label: '新建任务', icon: 'plus', hint: 'Alt+Shift+A', run: () => { addbarWrap.classList.remove('hidden'); qaInput.focus(); } });
  items.push({ label: '新建清单', icon: 'folder', run: () => newProjectDialog() });
  items.push({ label: '设置', icon: 'settings', run: () => openSettings() });
  if (q) {
    const ql = q.toLowerCase();
    for (const t of S.rootTasks().filter((t) => t.title.toLowerCase().includes(ql)).slice(0, 8)) {
      items.push({ label: t.title, icon: 'check', hint: t.dueDate ? dateLabel(t).text : '任务', run: () => openTask(t.id) });
    }
    return items.filter((it) => it.label.toLowerCase().includes(ql) || (it.hint || '').includes(q));
  }
  return items;
}

/* -------------------------------- 搜索 -------------------------------- */
function openSearch() {
  if (document.querySelector('.search-panel')) return;
  closePalette();
  if (document.body.classList.contains('panel-open')) togglePanel(false);
  const panel = document.createElement('div');
  panel.className = 'search-panel';
  panel.innerHTML = `<div class="search-card">
      <div class="sc-head">
        <span class="sc-ico">${icon('search', 17)}</span>
        <input placeholder="搜索任务、清单或标签" aria-label="搜索任务、清单或标签" />
        <button class="icon-btn" data-close title="关闭搜索">${icon('close', 16)}</button>
      </div>
      <div class="sc-body"></div>
    </div>`;
  document.body.appendChild(panel);
  const input = panel.querySelector('input');
  const body = panel.querySelector('.sc-body');

  const emptyHtml = `<div class="sc-empty">
      <svg width="120" height="100" viewBox="0 0 120 100" fill="none">
        <path d="M28 34c-6 5-9 12-8 20 1 9 7 16 15 19 9 3 19 1 26-5" stroke="#dfe6f5" stroke-width="10" stroke-linecap="round"/>
        <path d="M34 26c8-6 19-6 27 1 8 6 11 17 7 26" stroke="#cfd9ee" stroke-width="6" stroke-linecap="round"/>
        <circle cx="52" cy="50" r="17" stroke="#8fa8d8" stroke-width="3"/>
        <circle cx="52" cy="50" r="7" fill="#4772fa"/>
        <path d="M64 62l11 11" stroke="#8fa8d8" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M86 26l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#c7d4ec"/>
      </svg>
      <div>输入关键词即可搜索</div>
    </div>`;

  const run = (q) => {
    const query = q.trim().toLowerCase();
    if (!query) { body.innerHTML = emptyHtml; return; }
    const matches = text => text.toLowerCase().includes(query);
    const projects = S.projects().filter(p => matches(p.name));
    const tags = S.tagNames().filter(t => matches('#' + t));
    const tasks = S.rootTasks(true).filter(t => matches(`${t.title} ${t.content || ''} ${(t.tags || []).join(' ')}`));
    const group = (label, rows) => rows.length ? `<div class="search-group">${label}</div>${rows.join('')}` : '';
    const result = (type, id, ico, label, hint) => `<button class="palette-item" data-${type}="${esc(id)}">
      <span class="pi-ico">${icon(ico, 17)}</span><span>${esc(label)}</span><span class="pi-hint">${esc(hint)}</span></button>`;
    const html = group('清单', projects.map(p => result('proj', p.id, 'folder', p.name, `${S.byProject(p.id).length} 项`)))
      + group('标签', tags.map(t => result('tag', t, 'tag', '#' + t, `${S.tasksWithTag(t).length} 项`)))
      + group('任务', tasks.map(t => {
        const state = t.abandoned ? SMART.abandoned : t.status === 2 ? SMART.completed : { name: '未完成', ico: 'list' };
        const hint = [state.name, S.project(t.projectId)?.name, dateLabel(t)?.text || '未安排日期'].filter(Boolean).join(' · ');
        return result('task', t.id, state.ico, t.title, hint);
      }));
    body.innerHTML = html || '<div class="palette-empty">没有匹配的任务、清单或标签</div>';
  };

  body.addEventListener('click', e => {
    const item = e.target.closest('button');
    if (!item) return;
    const { task, proj, tag } = item.dataset;
    closeSearch();
    if (task) return openTask(task);
    if (selectedTaskId) closeTask();
    setView(proj ? { type: 'project', id: proj } : { type: 'tag', id: tag }, true);
  });
  input.addEventListener('input', () => run(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      const first = body.querySelector('[data-task],[data-proj],[data-tag]');
      if (first) first.click();
    }
  });
  panel.querySelector('[data-close]').addEventListener('click', closeSearch);
  // 点面板空白处关闭（不再用灰色遮罩，背景保持原样）
  panel.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.search-card')) closeSearch();
  });
  input.focus();
  run('');
}
function closeSearch() {
  document.querySelector('.search-panel')?.remove();
}

/* ------------------------------ 清单操作 ------------------------------ */
function projectDialog(p) {
  const editing = !!p;
  const palette = [
    PROJECT_COLORS[3], PROJECT_COLORS[2], PROJECT_COLORS[6], PROJECT_COLORS[1],
    PROJECT_COLORS[5], PROJECT_COLORS[0], PROJECT_COLORS[4]
  ];
  if (p && p.color && !palette.includes(p.color)) palette.push(p.color);
  let color = p ? p.color : '';
  let vmode = p && p.viewMode === 'kanban' ? 'kanban' : 'list';
  let emo = p ? emojiOfName(p.name) || '📋' : '📋';
  const baseName = p ? nameOfProject(p.name) : '';
  const folder = p && p.folderId ? p.folderId : '';
  const projectType = p && p.projectType ? p.projectType : 'tasks';
  const smartList = p && p.smartList ? p.smartList : 'all';

  const m = modal({
    title: editing ? '编辑清单' : '添加清单',
    width: 450,
    className: 'proj-modal',
    body: `<div class="pm-row">
        <div class="pm-name">
          <span class="pm-emoji">${icon('list', 18)}</span>
          <input class="input" id="p-name" placeholder="名称" value="${esc(baseName)}" />
        </div>
      </div>
      <div class="pm-row">
        <div class="pm-label">颜色</div>
        <div class="swatches" id="p-colors">
          <span class="swatch none" data-c="" title="无颜色">${icon('close', 12)}</span>
          ${palette.map((c) => `<span class="swatch" data-c="${c}" style="background:${c}"></span>`).join('')}
          <span class="swatch random" data-random title="随机颜色"></span>
        </div>
      </div>
      <div class="pm-row">
        <div class="pm-label">视图</div>
        <div class="pm-views" id="p-view">
          <button data-v="list" title="列表">${icon('list', 18)}</button>
          <button data-v="kanban" title="看板">${icon('kanban', 18)}</button>
          <button type="button" disabled title="时间线视图（暂未开放）">${icon('timeline', 18)}<span class="pm-new-dot"></span></button>
        </div>
      </div>
      <div class="pm-row">
        <label class="pm-label" for="p-folder">文件夹</label>
        <select class="pm-select" id="p-folder" data-value="${esc(folder)}">
          <option value="">无</option>
        </select>
      </div>
      <div class="pm-row">
        <label class="pm-label" for="p-type">类型</label>
        <select class="pm-select" id="p-type" data-value="${esc(projectType)}">
          <option value="tasks">任务清单</option>
        </select>
      </div>
      <div class="pm-row">
        <label class="pm-label" for="p-smart-list">在智能清单中显示</label>
        <select class="pm-select" id="p-smart-list" data-value="${esc(smartList)}">
          <option value="all">所有任务</option>
        </select>
      </div>`,
    footer: `<button class="btn primary" data-save>${editing ? '保存' : '添加'}</button><button class="btn" data-cancel>取消</button>`
  });

  const paintColors = () => m.box.querySelectorAll('#p-colors .swatch').forEach((b) => b.classList.toggle('on', b.dataset.c === color));
  m.box.querySelectorAll('#p-colors .swatch').forEach((b) => b.addEventListener('click', () => { color = b.dataset.c; paintColors(); }));
  m.box.querySelectorAll('#p-view button').forEach((b) =>
    b.addEventListener('click', () => {
      vmode = b.dataset.v;
      m.box.querySelectorAll('#p-view button').forEach((x) => x.classList.toggle('on', x === b));
    })
  );
  m.box.querySelector('#p-view button[data-v="' + vmode + '"]')?.classList.add('on');
  const randomSwatch = m.box.querySelector('#p-colors .swatch.random');
  randomSwatch.addEventListener('click', () => {
    color = palette[Math.floor(Math.random() * palette.length)];
    paintColors();
  });
  paintColors();
  m.box.querySelectorAll('.pm-select').forEach((select) => {
    if (select.dataset.value) select.value = select.dataset.value;
    enhanceSelect(select);
  });

  const input = m.box.querySelector('#p-name');
  input.focus();
  input.select();
  const saveButton = m.box.querySelector('[data-save]');
  const syncSaveState = () => { saveButton.disabled = !input.value.trim(); };
  input.addEventListener('input', syncSaveState);
  syncSaveState();

  const save = () => {
    const name = (input.value.trim() || '新清单');
    const full = emo + ' ' + name;
    const projectOptions = {
      viewMode: vmode,
      folderId: m.box.querySelector('#p-folder').value || null,
      projectType: m.box.querySelector('#p-type').value,
      smartList: m.box.querySelector('#p-smart-list').value
    };
    if (editing) {
      S.updateProject(p.id, { name: full, color: color || '', ...projectOptions });
      m.close();
      refreshAll();
    } else {
      const np = S.addProject(full, color || '', projectOptions);
      m.close();
      setView({ type: 'project', id: np.id });
    }
  };
  saveButton.onclick = save;
  m.box.querySelector('[data-cancel]').onclick = () => m.close();
  input.addEventListener('keydown', (e) => e.key === 'Enter' && save());
}

const emojiOfName = (n) => {
  const mm = String(n || '').match(/^(\p{Extended_Pictographic}[\uFE0F]?)/u);
  return mm ? mm[1] : '';
};
const nameOfProject = (n) => String(n || '').replace(/^\p{Extended_Pictographic}[\uFE0F]?\s*/u, '');

function newProjectDialog() {
  projectDialog(null);
}

function openProjectMenu(pid, anchor) {
  const p = S.project(pid);
  if (!p) return;
  menu(anchor, [
    { label: '编辑', icon: 'edit', onClick: () => projectDialog(p) },
    { label: '置顶', icon: 'arrowUp', onClick: () => { S.updateProject(p.id, { pinnedTime: p.pinnedTime ? null : Date.now() }); refreshAll(); } },
    { label: '复制', icon: 'note', onClick: () => {
      const np = S.addProject(p.name + '（副本）', p.color, { viewMode: p.viewMode });
      for (const t of S.byProject(p.id)) {
        copyTaskTree(t, { projectId: np.id });
      }
      refreshAll();
      toast('已复制清单');
    } },
    { label: '打开新窗口', icon: 'external', onClick: () => window.open(location.href, '_blank', 'width=1200,height=800') },
    { label: p.closed ? '取消归档' : '归档', icon: 'inbox', onClick: () => {
      const archived = !p.closed;
      S.updateProject(p.id, { closed: archived });
      if (archived && view.type === 'project' && view.id === p.id) setView(TODAY);
      else refreshAll();
      toast(archived ? '已归档' : '已取消归档');
    } },
    { label: '删除', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog({ title: '删除清单', message: `删除「${p.name}」？其中的任务会移入垃圾桶。`, danger: true, okText: '删除' })) {
        S.removeProject(p.id);
        if (view.type === 'project' && view.id === p.id) setView({ type: 'smart', id: 'today' });
        else refreshAll();
      }
    } }
  ], { align: 'right' });
}

function openFilterMenu(id, anchor) {
  menu(anchor, [
    { label: '编辑过滤器', icon: 'edit', onClick: () => editFilter(id) },
    { label: '删除', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog({ title: '删除过滤器', message: '确定删除这个过滤器？', danger: true, okText: '删除' })) {
        S.removeFilter(id);
        if (view.type === 'filter' && view.id === id) setView({ type: 'smart', id: 'today' });
        else refreshAll();
      }
    } }
  ], { align: 'right' });
}

function openTagMenu(name, anchor) {
  menu(anchor, [
    { label: '重命名', icon: 'edit', onClick: async () => {
      const next = await promptDialog({ title: '重命名标签', value: name });
      if (!next || !S.renameTag(name, next)) return;
      if (view.type === 'tag' && view.id === name) setView({ type: 'tag', id: next });
      else refreshAll();
    } },
    { label: '删除', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog({ title: '删除标签', message: `删除标签「#${name}」？任务本身不会被删除。`, danger: true, okText: '删除' }))) return;
      S.removeTag(name);
      if (view.type === 'tag' && view.id === name) setView(TODAY);
      else refreshAll();
    } }
  ], { align: 'right' });
}

async function renameProject(p) {
  const name = await promptDialog({ title: '重命名清单', value: p.name });
  if (!name) return;
  S.updateProject(p.id, { name });
  refreshAll();
}

function colorPicker(anchor, current, onPick) {
  const box = menu(anchor, []);
  box.innerHTML = `<div class="menu-label">选择颜色</div><div class="swatches" style="padding:6px 9px 10px;max-width:190px">
    ${PROJECT_COLORS.map((c) => `<span class="swatch" data-c="${c}" style="background:${c};${c === current ? 'border-color:var(--text)' : ''}"></span>`).join('')}</div>`;
  box.querySelectorAll('.swatch').forEach((b) => b.addEventListener('click', () => { closeMenu(); onPick(b.dataset.c); }));
}

/* ------------------------------ 过滤器 ------------------------------ */
function editFilter(id) {
  const f = id ? S.state.filters.find((x) => x.id === id) : null;
  const rule = f ? f.rule : { priorities: [], tags: [], range: 'any', keyword: '' };
  const m = modal({
    title: f ? '编辑过滤器' : '新建过滤器',
    width: 460,
    body: `<div class="field"><label>名称</label><input class="input" id="f-name" value="${esc(f ? f.name : '')}" placeholder="例如：重要且未安排" /></div>
      <div class="field"><label>四象限</label><div class="row" id="f-prio">
        ${QUADRANTS.map((quadrant) => `<button class="btn" data-p="${quadrant.priority}" title="${quadrant.title}" style="height:30px">${quadrant.shortTitle}</button>`).join('')}</div></div>
      <div class="field"><label>日期范围</label><select class="select" id="f-range" style="width:100%">
        <option value="any">不限</option><option value="today">今天（含逾期）</option><option value="week">最近 7 天</option>
        <option value="overdue">已逾期</option><option value="nodate">未安排日期</option></select></div>
      <div class="field"><label>关键词</label><input class="input" id="f-kw" value="${esc(rule.keyword || '')}" placeholder="标题或备注包含" /></div>`,
    footer: `<button class="btn" data-cancel>取消</button><button class="btn primary" data-save>保存</button>`
  });
  const prios = new Set(rule.priorities || []);
  const paint = () => m.box.querySelectorAll('[data-p]').forEach((b) => {
    const on = prios.has(+b.dataset.p);
    b.style.background = on ? 'var(--accent)' : '';
    b.style.color = on ? '#fff' : '';
  });
  m.box.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
    const p = +b.dataset.p;
    if (prios.has(p)) prios.delete(p); else prios.add(p);
    paint();
  }));
  paint();
  m.box.querySelector('#f-range').value = rule.range || 'any';
  enhanceSelect(m.box.querySelector('#f-range'));
  m.box.querySelector('[data-cancel]').onclick = () => m.close();
  m.box.querySelector('[data-save]').onclick = () => {
    const name = m.box.querySelector('#f-name').value.trim() || '未命名过滤器';
    const payload = { name, rule: { priorities: Array.from(prios), tags: rule.tags || [], range: m.box.querySelector('#f-range').value, keyword: m.box.querySelector('#f-kw').value.trim() } };
    if (f) { S.updateFilter(f.id, payload); m.close(); refreshAll(); }
    else { const nf = S.addFilter(name, payload.rule); m.close(); setView({ type: 'filter', id: nf.id }); }
  };
}

/* -------------------------------- 设置 -------------------------------- */
function openSettings() {
  const c = S.settings.pomo;
  const m = modal({
    title: '设置',
    width: 560,
    body: `<div class="settings-section">
        <h3>外观</h3>
        <div class="setting-row"><div class="label">强调色</div>
          <div class="swatches" id="s-accent">${PROJECT_COLORS.map((x) => `<span class="swatch" data-c="${x}" style="background:${x};${x === S.settings.accent ? 'border-color:var(--text)' : ''}"></span>`).join('')}</div></div>
        <div class="setting-row"><div class="label">显示已完成任务<div class="desc">在列表中展示已完成分组</div></div>
          <div class="switch ${S.settings.showCompleted ? 'on' : ''}" id="s-showdone" style="cursor:pointer"></div></div>
      </div>
      <div class="settings-section">
        <h3>提示音</h3>
        <div class="setting-row"><div class="label">任务完成音效<div class="desc">勾选完成任务时播放提示音</div></div>
          <div class="switch ${S.settings.sound && S.settings.sound.taskDone === false ? '' : 'on'}" id="s-task-sound" style="cursor:pointer"></div></div>
      </div>
      <div class="settings-section">
        <h3>番茄专注</h3>
        <div class="setting-row"><div class="label">专注时长（分钟）</div><input class="input" id="s-focus" type="number" min="1" max="180" value="${c.focus}" style="width:80px" /></div>
        <div class="setting-row"><div class="label">短休息（分钟）</div><input class="input" id="s-short" type="number" min="1" max="60" value="${c.short}" style="width:80px" /></div>
        <div class="setting-row"><div class="label">长休息（分钟）</div><input class="input" id="s-long" type="number" min="1" max="120" value="${c.long}" style="width:80px" /></div>
        <div class="setting-row"><div class="label">每几个番茄后长休息</div><input class="input" id="s-every" type="number" min="1" max="12" value="${c.longEvery}" style="width:80px" /></div>
        <div class="setting-row"><div class="label">每日目标（个）</div><input class="input" id="s-goal" type="number" min="1" max="30" value="${c.dailyGoal}" style="width:80px" /></div>
        <div class="setting-row"><div class="label">专注结束提示音</div><div class="switch ${c.sound ? 'on' : ''}" id="s-sound" style="cursor:pointer"></div></div>
      </div>
      <div class="settings-section">
        <h3>数据</h3>
        <div class="setting-row"><div class="label">导出备份<div class="desc">下载完整 JSON 数据</div></div><a class="btn" href="/api/export">导出</a></div>
        <div class="setting-row"><div class="label">导入备份<div class="desc">选择之前导出的 JSON 文件</div></div><button class="btn" id="s-import">导入</button></div>
        <div class="setting-row"><div class="label">历史备份<div class="desc">每次保存都会在本机留一份快照</div></div><button class="btn" id="s-backups">查看</button></div>
      </div>`,
    footer: `<button class="btn primary" data-close2>完成</button>`
  });
  m.box.querySelectorAll('#s-accent .swatch').forEach((b) => b.addEventListener('click', () => {
    S.settings.accent = b.dataset.c;
    S.touch();
    applyTheme();
    m.box.querySelectorAll('#s-accent .swatch').forEach((x) => (x.style.borderColor = x === b ? 'var(--text)' : 'transparent'));
  }));
  m.box.querySelector('#s-showdone').addEventListener('click', (e) => {
    S.settings.showCompleted = !S.settings.showCompleted;
    e.currentTarget.classList.toggle('on', S.settings.showCompleted);
    S.touch();
  });
  m.box.querySelector('#s-task-sound').addEventListener('click', (e) => {
    const cfg = Object.assign({}, S.settings.sound);
    cfg.taskDone = cfg.taskDone === false;
    S.settings.sound = cfg;
    e.currentTarget.classList.toggle('on', cfg.taskDone);
    S.touch();
  });
  m.box.querySelector('#s-sound').addEventListener('click', (e) => {
    S.settings.pomo.sound = !S.settings.pomo.sound;
    e.currentTarget.classList.toggle('on', S.settings.pomo.sound);
    S.touch();
  });
  for (const [id, key] of [['#s-focus', 'focus'], ['#s-short', 'short'], ['#s-long', 'long'], ['#s-every', 'longEvery'], ['#s-goal', 'dailyGoal']]) {
    m.box.querySelector(id).addEventListener('change', (e) => {
      S.settings.pomo[key] = Math.max(1, parseInt(e.target.value, 10) || 1);
      S.touch();
    });
  }
  m.box.querySelector('#s-import').addEventListener('click', () => importBackup());
  m.box.querySelector('#s-backups').addEventListener('click', () => listBackups());
  m.box.querySelector('[data-close2]').onclick = () => { m.close(); refreshAll(); };
}

function importBackup() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data.tasks || !data.projects) throw new Error('文件格式不正确');
      if (!(await confirmDialog({ title: '导入数据', message: '导入会覆盖当前全部数据（系统会保留自动备份）。确定继续？', okText: '导入' }))) return;
      S.state = data;
      S.migrate();
      await S.save();
      refreshAll();
      applyTheme();
      toast('导入完成');
    } catch (err) {
      toast('导入失败：' + err.message, 'info');
    }
  };
  input.click();
}

async function listBackups() {
  const res = await fetch('/api/backups');
  const { backups } = await res.json();
  const m = modal({
    title: '历史备份',
    width: 480,
    body: `<div style="max-height:360px;overflow:auto">${backups.length
      ? backups.map((b) => `<div class="setting-row" style="font-size:13px">
          <div class="label">${esc(new Date(b.time).toLocaleString('zh-CN'))}<div class="desc">${(b.size / 1024).toFixed(1)} KB</div></div>
          <button class="btn" data-restore="${esc(b.name)}">恢复</button></div>`).join('')
      : '<div style="padding:20px;text-align:center;color:var(--text-3)">暂无备份</div>'}</div>`,
    footer: `<button class="btn" data-close3>关闭</button>`
  });
  m.box.querySelector('[data-close3]').onclick = () => m.close();
  m.box.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: '恢复备份', message: '当前数据会被替换为所选备份，确定吗？', okText: '恢复' }))) return;
    const r = await fetch('/api/backups/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: b.dataset.restore }) });
    const data = await r.json();
    if (data.ok) {
      S.state = data.state;
      S.migrate();
      m.close();
      refreshAll();
      toast('已恢复备份');
    }
  }));
}

/* ------------------------------ 提醒 ------------------------------ */
const firedReminders = new Set(JSON.parse(localStorage.getItem('dida.fired') || '[]'));
function checkReminders() {
  const now = Date.now();
  let changed = false;
  for (const t of S.tasks()) {
    for (const r of t.reminders || []) {
      if (!r.at) continue;
      const key = t.id + ':' + r.at;
      if (r.at <= now && now - r.at < 3600000 && !firedReminders.has(key)) {
        firedReminders.add(key);
        changed = true;
        notifyTask(t);
      }
    }
  }
  if (changed) {
    try { localStorage.setItem('dida.fired', JSON.stringify(Array.from(firedReminders).slice(-200))); } catch (_) {}
  }
}
function notifyTask(t) {
  toast('提醒：' + t.title, 'bell', 5000);
  beep('alert');
  if (window.Notification && Notification.permission === 'granted') {
    const n = new Notification('滴答清单 · 提醒', { body: t.title, silent: true });
    n.onclick = () => { window.focus(); openTask(t.id); };
  }
}

/* -------------------------------- 启动 -------------------------------- */
async function boot() {
  await S.init();
  applyTheme();
  if (quickMode) {
    document.body.dataset.mode = 'quick-add';
    await bindQuickMode();
    window.DIDA = { S, refreshAll, get view() { return view; } };
    return;
  }
  await bindMainTauriEvents();
  const entryMode = new URLSearchParams(location.search).get('view');
  if (entryMode === 'list' || entryMode === 'kanban') setViewMode(entryMode);
  if (tauriWindow()) saveView();
  document.querySelector('.qa-plus').innerHTML = icon('plus', 16);
  refreshAll();

  // 点击空白关闭详情卡片
  document.addEventListener('mousedown', (e) => {
    if (!selectedTaskId) return;
    if (detailEl.contains(e.target)) return;
    if (e.target.closest('#tb-panel-slot')) return;
    if (e.target.closest('.menu, .modal, .palette, .search-panel')) return;
    if (e.target.closest('.task-row, .kb-card, .tl-row, .cal-task')) return;
    closeTask();
  });
  // 窗口宽度不足时，详情自动从侧边栏切换为弹窗（原版「显示设置」里的说明）
  window.addEventListener('resize', () => {
    detailEl.classList.toggle('popover', isPopover());
    applyPanelState();
    renderTopbar();
    positionDetail();
  });
  document.getElementById('panel-backdrop')?.addEventListener('click', () => togglePanel(false));
  contentEl.addEventListener('scroll', () => positionDetail());

  window.addEventListener('beforeunload', () => S.flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && !tauriWindow()) S.flush();
  });
  S.on('save-error', () => toast('保存失败，请检查本地服务是否在运行', 'info'));
  async function syncTasks() {
    const idle = () => !document.hidden && !selectedTaskId && !selecting &&
      !document.querySelector('.modal, .menu, input:focus, textarea:focus, [contenteditable]:focus');
    try {
      if (await S.syncExternal(idle)) refreshAll();
    } catch (error) { console.warn('待办同步失败', error); }
  }
  setInterval(syncTasks, 2500);

  if (window.Notification && Notification.permission === 'default') {
    setTimeout(() => Notification.requestPermission().catch(() => {}), 4000);
  }
  setInterval(checkReminders, 20000);
  setTimeout(checkReminders, 1500);

  window.DIDA = {
    S, setView, openTask, closeTask, refreshAll, openSettings, openPalette, openSearch,
    get view() { return view; }
  };
}

boot().catch((err) => {
  console.error(err);
  document.body.innerHTML = `<div style="padding:40px;font-family:system-ui">
    <h2>加载失败</h2><pre style="color:#c00">${esc(err.message)}</pre>
    <p>请确认本地服务已启动（双击「启动滴答.cmd」）。</p></div>`;
});
