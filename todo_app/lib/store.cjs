'use strict';
/**
 * 存储层（CLI 与本地服务共用，保证读写语义完全一致）
 * 数据文件 data/store.json，写入用临时文件 + 原子替换，每次保存留快照到 data/backups（滚动 40 份）
 */
const fs = require('fs');
const path = require('path');
const demo = require('./demo-data.cjs');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DIDA_DATA_DIR ? path.resolve(process.env.DIDA_DATA_DIR) : path.join(ROOT, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
const PORT_FILE = path.join(DATA_DIR, 'port.txt');
const MAX_BACKUPS = 40;

function ensureDirs() {
  for (const dir of [DATA_DIR, BACKUP_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}

function emptyState() {
  const now = Date.now();
  return {
    schema: 1,
    rev: 0,
    updatedAt: now,
    settings: {
      accent: '#4772FA',
      sidebarWidth: 245,
      showCompleted: true,
      detailStyle: 'popover',
      dateFormat: 'task',
      panelCollapsed: false,
      railCollapsed: false,
      panelGroups: { projects: false, tags: false },
      weekStart: 1,
      userName: '我',
      sortMode: 'smart',
      hideEmptyLists: false,
      pomo: { focus: 25, short: 5, long: 15, longEvery: 4, dailyGoal: 4, autoStart: false, sound: true },
      sound: { taskDone: true },
      shortcuts: { addTask: 'Alt+Shift+A', palette: 'Ctrl+K', today: 'T', search: 'Ctrl+F' }
    },
    projects: [{ id: 'inbox', name: '收集箱', color: '', isInbox: true, viewMode: 'list', sortOrder: 0, closed: false }],
    tasks: [],
    tags: [],
    pomodoros: [],
    filters: []
  };
}

function normalize(data) {
  const base = emptyState();
  // 先抓住默认 settings：下一行会把 base.settings 整个换成 data.settings，
  // 之后 base.settings 就是用户存档里的对象，拿它当默认值会漏字段甚至为 undefined。
  const def = base.settings;
  const out = Object.assign(base, data || {});
  const src = (data && data.settings) || {};
  out.settings = Object.assign({}, def, src);
  out.settings.pomo = Object.assign({}, def.pomo, src.pomo || {});
  out.settings.sound = Object.assign({}, def.sound, src.sound || {});
  out.settings.shortcuts = Object.assign({}, def.shortcuts, src.shortcuts || {});
  out.settings.panelGroups = Object.assign({}, def.panelGroups, src.panelGroups || {});
  for (const key of ['projects', 'tasks', 'tags', 'pomodoros', 'filters']) {
    if (!Array.isArray(out[key])) out[key] = [];
  }
  delete out.habits;
  delete out.countdowns;
  out.pomodoros.forEach((pomodoro) => delete pomodoro.habitId);
  const usedTaskIds = new Set(out.tasks.filter((task) => task.id).map((task) => String(task.id)));
  out.tasks.forEach((task, index) => {
    if (!task.id) {
      const created = Number(task.createdTime) || 0;
      let id = `t_legacy_${created.toString(36)}_${index.toString(36)}`;
      let suffix = 1;
      while (usedTaskIds.has(id)) id = `t_legacy_${created.toString(36)}_${index.toString(36)}_${suffix++}`;
      task.id = id;
    }
    usedTaskIds.add(String(task.id));
  });
  if (!out.projects.some((p) => p.id === 'inbox')) out.projects.unshift(base.projects[0]);
  return out;
}

function readStore() {
  ensureDirs();
  try {
    return normalize(JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')));
  } catch (err) {
    if (err.code === 'ENOENT') {
      // 首次生成的任务 ID 必须在 Web 和 CLI 间一致；并发初始化不能覆盖已有存档。
      const initial = normalize(demo.buildDemoState());
      const tmp = `${STORE_FILE}.${process.pid}.init`;
      fs.writeFileSync(tmp, JSON.stringify(initial, null, 2), 'utf8');
      try {
        fs.linkSync(tmp, STORE_FILE);
        return initial;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        return normalize(JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')));
      } finally {
        fs.unlinkSync(tmp);
      }
    }
    throw new Error('待办数据读取失败，已停止写入。请检查数据文件或备份。');
  }
}

let writeChain = Promise.resolve();

// Keep read, merge and atomic replacement together across CLI processes and the web app.
async function transaction(fn) {
  ensureDirs();
  const lock = STORE_FILE + '.lock';
  const until = Date.now() + 5000;
  let fd;
  while (fd === undefined) {
    try { fd = fs.openSync(lock, 'wx'); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= until) throw new Error('待办库正忙，请稍后重试。若进程异常退出，请检查 store.json.lock。');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  try { return await fn(readStore()); }
  finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

function recordChanges(before, after, source, reasons = new Map()) {
  const fields = ['title', 'projectId', 'parentId', 'dueDate', 'allDay', 'minutes', 'priority', 'tags',
    'status', 'completedTime', 'abandoned', 'deleted', 'sortOrder'];
  const snapshot = t => t && Object.fromEntries(fields.map(k => [k, t[k]]));
  const old = new Map(before.tasks.map(t => [t.id, snapshot(t)]));
  const current = new Map(after.tasks.map(t => [t.id, snapshot(t)]));
  const history = after.planning ??= { events: [], reviews: [] };
  for (const id of new Set([...old.keys(), ...current.keys()])) {
    const from = old.get(id), to = current.get(id);
    if (JSON.stringify(from) === JSON.stringify(to) && !reasons.has(id)) continue;
    history.events.push({ id, at: Date.now(), source, from, to, reason: reasons.get(id) || '' });
  }
  history.events = history.events.slice(-5000);
}

function writeStore(state) {
  const pending = writeChain.then(
    () =>
      new Promise((resolve, reject) => {
        try {
          ensureDirs();
          state.rev = (Number(state.rev) || 0) + 1;
          state.updatedAt = Date.now();
          const tmp = STORE_FILE + '.tmp';
          fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
          if (fs.existsSync(STORE_FILE)) {
            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            try {
              fs.copyFileSync(STORE_FILE, path.join(BACKUP_DIR, `store-${stamp}.json`));
            } catch (_) {}
          }
          fs.renameSync(tmp, STORE_FILE);
          pruneBackups();
          resolve();
        } catch (err) {
          reject(err);
        }
      })
  );
  writeChain = pending.catch(() => {});
  return pending;
}

/**
 * 三路合并：把界面上传的 state 合并进磁盘上最新的 state。
 * 目的：界面开着时 CLI（或另一个窗口）写进来的改动不会被界面保存覆盖掉。
 *
 * 判据是每个实体的 modifiedTime（没有就用 updatedAt）：
 *  - 只在这一侧存在 → 保留
 *  - 两侧都有且内容相同 → 保留
 *  - 磁盘上的更新（CLI 刚写的）→ 以磁盘为准
 *  - base 里有、界面删掉了 → 视为界面删除
 */
function mergeStates(base, disk, incoming) {
  const out = normalize(disk);
  const baseIds = new Map((base.tasks || []).map((t) => [t.id, t]));
  const incIds = new Map((incoming.tasks || []).map((t) => [t.id, t]));
  const diskIds = new Map((out.tasks || []).map((t) => [t.id, t]));

  // 1) 界面新增或修改的任务
  for (const [id, it] of incIds) {
    const d = diskIds.get(id);
    const b = baseIds.get(id);
    if (!d) {
      // 磁盘上没有：界面新增的，或磁盘已删（base 有、disk 无 → 以磁盘删除为准）
      if (!b) out.tasks.push(it);
      continue;
    }
    const im = Number(it.modifiedTime || 0);
    const dm = Number(d.modifiedTime || 0);
    if (!b) {
      // 两边都有但 base 没有（罕见）：谁新用谁
      Object.assign(d, im >= dm ? it : d);
      continue;
    }
    // 界面改过才覆盖；没改过就保留磁盘版本（可能是 CLI 刚写的）
    const incChanged = JSON.stringify(it) !== JSON.stringify(b);
    const diskChanged = JSON.stringify(d) !== JSON.stringify(b);
    if (incChanged && !diskChanged) Object.assign(d, it);
    else if (incChanged && diskChanged) Object.assign(d, im >= dm ? it : d);
    // 都没改 / 只有磁盘改 → 保留磁盘
  }

  // 2) 界面删除的任务（base 有、incoming 无）
  for (const id of baseIds.keys()) {
    if (!incIds.has(id)) out.tasks = out.tasks.filter((t) => t.id !== id);
  }

  // 3) 其余集合（清单/标签/番茄/过滤器）：界面有内容的集合才整体采用
  for (const key of ['projects', 'tags', 'pomodoros', 'filters']) {
    const inc = incoming[key];
    const bs = base[key] || [];
    if (!Array.isArray(inc)) continue;
    // 界面这次没碰过这个集合（和 base 完全一样）→ 保留磁盘（含 CLI 的改动）
    const touched = JSON.stringify(inc) !== JSON.stringify(bs);
    if (!touched) continue;
    // 碰过就按 id 合并：磁盘里有而界面没有的（CLI 新增）要保留
    const byId = new Map((out[key] || []).map((x) => [x.id, x]));
    const incMap = new Map(inc.map((x) => [x.id, x]));
    for (const [id, x] of incMap) {
      const original = bs.find(item => item.id === id);
      if (!original || (byId.has(id) && JSON.stringify(original) !== JSON.stringify(x))) byId.set(id, x);
    }
    for (const id of bs.map((x) => x.id)) {
      if (!incMap.has(id)) byId.delete(id);
    }
    out[key] = Array.from(byId.values());
  }

  // 设置：界面碰过才采用
  if (incoming.settings && JSON.stringify(incoming.settings) !== JSON.stringify(base.settings || {})) {
    out.settings = Object.assign(out.settings, incoming.settings);
  }

  return out;
}

function pruneBackups() {  try {
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('store-') && f.endsWith('.json'))
      .sort();
    while (files.length > MAX_BACKUPS) {
      const victim = files.shift();
      try {
        fs.unlinkSync(path.join(BACKUP_DIR, victim));
      } catch (_) {}
    }
  } catch (_) {}
}

function listBackups() {
  ensureDirs();
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { name: f, size: st.size, time: st.mtimeMs };
    });
}

function readPort() {
  try {
    const n = Number(fs.readFileSync(PORT_FILE, 'utf8').trim());
    return Number.isFinite(n) && n > 0 ? n : 7799;
  } catch (_) {
    return 7799;
  }
}

module.exports = {
  ROOT,
  DATA_DIR,
  BACKUP_DIR,
  STORE_FILE,
  PORT_FILE,
  MAX_BACKUPS,
  ensureDirs,
  emptyState,
  normalize,
  mergeStates,
  transaction,
  recordChanges,
  readStore,
  writeStore,
  pruneBackups,
  listBackups,
  readPort
};
