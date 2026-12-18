// One request per process. Reuse the browser's task rules without its timers or sound.
import { readFileSync } from 'node:fs';
import store from './lib/store.cjs';
import { S, REPEAT_LABELS } from './public/js/store.js';
import { uid } from './public/js/util.js';

const db = Object.assign(Object.create(S), { touch() {}, _doneSound() {} });
const refs = new Map(), reasons = new Map();

function check(test, message) {
  if (!test) throw new Error(message);
}
function text(value, max = 300) {
  check(typeof value === 'string' && value.trim() && value.length <= max, `请输入 1 到 ${max} 字的文本`);
  return value.trim();
}
function keys(obj, allowed) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj), '参数必须为对象');
  for (const key of Object.keys(obj)) check(allowed.includes(key), `不支持字段 ${key}`);
}
function id(value) {
  const key = text(value, 120);
  if (!key.startsWith('$')) return key;
  check(refs.has(key), `找不到引用 ${key}`);
  return refs.get(key);
}
function date(value) {
  const raw = text(value, 16);
  check(/^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(raw), '日期格式为 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm');
  const d = new Date(raw.length === 10 ? raw + 'T00:00' : raw);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  check(Number.isFinite(+d) && local.toISOString().startsWith(raw), `无效日期 ${raw}`);
  return +d;
}
function number(n, min, max) {
  check(Number.isInteger(n) && n >= min && n <= max, `需要 ${min} 到 ${max} 的整数`);
  return n;
}
function color(value) {
  check(/^#[0-9a-f]{6}$/i.test(value) && typeof value === 'string', '颜色格式为 #RRGGBB');
  return value;
}
function tag(value) {
  return text(text(value, 60).replace(/^#/, ''), 60);
}
function taskPatch(a, task) {
  keys(a, ['op','ref','id','title','content','parentId','projectId','tags','priority','due','repeat','remind','pinned','minutes','reason']);
  const patch = {};
  if (!task || 'title' in a) patch.title = text(a.title);
  if ('content' in a) patch.content = a.content === '' ? '' : text(a.content, 16000);
  if ('minutes' in a) patch.minutes = number(a.minutes, 1, 1440);
  if ('priority' in a) patch.priority = number(a.priority, 0, 3);
  if ('pinned' in a) {
    check(typeof a.pinned === 'boolean', 'pinned 必须为布尔值');
    patch.pinnedTime = a.pinned ? Date.now() : null;
  }
  if ('parentId' in a) patch.parentId = a.parentId === null ? null : id(a.parentId);
  const parentId = 'parentId' in patch ? patch.parentId : task?.parentId;
  const parent = parentId && db.task(parentId);
  if (parentId) {
    check(parent && !parent.deleted && !parent.parentId && parent.id !== task?.id &&
      (!task || !db.children(task.id).length), '父任务无效，仅支持一级子任务');
  }
  if ('projectId' in a) patch.projectId = id(a.projectId);
  if (parent) {
    check(!patch.projectId || patch.projectId === parent.projectId, '子任务必须和父任务在同一清单');
    patch.projectId = parent.projectId;
  }
  if (patch.projectId) check(db.project(patch.projectId), '找不到清单');
  if ('tags' in a) {
    check(Array.isArray(a.tags), 'tags 必须是数组');
    patch.tags = [...new Set(a.tags.map(tag))];
    patch.tags.forEach(name => db.addTag(name));
  }
  if ('due' in a) {
    patch.dueDate = patch.startDate = a.due === null ? null : date(a.due);
    patch.allDay = !a.due || a.due.length === 10;
    if (task?.reminders.length) patch.reminders = task.dueDate && patch.dueDate ? task.reminders.map(r =>
      ({ id: uid('r'), at: r.at + patch.dueDate - task.dueDate })) : [];
  }
  const due = 'due' in a ? patch.dueDate : task?.dueDate;
  if ('remind' in a) {
    check(Array.isArray(a.remind) && (!a.remind.length || due), '提醒需要任务日期和提前分钟数数组');
    patch.reminders = a.remind.map(n => ({ id: uid('r'), at: due - number(n, 0, 525600) * 60000 }));
  }
  if ('repeat' in a) {
    if (a.repeat !== null) {
      keys(a.repeat, ['freq','interval','byDay']);
      const {freq, interval = 1, byDay = []} = a.repeat;
      check(due && Object.hasOwn(REPEAT_LABELS, freq) && freq !== 'BIWEEKLY', '重复任务需要有效日期和周期');
      number(interval, 1, 365);
      check(Array.isArray(byDay) && (!byDay.length || freq === 'WEEKLY'), 'byDay 仅用于每周重复');
      byDay.forEach(n => number(n, 0, 6));
    }
    patch.repeat = a.repeat;
  }
  return patch;
}

function execute(a) {
  const {op} = a;
  if (op === 'add') {
    const fields = taskPatch(a);
    check(!a.id && !a.reason, '新增任务不能指定 id 或延期原因');
    check(!db.tasks().some(t => t.title === fields.title && (t.parentId || null) === (fields.parentId || null) &&
      t.projectId === (fields.projectId || db.inboxId()) && (t.dueDate ?? null) === (fields.dueDate ?? null)), '同一清单已有同名同时间任务');
    return db.addTask(fields);
  }
  if (op === 'project.add' || op === 'tag.add') {
    keys(a, ['op','name','color','ref']);
    const name = text(a.name, 100), c = a.color === undefined ? undefined : color(a.color);
    if (op === 'tag.add') return db.addTag(tag(name), c);
    check(!db.projects().some(p => p.name === name), '清单名称重复');
    return db.addProject(name, c);
  }
  if (op === 'tag.rename' || op === 'tag.delete') {
    keys(a, op === 'tag.rename' ? ['op','name','newName'] : ['op','name']);
    const name = tag(a.name);
    check(db.tagNames().includes(name), '找不到标签');
    if (op === 'tag.rename') db.renameTag(name, tag(a.newName));
    else db.removeTag(name);
    return {name};
  }
  const key = id(a.id);
  if (op === 'project.update' || op === 'project.delete') {
    const project = db.project(key);
    check(project && !project.isInbox, '清单不存在或为收集箱');
    if (op === 'project.delete') {
      keys(a, ['op','id']);
      db.removeProject(key);
    } else {
      keys(a, ['op','id','name','color','closed']);
      if ('name' in a) project.name = text(a.name, 100);
      if ('color' in a) project.color = color(a.color);
      if ('closed' in a) {
        check(typeof a.closed === 'boolean', 'closed 必须为布尔值');
        project.closed = a.closed;
      }
    }
    return project;
  }
  const task = db.task(key);
  check(task, '找不到任务');
  if (op === 'get') return task;
  if (op === 'restore') {
    check(task.deleted, '任务不在垃圾桶');
    db.restoreTask(key);
    if (!db.project(task.projectId)) db.moveToProject(key, db.inboxId());
    return task;
  }
  check(!task.deleted, '请先恢复任务');
  if (op === 'update') {
    const patch = taskPatch(a, task);
    if (patch.projectId && patch.projectId !== task.projectId) {
      for (const child of db.children(key)) db.moveToProject(child.id, patch.projectId);
    }
    db.updateTask(key, patch);
  } else {
    keys(a, ['op','id','reason']);
    if (op === 'done' && task.status !== 2) db.toggleTask(key);
    else if (op === 'reopen' && task.status === 2) db.toggleTask(key);
    else if (op === 'abandon') db.abandonTask(key);
    else if (op === 'delete') db.removeTask(key);
    else if (op !== 'feedback' && op !== 'done' && op !== 'reopen') throw new Error('不支持的任务操作');
  }
  if (a.reason || op === 'feedback') reasons.set(key, text(a.reason, 2000));
  return task;
}

async function run({action, payload: p, source}) {
  return store.transaction(async state => {
    const before = structuredClone(state);
    db.state = state;
    db.migrate();
    const {rev, projects, tags} = state;
    const {events = [], reviews = []} = state.planning || {};
    const profile = reviews.at(-1)?.profile || '';
    if (action === 'list' || action === 'context') {
      let tasks = action === 'context' ? db.tasks() : state.tasks;
      if (p.projectId) tasks = tasks.filter(t => t.projectId === p.projectId);
      if (p.tag) tasks = tasks.filter(t => t.tags.includes(p.tag));
      if (p.search) tasks = tasks.filter(t => `${t.title} ${t.content}`.includes(p.search));
      return {rev, tasks, projects, tags, profile, now: new Date().toString()};
    }
    if (action === 'history') {
      const since = Date.now() - number(p.days ?? 30, 1, 3650) * 86400000;
      return {rev, profile, events: events.filter(e => e.at >= since), reviews: reviews.filter(r => r.at >= since),
        focus: state.pomodoros.filter(f => f.startTime >= since && f.completed && f.taskId)};
    }
    if (action === 'reset') {
      keys(p, ['confirm']);
      check(p.confirm === true, '初始化待办清单需要 confirm: true');
      const inbox = state.projects.find(project => project.isInbox) || {
        id: 'inbox', name: '收集箱', color: '', isInbox: true, viewMode: 'list', sortOrder: 0, closed: false
      };
      state.projects = [inbox];
      state.tasks = [];
      state.tags = [];
      state.pomodoros = [];
      state.filters = [];
      state.planning = { events: [], reviews: [] };
      await store.writeStore(state);
      return {rev: state.rev, cleared: true, projects: state.projects, tasks: 0, tags: 0};
    }
    if (action === 'get') return {rev, results: [execute({...p, op: 'get'})]};
    if (p.rev !== undefined && p.rev !== rev) {
      throw Object.assign(new Error('清单已变化，请重新读取后再安排。'), {conflict: true});
    }
    if (action === 'review') {
      keys(p, ['rev','summary','profile']);
      const review = {at: Date.now(), source, summary: text(p.summary, 3000), profile: text(p.profile, 4000)};
      state.planning = {events, reviews: [...reviews, review].slice(-100)};
      await store.writeStore(state);
      return {rev: state.rev, ...review};
    }
    const actions = action === 'apply' ? p.actions : [{...p, op: action}];
    check(Array.isArray(actions) && actions.length && actions.length <= 100, '需要 1 到 100 项操作');
    const results = [];
    for (const a of actions) {
      const item = execute(a);
      if (a.ref) {
        const ref = '$' + text(a.ref, 60);
        check(item.id && !refs.has(ref), '引用无效或重复');
        refs.set(ref, item.id);
      }
      results.push(item);
    }
    store.recordChanges(before, state, source, reasons);
    await store.writeStore(state);
    return {rev: state.rev, results};
  });
}

try {
  console.log(JSON.stringify(await run(JSON.parse(readFileSync(0, 'utf8')))));
} catch (error) {
  console.log(JSON.stringify({error: error.message, conflict: !!error.conflict}));
  process.exitCode = 1;
}
