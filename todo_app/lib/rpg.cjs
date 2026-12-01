'use strict';
/**
 * RPG 激励层：等级、经验、生命、金币的结算规则（本地服务与 CLI 共用）
 *
 * 设计约束：
 *  - 纯函数：只读写传入的 state，不碰文件系统、不依赖时间之外的全局状态，便于测试。
 *  - 结算入口统一为 reconcile(前后两份 state)，通过「比对差异」发放奖励，
 *    这样界面点完成、CLI 敲 dida task complete、AI Agent 批量勾选都走同一条路。
 *  - 等级曲线与 HP 上限沿用 Habitica 的公开设定（HabitRPG/habitica 的 statHelpers），
 *    数值逻辑是独立重写，没有引入其 GPL 代码。
 *
 * 状态保存在 state.player，事件流水在 state.events（最多保留 500 条）。
 */

const MAX_LEVEL = 99;
const BASE_HP = 50;
const EVENT_LIMIT = 500;

/** 调平衡就改这里，单位统一为「点」 */
const RULES = {
  task: {
    xp: 6,
    xpPerPriority: 4,
    gold: 2,
    goldPerPriority: 1,
    // 复杂度加成：让「难任务」比「点一下就算完的小事」更值钱
    subtaskXp: 2,
    subtaskCap: 6,
    noteSteps: [{ len: 40, xp: 1 }, { len: 160, xp: 1 }, { len: 400, xp: 1 }],
    timedXp: 1,
    repeatXp: 1,
    weightMin: 0.5,
    weightMax: 3
  },
  habit: { xp: 5, gold: 1 },
  pomodoro: { xp: 3, gold: 2 },
  daily: { hpPerTask: 3, hpCap: 15 },
  faint: { goldKeep: 0.5, levelLoss: 1 },
  // 升级的实打实收益：生命上限增加，扛得住更多逾期惩罚
  levelUp: { hpGain: 5 },
};

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

/* ------------------------------ 玩家状态 ------------------------------ */

function defaultPlayer() {
  return {
    klass: 'warrior',
    level: 1,
    xp: 0,
    hp: BASE_HP,
    maxHp: BASE_HP,
    gold: 0,
    equipment: {
      weapon: 'weapon_warrior_0',
      armor: 'armor_warrior_1',
      head: null,
      shield: null,
      back: null,
      body: null,
      headAccessory: null,
      eyewear: null
    },
    owned: ['weapon_warrior_0', 'armor_warrior_1'],
    pets: [],
    mounts: [],
    currentPet: null,
    currentMount: null,
    appearance: { size: 'broad', skin: '0ff591', shirt: 'broad_shirt_white', hairStyle: 'bangs_1', hairColor: 'black', hairBase: 'base_10' },
    counters: { tasks: 0, habits: 0, pomodoros: 0, faints: 0, battle: 0 },
    bossHp: {},
    bossCleared: [],
    lastDailyCheck: null,
    createdTime: Date.now()
  };
}

/** 把老数据/残缺数据补成合法 player（浅合并 + 关键子对象按默认值补齐） */
function normalizePlayer(input) {
  const base = defaultPlayer();
  const p = Object.assign(base, input || {});
  p.equipment = Object.assign(base.equipment, (input && input.equipment) || {});
  p.appearance = Object.assign(base.appearance, (input && input.appearance) || {});
  p.counters = Object.assign(base.counters, (input && input.counters) || {});
  for (const key of ['owned', 'pets', 'mounts']) {
    if (!Array.isArray(p[key])) p[key] = [];
  }
  if (!p.bossHp || typeof p.bossHp !== 'object' || Array.isArray(p.bossHp)) p.bossHp = {};
  if (!Array.isArray(p.bossCleared)) p.bossCleared = [];
  if (p.currentPet === undefined) p.currentPet = null;
  if (p.currentMount === undefined) p.currentMount = null;
  // 早期版本把基础头部当成头盔存过，它其实是固定图层，不属于装备
  if (p.equipment.head === 'head_0') p.equipment.head = null;
  p.level = clamp(Math.round(Number(p.level) || 1), 1, MAX_LEVEL);
  p.maxHp = Math.max(1, Number(p.maxHp) || BASE_HP);
  // 老存档补齐升级应得的生命上限，免得新规则只对之后升级的人生效
  p.maxHp = Math.max(p.maxHp, BASE_HP + (p.level - 1) * RULES.levelUp.hpGain);
  p.hp = clamp(Number(p.hp) || 0, 0, p.maxHp);
  p.xp = Math.max(0, Number(p.xp) || 0);
  p.gold = Math.max(0, Number(p.gold) || 0);
  return p;
}

/** state 上确保 player / events 存在，返回 player */
function ensure(state) {
  if (!state.player) state.player = defaultPlayer();
  state.player = normalizePlayer(state.player);
  if (!Array.isArray(state.events)) state.events = [];
  return state.player;
}

/* ------------------------------ 等级曲线 ------------------------------ */

/** 当前等级升到下一级需要的经验 */
function xpToNext(level) {
  const lvl = clamp(Math.round(Number(level) || 1), 1, MAX_LEVEL);
  if (lvl < 5) return 25 * lvl;
  if (lvl === 5) return 150;
  return Math.round((((lvl ** 2) * 0.25) + (10 * lvl) + 139.75) / 10) * 10;
}

/** 给界面/CLI 用的进度快照 */
function progress(player) {
  const p = normalizePlayer(player);
  const need = xpToNext(p.level);
  return {
    level: p.level,
    xp: p.xp,
    need,
    pct: need > 0 ? clamp(p.xp / need, 0, 1) : 0,
    hp: p.hp,
    maxHp: p.maxHp,
    hpPct: p.maxHp > 0 ? clamp(p.hp / p.maxHp, 0, 1) : 0,
    gold: p.gold,
    klass: p.klass
  };
}

/* ------------------------------ 战力 ------------------------------ */

/**
 * 战力：等级、装备、宠物/坐骑、成就的综合评分，用来衡量「能打多难的 boss」。
 * 装备分由调用方按道具目录折算后传入，本模块只做纯计算。
 */
function power(player, extras = {}) {
  const p = normalizePlayer(player);
  return Math.round(
    p.level * 10 +
      (Number(extras.gearScore) || 0) +
      (p.pets || []).length * 2 +
      (p.mounts || []).length * 5 +
      (Number(extras.achievements) || 0) * 3
  );
}

/** 单件装备的价值折算成战力分 */
function gearPower(value) {
  return Math.round((Number(value) || 0) / 25);
}

/* ------------------------------ Boss ------------------------------ */

/**
 * Boss 清单。power 是准入门槛（战力），cost 是开战消耗的战绩点，
 * hp 是总血量（每挑战一次扣掉当前战力那么多），gold/xp 是通关奖励。
 * 战绩点来源：完成任务 +1、习惯达标 +1、专注一次 +2。
 */
const BOSSES = [
  { id: 'slime', name: '拖延史莱姆', power: 25, cost: 2, hp: 40, gold: 40, xp: 30, desc: '一滩黏糊糊的拖延，专挑小事下手。' },
  { id: 'troll', name: '摸鱼巨魔', power: 60, cost: 5, hp: 150, gold: 120, xp: 90, desc: '靠你每一次「等会儿再说」长大。' },
  { id: 'chaos', name: '混沌魔王', power: 150, cost: 12, hp: 500, gold: 400, xp: 300, desc: '所有没做完的事，在暗处堆成的一座塔。' }
];

function bossInfo(id) {
  return BOSSES.find((b) => b.id === id) || null;
}

/**
 * 挑战 boss：消耗战绩点，按当前战力扣血；血量归零才算通关并结算奖励。
 * ctx.power 由调用方算好传入（装备分要读道具目录，本模块不碰文件系统）。
 */
function challenge(state, id, ctx = {}) {
  const p = ensure(state);
  const b = bossInfo(id);
  if (!b) throw new Error(`没有这个 boss：${id}`);
  if ((p.bossCleared || []).includes(id)) throw new Error(`「${b.name}」已经打倒了`);

  const pw = Math.round(Number(ctx.power) || 0);
  if (pw < b.power) throw new Error(`战力不够：「${b.name}」需要 ${b.power}，你现在 ${pw}`);
  const battle = Number(p.counters.battle) || 0;
  if (battle < b.cost) {
    throw new Error(`战绩点不够：开战要 ${b.cost} 点，你现在 ${battle} 点（完成任务 +1，专注 +2）`);
  }

  p.counters.battle = battle - b.cost;
  if (!p.bossHp || typeof p.bossHp !== 'object') p.bossHp = {};
  const hpLeft = Math.max(0, (Number(p.bossHp[id]) || b.hp) - pw);
  const result = { boss: b, damage: pw, hp: hpLeft, hpMax: b.hp, cleared: false, gold: 0, xp: 0, levels: [] };

  if (hpLeft <= 0) {
    delete p.bossHp[id];
    if (!Array.isArray(p.bossCleared)) p.bossCleared = [];
    p.bossCleared.push(id);
    const res = settle(state, { type: 'boss', xp: b.xp, gold: b.gold, note: `击败 ${b.name}` });
    result.cleared = true;
    result.gold = b.gold;
    result.xp = b.xp;
    result.levels = res.levels;
    result.fainted = res.fainted;
  } else {
    p.bossHp[id] = hpLeft;
  }
  return result;
}

/* ------------------------------ 结算 ------------------------------ */

/**
 * 施加一次结算。delta 里的 xp/gold/hp 可正可负（负数为扣减/退款）。
 * 返回本次产生的变化，供 CLI 打印或界面做动效。
 */
function settle(state, delta) {
  const p = ensure(state);
  const xp = Math.round(Number(delta.xp) || 0);
  const gold = Math.round(Number(delta.gold) || 0);
  const hp = Math.round(Number(delta.hp) || 0);
  if (!xp && !gold && !hp) return { xp: 0, gold: 0, hp: 0, levels: [], fainted: false };

  const beforeHp = p.hp;
  p.gold = Math.max(0, p.gold + gold);
  p.hp = clamp(p.hp + hp, 0, p.maxHp);
  p.xp += xp;

  const levels = [];
  while (p.level < MAX_LEVEL && p.xp >= xpToNext(p.level)) {
    p.xp -= xpToNext(p.level);
    p.level += 1;
    p.maxHp += RULES.levelUp.hpGain;
    p.hp = Math.min(p.maxHp, p.hp + RULES.levelUp.hpGain);
    levels.push(p.level);
  }
  // 退款可能把经验打成负数：逐级回退
  while (p.xp < 0 && p.level > 1) {
    p.level -= 1;
    p.xp += xpToNext(p.level);
    p.maxHp = Math.max(BASE_HP, p.maxHp - RULES.levelUp.hpGain);
    p.hp = Math.min(p.hp, p.maxHp);
  }
  if (p.xp < 0) p.xp = 0;

  let fainted = false;
  if (hp < 0 && p.hp <= 0) {
    faint(p);
    fainted = true;
  }

  logEvent(state, {
    type: delta.type || 'misc',
    xp: delta.type === 'daily' ? 0 : xp,
    gold,
    hp: p.hp - beforeHp,
    note: delta.note || ''
  });

  return { xp, gold, hp: p.hp - beforeHp, levels, fainted };
}

/** 生命归零：掉一级、金币减半、血量回满 */
function faint(player) {
  player.level = Math.max(1, player.level - RULES.faint.levelLoss);
  player.gold = Math.floor(player.gold * RULES.faint.goldKeep);
  player.hp = player.maxHp;
  player.counters.faints = (player.counters.faints || 0) + 1;
}

function logEvent(state, event) {
  state.events.push(Object.assign({ t: Date.now() }, event));
  if (state.events.length > EVENT_LIMIT) {
    state.events.splice(0, state.events.length - EVENT_LIMIT);
  }
}

/* ------------------------------ 差异结算 ------------------------------ */

/**
 * 比对操作前后的两份 state，把「任务完成 / 习惯达标 / 番茄结束」折算成奖励。
 * 只关心状态迁移，所以重复调用不会重复发奖（幂等）。
 */
function reconcile(before, after) {
  const result = { xp: 0, gold: 0, hp: 0, gained: [], lost: [], fainted: false, levels: [] };
  if (!before || !after) return result;
  ensure(after);

  const add = (res) => {
    result.xp += res.xp;
    result.gold += res.gold;
    result.hp += res.hp;
    result.fainted = result.fainted || res.fainted;
    if (res.levels.length) result.levels.push(...res.levels);
  };

  // 1) 任务：0 → 2 发奖，2 → 0 退款（奖励按难度与清单倍率算）
  const prevTasks = new Map((before.tasks || []).map((t) => [t.id, t]));
  const subCount = new Map();
  for (const t of after.tasks || []) {
    if (t.parentId) subCount.set(t.parentId, (subCount.get(t.parentId) || 0) + 1);
  }
  const weights = new Map((after.projects || []).map((p) => [p.id, Number(p.xpWeight) || 1]));

  for (const task of after.tasks || []) {
    const prev = prevTasks.get(task.id);
    const wasDone = Boolean(prev && prev.status === 2);
    const isDoneNow = task.status === 2 && !task.deleted;
    const ctx = { subtasks: subCount.get(task.id) || 0, weight: weights.get(task.projectId) || 1 };
    if (isDoneNow && !wasDone) {
      add(settle(after, taskReward(task, ctx)));
      after.player.counters.tasks += 1;
      after.player.counters.battle = (Number(after.player.counters.battle) || 0) + 1;
      result.gained.push(task.title || task.id);
    } else if (!isDoneNow && wasDone) {
      add(settle(after, taskReward(task, Object.assign({}, ctx, { sign: -1 }))));
      after.player.counters.tasks = Math.max(0, after.player.counters.tasks - 1);
      after.player.counters.battle = Math.max(0, (Number(after.player.counters.battle) || 0) - 1);
      result.lost.push(task.title || task.id);
    }
  }

  // 2) 习惯：按天比较是否跨过目标
  const prevHabits = new Map((before.habits || []).map((h) => [h.id, h]));
  for (const habit of after.habits || []) {
    const prev = prevHabits.get(habit.id);
    const prevRecords = (prev && prev.records) || {};
    const records = habit.records || {};
    const goal = Number(habit.goal) || 1;
    const reachedNow = new Set();
    for (const key of Object.keys(records)) {
      const nowVal = habitValue(records[key], goal);
      const prevVal = habitValue(prevRecords[key], goal);
      if (nowVal >= goal && prevVal < goal) reachedNow.add(key);
    }
    for (const key of Object.keys(prevRecords)) {
      const prevVal = habitValue(prevRecords[key], goal);
      const nowVal = habitValue(records[key], goal);
      if (prevVal >= goal && nowVal < goal) {
        add(settle(after, { type: 'habit', xp: -RULES.habit.xp, gold: -RULES.habit.gold, note: habit.name }));
        after.player.counters.habits = Math.max(0, after.player.counters.habits - 1);
        after.player.counters.battle = Math.max(0, (Number(after.player.counters.battle) || 0) - 1);
        result.lost.push(habit.name);
      }
    }
    for (const key of reachedNow) {
      add(settle(after, { type: 'habit', xp: RULES.habit.xp, gold: RULES.habit.gold, note: `${habit.name} · ${key}` }));
      after.player.counters.habits += 1;
      after.player.counters.battle = (Number(after.player.counters.battle) || 0) + 1;
      result.gained.push(habit.name);
    }
  }

  // 3) 番茄：新增的专注记录
  const prevPomoIds = new Set((before.pomodoros || []).map((p) => p.id));
  for (const rec of after.pomodoros || []) {
    if (prevPomoIds.has(rec.id)) continue;
    if (rec.type && rec.type !== 'focus') continue;
    if (rec.completed === false) continue;
    add(settle(after, { type: 'pomodoro', xp: RULES.pomodoro.xp, gold: RULES.pomodoro.gold, note: `${rec.duration || 25} 分钟` }));
    after.player.counters.pomodoros += 1;
    after.player.counters.battle = (Number(after.player.counters.battle) || 0) + 2;
  }

  return result;
}

/**
 * 复杂度加成：子任务数 + 备注详细程度 + 是否定时 + 是否重复。
 * 目的是让「拆成五步的项目任务」比「买瓶水」值钱，而不是只看优先级。
 */
function complexity(task, subtasks = 0) {
  const t = RULES.task;
  let xp = Math.min(t.subtaskCap, Math.max(0, Number(subtasks) || 0) * t.subtaskXp);
  const len = String(task.content || '').length;
  for (const step of t.noteSteps) {
    if (len >= step.len) xp += step.xp;
  }
  if (task.dueDate && task.allDay === false) xp += t.timedXp;
  if (task.repeat) xp += t.repeatXp;
  return xp;
}

/**
 * 单个任务的奖励。
 * ctx: { subtasks, weight, sign } —— weight 是清单的经验倍率（project.xpWeight）
 */
function taskReward(task, ctx = {}) {
  const sign = ctx.sign === undefined ? 1 : ctx.sign;
  const prio = clamp(Math.round(Number(task.priority) || 0), 0, 3);
  const comp = complexity(task, ctx.subtasks || 0);
  const weight = clamp(Number(ctx.weight) || 1, RULES.task.weightMin, RULES.task.weightMax);

  const xp = Math.round((RULES.task.xp + prio * RULES.task.xpPerPriority + comp) * weight);
  const gold = Math.round((RULES.task.gold + prio * RULES.task.goldPerPriority) * weight) + Math.min(2, Math.floor(comp / 4));
  return {
    type: 'task',
    xp: sign * xp,
    gold: sign * gold,
    note: task.title || task.id,
    complexity: comp,
    weight
  };
}

function habitValue(v, goal) {
  if (v === true) return goal;
  return Number(v) || 0;
}

/* ------------------------------ 每日结算 ------------------------------ */

/** 本地时区的 YYYY-MM-DD */
function dayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 过期任务扣血。一天只结一次；首次运行只记录日期、不惩罚
 * （否则第一次打开会把历史逾期任务一次性算成重伤）。
 */
function dailyCheck(state, now = new Date()) {
  const p = ensure(state);
  const today = dayKey(now);
  if (p.lastDailyCheck === today) return { date: today, skipped: true, overdue: 0, hpLost: 0 };
  if (!p.lastDailyCheck) {
    p.lastDailyCheck = today;
    return { date: today, firstRun: true, overdue: 0, hpLost: 0 };
  }

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const overdue = (state.tasks || []).filter(
    (t) => !t.deleted && t.status !== 2 && Number(t.dueDate) && Number(t.dueDate) < start.getTime()
  );
  if (!overdue.length) {
    p.lastDailyCheck = today;
    return { date: today, overdue: 0, hpLost: 0 };
  }

  const dmg = Math.min(RULES.daily.hpCap, overdue.length * RULES.daily.hpPerTask);
  const res = settle(state, { type: 'daily', hp: -dmg, note: `${overdue.length} 个任务已过期` });
  // settle 内部的 ensure 可能重建了 player 对象，这里必须重新取
  state.player.lastDailyCheck = today;
  return { date: today, overdue: overdue.length, hpLost: -res.hp, fainted: res.fainted };
}

/** 一次完整的「打开就结算」：先补差异，再做当日检查 */
function tick(state, before, now) {
  const rc = reconcile(before, state);
  const daily = dailyCheck(state, now);
  return { reconcile: rc, daily, progress: progress(state.player) };
}

module.exports = {
  MAX_LEVEL,
  BASE_HP,
  RULES,
  defaultPlayer,
  normalizePlayer,
  ensure,
  xpToNext,
  progress,
  power,
  gearPower,
  BOSSES,
  bossInfo,
  challenge,
  settle,
  reconcile,
  dailyCheck,
  tick,
  dayKey,
  logEvent,
  complexity,
  taskReward
};
