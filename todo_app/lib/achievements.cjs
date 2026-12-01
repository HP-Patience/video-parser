'use strict';
/**
 * 成就：把「坚持」变成看得见的东西。
 *
 * 设计要点：
 *  - 判定是「按当前状态算指标 ≥ 目标」，不依赖历史事件，所以老数据也能一次性补发。
 *  - 解锁后写进 state.achievements[id] = 时间戳，之后永不撤销（即使指标回落）。
 *  - 纯函数 + 一个 check()，服务端、CLI 共用同一套定义。
 */
const D = require('./date.cjs');

/** 成就表：metric 对应 metrics() 里的字段 */
const LIST = [
  { id: 'first_task', name: '开张', desc: '完成第一个任务', emoji: '🌱', metric: 'tasks', target: 1 },
  { id: 'task_10', name: '小有进展', desc: '累计完成 10 个任务', emoji: '📗', metric: 'tasks', target: 10 },
  { id: 'task_50', name: '渐入佳境', desc: '累计完成 50 个任务', emoji: '📘', metric: 'tasks', target: 50 },
  { id: 'task_200', name: '老手', desc: '累计完成 200 个任务', emoji: '📚', metric: 'tasks', target: 200 },

  { id: 'streak_3', name: '连续三天', desc: '连续 3 天都有完成', emoji: '🔥', metric: 'streakBest', target: 3 },
  { id: 'streak_7', name: '一周不断', desc: '连续 7 天都有完成', emoji: '🔥', metric: 'streakBest', target: 7 },
  { id: 'streak_30', name: '月度坚持', desc: '连续 30 天都有完成', emoji: '🏔️', metric: 'streakBest', target: 30 },

  { id: 'week_20', name: '高产一周', desc: '本周完成 20 个任务', emoji: '🚀', metric: 'weekDone', target: 20 },

  { id: 'level_5', name: '五级', desc: '升到 5 级', emoji: '⭐', metric: 'level', target: 5 },
  { id: 'level_10', name: '十级', desc: '升到 10 级', emoji: '🌟', metric: 'level', target: 10 },
  { id: 'level_25', name: '二十五级', desc: '升到 25 级', emoji: '💫', metric: 'level', target: 25 },

  { id: 'gold_100', name: '存钱罐', desc: '手里有 100 金币', emoji: '🪙', metric: 'gold', target: 100 },
  { id: 'gold_500', name: '小富', desc: '手里有 500 金币', emoji: '💰', metric: 'gold', target: 500 },
  { id: 'gold_2000', name: '阔绰', desc: '手里有 2000 金币', emoji: '🏦', metric: 'gold', target: 2000 },

  { id: 'focus_10h', name: '专注十小时', desc: '累计专注 10 小时', emoji: '⏳', metric: 'focusMin', target: 600 },
  { id: 'focus_50h', name: '深度工作者', desc: '累计专注 50 小时', emoji: '🧠', metric: 'focusMin', target: 3000 },

  { id: 'habit_50', name: '习惯养成', desc: '习惯打卡 50 次', emoji: '🔁', metric: 'habits', target: 50 },

  { id: 'pet_1', name: '第一只宠物', desc: '领养一只宠物', emoji: '🐾', metric: 'pets', target: 1 },
  { id: 'pet_10', name: '动物园', desc: '集齐 10 只宠物', emoji: '🦁', metric: 'pets', target: 10 },
  { id: 'mount_1', name: '骑手', desc: '养出第一只坐骑', emoji: '🐎', metric: 'mounts', target: 1 },
  { id: 'gear_10', name: '装备党', desc: '拥有 10 件装备', emoji: '🛡️', metric: 'gear', target: 10 },

  { id: 'redeem_1', name: '奖励自己', desc: '兑换一次现实奖励', emoji: '🎁', metric: 'redeem', target: 1 },
  { id: 'redeem_10', name: '会犒劳自己', desc: '兑换 10 次现实奖励', emoji: '🍰', metric: 'redeem', target: 10 }
];

const BY_ID = new Map(LIST.map((a) => [a.id, a]));

/* ------------------------------ 指标 ------------------------------ */

/** 从一堆「有完成的日期」算最长连续天数 */
function longestStreak(dayKeys) {
  const days = [...dayKeys].sort();
  let best = 0;
  let run = 1;
  for (let i = 0; i < days.length; i += 1) {
    if (i === 0) {
      run = 1;
    } else {
      const prev = new Date(`${days[i - 1]}T00:00:00`).getTime();
      const cur = new Date(`${days[i]}T00:00:00`).getTime();
      run = Math.round((cur - prev) / 86400000) === 1 ? run + 1 : 1;
    }
    best = Math.max(best, run);
  }
  return days.length ? best : 0;
}

/** 到今天为止仍然连续的完成天数（今天没完成但从昨天连续也算） */
function currentStreak(dayKeys, now = new Date()) {
  if (!dayKeys.size) return 0;
  let cursor = D.startOfDay(now);
  if (!dayKeys.has(D.dayKey(cursor))) {
    cursor = D.addDays(cursor, -1);
    if (!dayKeys.has(D.dayKey(cursor))) return 0;
  }
  let n = 0;
  while (dayKeys.has(D.dayKey(cursor))) {
    n += 1;
    cursor = D.addDays(cursor, -1);
  }
  return n;
}

function metrics(state, now = new Date()) {
  const p = state.player || {};
  const counters = p.counters || {};
  const tasks = state.tasks || [];

  const doneRoots = tasks.filter((t) => t.status === 2 && t.completedTime && !t.parentId && !t.deleted);
  const days = new Set(doneRoots.map((t) => D.dayKey(new Date(t.completedTime))));

  const today = D.startOfDay(now);
  const weekFrom = D.addDays(today, -6).getTime();
  const weekDone = doneRoots.filter((t) => Number(t.completedTime) >= weekFrom).length;

  const focusMin = (state.pomodoros || [])
    .filter((x) => (x.type || 'focus') === 'focus' && x.completed !== false)
    .reduce((n, x) => n + (Number(x.duration) || 0), 0);

  const redeem = (state.rewards || []).reduce((n, r) => n + (Number(r.redeemCount) || 0), 0);

  return {
    tasks: Math.max(Number(counters.tasks) || 0, doneRoots.length),
    streakBest: longestStreak(days),
    streakNow: currentStreak(days, now),
    weekDone,
    level: Number(p.level) || 1,
    gold: Number(p.gold) || 0,
    focusMin,
    habits: Number(counters.habits) || 0,
    pets: (p.pets || []).length,
    mounts: (p.mounts || []).length,
    gear: (p.owned || []).length,
    redeem
  };
}

/* ------------------------------ 判定 ------------------------------ */

/** 带进度的完整列表，给界面和 CLI 用 */
function progressList(state, now = new Date()) {
  const m = metrics(state, now);
  const unlocked = (state.achievements && typeof state.achievements === 'object') ? state.achievements : {};
  return LIST.map((a) => {
    const value = Number(m[a.metric]) || 0;
    return Object.assign({}, a, {
      value,
      pct: Math.min(100, Math.round((value / a.target) * 100)),
      unlocked: Boolean(unlocked[a.id]),
      at: unlocked[a.id] || null
    });
  });
}

/**
 * 检查并解锁。返回本次新解锁的成就数组（空数组表示没有变化）。
 * 直接把 unlocked 写进 state.achievements。
 */
function check(state, now = new Date()) {
  if (!state.achievements || typeof state.achievements !== 'object' || Array.isArray(state.achievements)) {
    state.achievements = {};
  }
  const m = metrics(state, now);
  const fresh = [];
  for (const a of LIST) {
    if (state.achievements[a.id]) continue;
    const value = Number(m[a.metric]) || 0;
    if (value >= a.target) {
      state.achievements[a.id] = now.getTime();
      fresh.push(Object.assign({}, a, { value }));
    }
  }
  return fresh;
}

module.exports = { LIST, BY_ID, metrics, progressList, check, longestStreak, currentStreak };
