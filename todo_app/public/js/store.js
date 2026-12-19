// 状态与数据操作
import { uid, startOfDay, endOfDay, addDays, isSameDay, clamp, beep } from './util.js';

const API = '/api/state';
export const isTaskAbandoned = (task) => Boolean(task && task.status === 2 && task.abandoned);

export const S = {
  state: null,
  listeners: new Map(),

  async init() {
    const res = await fetch(API, { cache: 'no-store' });
    if (!res.ok) throw new Error('待办数据读取失败');
    this.state = await res.json();
    this.migrate();
    // 记一份基线：保存时服务端用它做三路合并，避免覆盖别的入口（如 CLI）写的数据
    this.base = this.snapshotBase();
    return this.state;
  },

  async syncExternal(canRefresh) {
    const rev = this.state.rev;
    const idle = () => !this._dirty && !this._saving && this.state.rev === rev && canRefresh();
    if (!idle()) return false;
    const res = await fetch(`${API}?since=${rev}`, { cache: 'no-store' });
    if (!res.ok || res.status === 204) return false;
    const latest = await res.json();
    if (!idle() || latest.rev === rev) return false;
    this.state = latest;
    this.migrate();
    this.base = this.snapshotBase();
    return true;
  },

  /** 三路合并用的基线快照（只含需要按 id 合并的集合） */
  snapshotBase() {
    const st = this.state;
    return JSON.parse(JSON.stringify({
      tasks: st.tasks || [],
      projects: st.projects || [],
      tags: st.tags || [],
      pomodoros: st.pomodoros || [],
      filters: st.filters || [],
      settings: st.settings || {}
    }));
  },

  migrate() {
    const st = this.state;
    st.tasks = st.tasks || [];
    st.projects = st.projects || [];
    st.tags = st.tags || [];
    st.pomodoros = st.pomodoros || [];
    delete st.habits;
    delete st.countdowns;
    st.pomodoros.forEach((p) => delete p.habitId);
    if (st.settings.detailStyle == null) st.settings.detailStyle = 'popover';
    if (st.settings.dateFormat == null) st.settings.dateFormat = 'task';
    if (typeof st.settings.panelCollapsed !== 'boolean') st.settings.panelCollapsed = false;
    if (typeof st.settings.railCollapsed !== 'boolean') st.settings.railCollapsed = false;
    if (!st.settings.panelGroups || typeof st.settings.panelGroups !== 'object') st.settings.panelGroups = {};
    if (typeof st.settings.panelGroups.projects !== 'boolean') st.settings.panelGroups.projects = false;
    if (typeof st.settings.panelGroups.tags !== 'boolean') st.settings.panelGroups.tags = false;
    const usedTaskIds = new Set(st.tasks.filter((t) => t.id).map((t) => String(t.id)));
    st.tasks.forEach((t, index) => {
      if (!t.id) {
        const created = Number(t.createdTime) || 0;
        let id = `t_legacy_${created.toString(36)}_${index.toString(36)}`;
        let suffix = 1;
        while (usedTaskIds.has(id)) id = `t_legacy_${created.toString(36)}_${index.toString(36)}_${suffix++}`;
        t.id = id;
      }
      usedTaskIds.add(String(t.id));
      if (!Array.isArray(t.tags)) t.tags = [];
      if (!Array.isArray(t.reminders)) t.reminders = [];
      if (typeof t.status !== 'number') t.status = t.status === 2 ? 2 : 0;
      t.abandoned = t.abandoned === true;
      if (t.abandoned && t.status === 2) {
        t.abandonedTime = t.abandonedTime || t.completedTime || t.modifiedTime || Date.now();
        t.completedTime = null;
      } else {
        t.abandonedTime = null;
      }
      if (typeof t.priority !== 'number') t.priority = 0;
      if (t.sortOrder == null) t.sortOrder = t.createdTime || Date.now();
    });
  },

  /* ------------------------------- 事件 ------------------------------- */
  on(evt, fn) {
    if (!this.listeners.has(evt)) this.listeners.set(evt, new Set());
    this.listeners.get(evt).add(fn);
    return () => this.listeners.get(evt).delete(fn);
  },

  emit(evt, payload) {
    const set = this.listeners.get(evt);
    if (set) set.forEach((fn) => fn(payload));
  },

  /* ------------------------------- 持久化 ----------------------------- */
  _saveTimer: null,
  _saving: null,
  _dirty: false,

  touch(reason = 'change') {
    this.state.updatedAt = Date.now();
    this._dirty = true;
    this.emit(reason);
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.save(), 350);
  },

  async save() {
    while (this._saving) await this._saving;
    if (!this._dirty) return true;
    clearTimeout(this._saveTimer);
    this._dirty = false;
    this._saving = this._write();
    try {
      return await this._saving;
    } finally {
      this._saving = null;
    }
  },

  async _write() {
    const submitted = this.snapshotBase();
    try {
      const res = await fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: this.state, base: this.base || null })
      });
      if (!res.ok) throw new Error(`保存失败（${res.status}）`);
      const j = await res.json().catch(() => null);
      // 基线是刚发出去的快照，不包含请求途中发生的编辑。
      this.base = submitted;
      if (j && !j.merged) this.state.rev = j.rev;
      if (j && j.merged) this.emit('external-change');
      this.emit('saved');
      return true;
    } catch (err) {
      this._dirty = true;
      console.error('保存失败', err);
      this.emit('save-error', err);
      return false;
    }
  },

  flush() {
    if (!this._dirty) return;
    clearTimeout(this._saveTimer);
    try {
      fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: this.state, base: this.base || null }),
        keepalive: true
      });
      this._dirty = false;
    } catch (_) {}
  },

  /* ------------------------------- 选择器 ----------------------------- */
  get settings() {
    return this.state.settings;
  },

  projects(includeClosed = true) {
    return this.state.projects
      .filter((p) => includeClosed || !p.closed)
      .slice()
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  },

  project(id) {
    return this.state.projects.find((p) => p.id === id) || null;
  },

  tasksAll() {
    return this.state.tasks.filter((t) => !t.deleted);
  },

  tasks(includeCompleted = false) {
    return this.state.tasks.filter(
      (t) => !t.deleted && String(t.title || '').trim() && (includeCompleted || t.status !== 2)
    );
  },

  /* 空标题不算任务：清掉所有没有标题的（子任务同理） */
  pruneEmpty() {
    const empty = this.state.tasks.filter((t) => !String(t.title || '').trim());
    if (!empty.length) return 0;
    const ids = new Set(empty.map((t) => t.id));
    this.state.tasks = this.state.tasks.filter((t) => !ids.has(t.id) && !ids.has(t.parentId));
    this.touch();
    return empty.length;
  },

  rootTasks(includeCompleted = false) {
    return this.tasks(includeCompleted).filter((t) => !t.parentId);
  },

  task(id) {
    return this.state.tasks.find((t) => t.id === id) || null;
  },

  children(parentId) {
    return this.state.tasks
      .filter((t) => !t.deleted && t.parentId === parentId)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  },

  byProject(projectId, includeCompleted = false) {
    return this.rootTasks(includeCompleted).filter((t) => t.projectId === projectId);
  },

  todayTasks(includeCompleted = false) {
    const now = new Date();
    return this.rootTasks(includeCompleted).filter((t) => isSameDay(t.dueDate, now));
  },

  weekTasks(includeCompleted = false) {
    const start = startOfDay().getTime();
    const end = endOfDay(addDays(new Date(), 6)).getTime();
    return this.rootTasks(includeCompleted).filter((t) => t.dueDate && t.dueDate >= start && t.dueDate <= end);
  },

  completedTasks() {
    return this.state.tasks
      .filter((t) => !t.deleted && t.status === 2 && !t.abandoned && !t.parentId && String(t.title || '').trim())
      .sort((a, b) => (b.completedTime || 0) - (a.completedTime || 0));
  },

  abandonedTasks() {
    return this.state.tasks
      .filter((t) => !t.deleted && isTaskAbandoned(t) && !t.parentId && String(t.title || '').trim())
      .sort((a, b) => (b.abandonedTime || 0) - (a.abandonedTime || 0));
  },

  trashTasks() {
    return this.state.tasks
      .filter((t) => t.deleted && !t.parentId && String(t.title || '').trim())
      .sort((a, b) => (b.modifiedTime || 0) - (a.modifiedTime || 0));
  },

  tagNames() {
    const set = new Set(this.state.tags.map((t) => t.name));
    for (const t of this.tasksAll()) for (const g of t.tags || []) set.add(g);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh'));
  },

  tagColor(name) {
    const t = this.state.tags.find((x) => x.name === name);
    return t ? t.color : '#8a8f99';
  },

  tasksWithTag(name, includeCompleted = false) {
    return this.rootTasks(includeCompleted).filter((t) => (t.tags || []).includes(name));
  },

  inboxId() {
    const inbox = this.state.projects.find((p) => p.isInbox);
    return inbox ? inbox.id : 'inbox';
  },

  countFor(view) {
    switch (view.type) {
      case 'smart':
        if (view.id === 'inbox') return this.byProject(this.inboxId()).length;
        if (view.id === 'today') return this.todayTasks().length;
        if (view.id === 'week') return this.weekTasks().length;
        if (view.id === 'matrix') return this.tasks().length;
        if (view.id === 'abandoned') return this.abandonedTasks().length;
        return 0;
      case 'project':
        return this.byProject(view.id).length;
      case 'tag':
        return this.tasksWithTag(view.id).length;
      case 'filter':
        return this.applyFilter(view.id).length;
      default:
        return 0;
    }
  },

  /* ------------------------------- 任务操作 --------------------------- */
  nextSortOrder(projectId, dueDate) {
    const pool = this.state.tasks.filter((t) => t.projectId === projectId && !t.parentId);
    const max = pool.reduce((m, t) => Math.max(m, t.sortOrder || 0), 0);
    return max + 1000;
  },

  addTask(partial) {
    const now = Date.now();
    const projectId = partial.projectId || this.inboxId();
    const task = Object.assign(
      {
        id: uid('t'),
        projectId,
        parentId: null,
        title: '',
        content: '',
        priority: 0,
        status: 0,
        allDay: true,
        startDate: null,
        dueDate: null,
        repeat: null,
        reminders: [],
        tags: [],
        sortOrder: this.nextSortOrder(projectId),
        createdTime: now,
        modifiedTime: now,
        completedTime: null,
        abandoned: false,
        abandonedTime: null,
        deleted: false,
        pinnedTime: null
      },
      partial
    );
    if (!task.id) task.id = uid('t');
    if (task.parentId) task.sortOrder = this.nextSortOrder(projectId);
    this.state.tasks.push(task);
    this.touch();
    return task;
  },

  updateTask(id, patch, opts = {}) {
    const t = this.task(id);
    if (!t) return null;
    Object.assign(t, patch, { modifiedTime: Date.now() });
    this.touch(opts.reason || 'change');
    return t;
  },

  reschedule(id, day, allDay) {
    const t = this.task(id);
    if (!t) return;
    const date = day == null ? null : new Date(day);
    if (allDay == null) {
      allDay = !t.dueDate || t.allDay;
      if (date && !allDay) {
        const old = new Date(t.dueDate);
        date.setHours(old.getHours(), old.getMinutes(), old.getSeconds(), old.getMilliseconds());
      }
    }
    const dueDate = date ? (allDay ? startOfDay(date) : date).getTime() : null;
    const patch = { dueDate, allDay: !date || allDay };
    if (t.startDate != null) patch.startDate = date ? t.startDate + (dueDate - t.dueDate) : null;
    if (t.dueDate && t.reminders.length) {
      patch.reminders = date ? t.reminders.map(r => ({ ...r, at: r.at + (dueDate - t.dueDate) })) : [];
    }
    this.updateTask(id, patch);
  },

  toggleTask(id) {
    const t = this.task(id);
    if (!t) return;
    if (t.status === 2) {
      t.status = 0;
      t.completedTime = null;
      t.abandoned = false;
      t.abandonedTime = null;
      t.modifiedTime = Date.now();
      this.touch();
      return { repeated: false };
    }
    // 重复任务：留一条已完成的历史副本，原任务滚动到下一次
    if (t.repeat) {
      const next = nextRepeatDate(t.dueDate || Date.now(), t.repeat, t.allDay);
      if (next) {
        const history = Object.assign({}, t, {
          id: uid('t'),
          status: 2,
          completedTime: Date.now(),
          abandoned: false,
          abandonedTime: null,
          repeat: null,
          reminders: [],
          modifiedTime: Date.now()
        });
        this.state.tasks.push(history);
        this.reschedule(id, next, t.allDay);
        this._doneSound();
        return { repeated: true, next: t.dueDate };
      }
    }
    t.status = 2;
    t.completedTime = Date.now();
    t.abandoned = false;
    t.abandonedTime = null;
    t.modifiedTime = Date.now();
    this.touch();
    this._doneSound();
    const parent = t.parentId && this.task(t.parentId);
    if (parent && !parent.deleted && parent.status !== 2 && this.children(parent.id).every((child) => child.status === 2 && !child.abandoned)) {
      this.toggleTask(parent.id);
    }
    return { repeated: false };
  },

  abandonTask(id) {
    const t = this.task(id);
    if (!t) return;
    t.status = 2;
    t.abandoned = true;
    t.abandonedTime = Date.now();
    t.completedTime = null;
    t.modifiedTime = Date.now();
    this.touch();
  },

  restoreAbandonedTask(id) {
    const t = this.task(id);
    if (!t) return;
    t.status = 0;
    t.abandoned = false;
    t.abandonedTime = null;
    t.completedTime = null;
    t.modifiedTime = Date.now();
    this.touch();
  },

  /* 勾选完成时的提示音，可在设置里关闭 */
  _doneSound() {
    const cfg = (this.state && this.state.settings && this.state.settings.sound) || {};
    if (cfg.taskDone === false) return;
    beep('done');
  },

  removeTask(id) {
    const t = this.task(id);
    if (!t) return;
    t.deleted = true;
    t.modifiedTime = Date.now();
    this.touch();
  },

  restoreTask(id) {
    const t = this.task(id);
    if (!t) return;
    t.deleted = false;
    t.modifiedTime = Date.now();
    this.touch();
  },

  purgeTask(id) {
    const kids = this.state.tasks.filter((t) => t.parentId === id).map((t) => t.id);
    const ids = new Set([id, ...kids]);
    this.state.tasks = this.state.tasks.filter((t) => !ids.has(t.id));
    this.touch();
  },

  moveToProject(id, projectId) {
    const t = this.task(id);
    if (!t) return;
    t.projectId = projectId;
    t.sortOrder = this.nextSortOrder(projectId);
    t.modifiedTime = Date.now();
    this.touch();
  },

  reorder(dragId, targetId, after = false) {
    const drag = this.task(dragId);
    const target = this.task(targetId);
    if (!drag || !target || dragId === targetId) return;
    const siblings = this.state.tasks
      .filter((t) => !t.deleted && t.projectId === target.projectId && (t.parentId || null) === (target.parentId || null))
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const list = siblings.filter((t) => t.id !== dragId);
    const idx = list.findIndex((t) => t.id === targetId);
    if (idx < 0) return;
    drag.projectId = target.projectId;
    drag.parentId = target.parentId || null;
    list.splice(after ? idx + 1 : idx, 0, drag);
    list.forEach((t, i) => (t.sortOrder = (i + 1) * 1000));
    drag.modifiedTime = Date.now();
    this.touch();
  },

  reorderBoardTask(id, targetId, after) {
    const task = this.task(id);
    const ordered = this.rootTasks().filter(t => t.id !== id)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const index = ordered.findIndex(t => t.id === targetId);
    if (!task || index < 0) return;
    ordered.splice(index + Number(after), 0, task);
    const now = Date.now();
    ordered.forEach((t, i) => {
      const order = (i + 1) * 1000;
      if (t.sortOrder !== order) Object.assign(t, { sortOrder: order, modifiedTime: now });
    });
    this.touch();
  },

  reorderList(orderedIds) {
    const tasks = orderedIds.map((id) => this.task(id)).filter(Boolean);
    if (tasks.length < 2) return;
    const orders = tasks.map((t) => Number(t.sortOrder) || 0).sort((a, b) => a - b);
    const base = orders[0];
    const now = Date.now();
    tasks.forEach((task, i) => {
      Object.assign(task, { sortOrder: base + i * 1000, modifiedTime: now });
    });
    this.touch();
  },

  /* ------------------------------- 清单 ------------------------------- */
  addProject(name, color, opts = {}) {
    const maxOrder = this.state.projects.reduce((m, p) => Math.max(m, p.sortOrder || 0), 0);
    const p = Object.assign(
      {
        id: uid('p'),
        name: name || '新清单',
        color: color || '#4772FA',
        isInbox: false,
        viewMode: 'list',
        sortOrder: maxOrder + 1000,
        closed: false
      },
      opts
    );
    this.state.projects.push(p);
    this.touch();
    return p;
  },

  updateProject(id, patch) {
    const p = this.project(id);
    if (!p) return;
    Object.assign(p, patch);
    this.touch();
  },

  removeProject(id) {
    const p = this.project(id);
    if (!p || p.isInbox) return;
    this.state.projects = this.state.projects.filter((x) => x.id !== id);
    for (const t of this.state.tasks) {
      if (t.projectId === id) {
        t.deleted = true;
        t.modifiedTime = Date.now();
      }
    }
    this.touch();
  },

  reorderProjects(dragId, targetId) {
    const list = this.projects().filter((p) => !p.isInbox);
    const drag = list.find((p) => p.id === dragId);
    if (!drag) return;
    const rest = list.filter((p) => p.id !== dragId);
    const idx = rest.findIndex((p) => p.id === targetId);
    rest.splice(idx < 0 ? rest.length : idx, 0, drag);
    rest.forEach((p, i) => (p.sortOrder = (i + 1) * 1000));
    this.touch();
  },

  /* ------------------------------- 标签 ------------------------------- */
  addTag(name, color = '#8a8f99') {
    const n = String(name || '').trim().replace(/^#/, '');
    if (!n) return null;
    let tag = this.state.tags.find((t) => t.name === n);
    if (!tag) {
      tag = { id: uid('g'), name: n, color };
      this.state.tags.push(tag);
      this.touch();
    }
    return tag;
  },

  removeTag(name) {
    this.state.tags = this.state.tags.filter((t) => t.name !== name);
    for (const t of this.state.tasks) t.tags = (t.tags || []).filter((g) => g !== name);
    this.touch();
  },

  renameTag(oldName, newName) {
    const next = String(newName || '').trim().replace(/^#/, '');
    if (!next || next === oldName) return false;
    const existing = this.state.tags.find((tag) => tag.name === next);
    if (existing) this.state.tags = this.state.tags.filter((tag) => tag.name !== oldName);
    else {
      const tag = this.state.tags.find((item) => item.name === oldName);
      if (tag) tag.name = next;
    }
    for (const task of this.state.tasks) {
      if (!(task.tags || []).includes(oldName)) continue;
      task.tags = Array.from(new Set(task.tags.map((name) => (name === oldName ? next : name))));
      task.modifiedTime = Date.now();
    }
    this.touch();
    return true;
  },

  /* ------------------------------- 过滤器 ----------------------------- */
  addFilter(name, rule) {
    const f = { id: uid('f'), name: name || '新过滤器', rule: rule || { priorities: [], tags: [], range: 'any', keyword: '' } };
    this.state.filters.push(f);
    this.touch();
    return f;
  },

  updateFilter(id, patch) {
    const f = this.state.filters.find((x) => x.id === id);
    if (!f) return;
    Object.assign(f, patch);
    this.touch();
  },

  removeFilter(id) {
    this.state.filters = this.state.filters.filter((f) => f.id !== id);
    this.touch();
  },

  applyFilter(id) {
    const f = this.state.filters.find((x) => x.id === id);
    if (!f) return [];
    const r = f.rule || {};
    const today = startOfDay().getTime();
    const weekEnd = endOfDay(addDays(new Date(), 6)).getTime();
    return this.rootTasks().filter((t) => {
      if (r.priorities && r.priorities.length && !r.priorities.includes(t.priority)) return false;
      if (r.tags && r.tags.length && !r.tags.some((g) => (t.tags || []).includes(g))) return false;
      if (r.projectId && t.projectId !== r.projectId) return false;
      if (r.keyword) {
        const k = r.keyword.toLowerCase();
        if (!(t.title + ' ' + (t.content || '')).toLowerCase().includes(k)) return false;
      }
      if (r.range === 'today' && !(t.dueDate && t.dueDate <= endOfDay().getTime())) return false;
      if (r.range === 'week' && !(t.dueDate && t.dueDate >= today && t.dueDate <= weekEnd)) return false;
      if (r.range === 'nodate' && t.dueDate) return false;
      if (r.range === 'overdue' && !(t.dueDate && t.dueDate < today)) return false;
      return true;
    });
  },

  /* ------------------------------- 番茄 ------------------------------- */
  addPomodoro(rec) {
    this.state.pomodoros.push(
      Object.assign({ id: uid('pm'), startTime: Date.now(), duration: 25, type: 'focus', taskId: null, projectId: null, completed: true }, rec)
    );
    this.touch();
  },

  todayPomodoros() {
    return this.state.pomodoros.filter((p) => isSameDay(p.startTime, Date.now()));
  }
};

/* --------------------------- 重复规则 --------------------------- */
export const REPEAT_LABELS = {
  DAILY: '每天',
  WEEKDAY: '每个工作日',
  WEEKLY: '每周',
  BIWEEKLY: '每两周',
  MONTHLY: '每月',
  YEARLY: '每年'
};

export function repeatText(rule) {
  if (!rule) return '';
  if (rule.custom) return rule.custom;
  const { freq, interval, byDay } = rule;
  const iv = interval || 1;
  if (freq === 'DAILY') return iv === 1 ? '每天' : `每 ${iv} 天`;
  if (freq === 'WEEKDAY') return '每个工作日';
  if (freq === 'WEEKLY') {
    const days = (byDay && byDay.length ? byDay : []).map((d) => '日一二三四五六'[d]).join('、');
    const base = iv === 2 ? '每两周' : '每周';
    return days ? `${base}周${days}` : base;
  }
  if (freq === 'MONTHLY') return iv === 1 ? '每月' : `每 ${iv} 个月`;
  if (freq === 'YEARLY') return '每年';
  return '重复';
}

export function nextRepeatDate(from, rule, allDay = true) {
  if (!rule) return null;
  const base = new Date(from || Date.now());
  const iv = Math.max(1, rule.interval || 1);
  const { freq, byDay } = rule;
  if (freq === 'DAILY') return addDays(base, iv).getTime();
  if (freq === 'WEEKDAY') {
    let d = addDays(base, 1);
    while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1);
    return d.getTime();
  }
  if (freq === 'WEEKLY') {
    if (byDay && byDay.length) {
      const sorted = byDay.slice().sort((a, b) => a - b);
      for (let i = 1; i <= 14; i++) {
        const d = addDays(base, i);
        if (sorted.includes(d.getDay())) return d.getTime();
      }
    }
    return addDays(base, 7 * iv).getTime();
  }
  if (freq === 'MONTHLY') {
    const d = new Date(base);
    const day = d.getDate();
    d.setMonth(d.getMonth() + iv);
    if (d.getDate() < day) d.setDate(0);
    return d.getTime();
  }
  if (freq === 'YEARLY') {
    const d = new Date(base);
    d.setFullYear(d.getFullYear() + iv);
    return d.getTime();
  }
  return null;
}
