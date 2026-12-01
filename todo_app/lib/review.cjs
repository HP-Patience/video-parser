'use strict';
/**
 * 周期回顾：把 tasks / events / pomodoros / habits 汇成一份「这周过得怎么样」的报告。
 *
 * 数据来源与取舍：
 *  - 完成数：tasks.completedTime（可靠，不受 events 500 条上限影响）
 *  - 金币收支：events（每笔结算都写流水，buy/pet/mount/redeem 记为负数）
 *  - 难度分布：用「当前规则」对已完成任务重算复杂度，属于估算（历史上子任务可能已删）
 *  - 专注时长：pomodoros.duration 累加
 *
 * 纯函数，不读写文件，服务和 CLI 共用。
 */
const D = require('./date.cjs');
const rpg = require('./rpg.cjs');

const SPEND_LABEL = {
  buy: '装备',
  pet: '领养宠物',
  mount: '喂养坐骑',
  redeem: '兑换奖励'
};

const BUCKETS = [
  { key: 'easy', label: '轻松', min: 0, max: 0 },
  { key: 'normal', label: '普通', min: 1, max: 3 },
  { key: 'hard', label: '有点难', min: 4, max: 6 },
  { key: 'tough', label: '硬骨头', min: 7, max: Infinity }
];

/* ------------------------------ 时间区间 ------------------------------ */

/**
 * period: 'week'（本周）| 'lastWeek'（上周）| 'days:7'（近 7 天）
 * 返回 { from, to, prevFrom, prevTo, label, days }
 */
function rangeOf(period = 'week', now = new Date()) {
  const today = D.startOfDay(now);
  const tomorrow = D.addDays(today, 1);

  if (/^days[:：]\s*\d+$/i.test(period)) {
    const n = Math.max(1, Math.min(365, Number(String(period).split(/[:：]/)[1])));
    const from = D.addDays(today, -(n - 1));
    const to = tomorrow;
    return {
      from, to,
      prevFrom: D.addDays(from, -n),
      prevTo: from,
      label: `近 ${n} 天`,
      days: n
    };
  }

  // 周一为一周开始
  const dow = (today.getDay() + 6) % 7; // 0=周一
  const monday = D.addDays(today, -dow);
  const nextMonday = D.addDays(monday, 7);

  if (period === 'lastWeek') {
    const prevMonday = D.addDays(monday, -7);
    return {
      from: prevMonday, to: monday,
      prevFrom: D.addDays(prevMonday, -7), prevTo: prevMonday,
      label: '上周', days: 7
    };
  }

  return {
    from: monday, to: nextMonday,
    prevFrom: D.addDays(monday, -7), prevTo: monday,
    label: '本周', days: 7
  };
}

const inRange = (ts, from, to) => Number(ts) >= from.getTime() && Number(ts) < to.getTime();

/* ------------------------------ 汇总 ------------------------------ */

function summarize(state, from, to) {
  const tasks = state.tasks || [];
  const events = state.events || [];
  const pomodoros = state.pomodoros || [];

  const subCount = new Map();
  for (const t of tasks) {
    if (t.parentId) subCount.set(t.parentId, (subCount.get(t.parentId) || 0) + 1);
  }
  const weights = new Map((state.projects || []).map((p) => [p.id, Number(p.xpWeight) || 1]));

  // 完成的任务：根任务与子项分开统计，避免「拆了 8 个子任务」把完成数撑爆
  const doneAll = tasks.filter((t) => t.status === 2 && t.completedTime && inRange(t.completedTime, from, to));
  const doneTasks = doneAll.filter((t) => !t.parentId);
  const doneSubs = doneAll.length - doneTasks.length;

  let xpFromTasks = 0;
  const withXp = doneTasks.map((t) => {
    const rw = rpg.taskReward(t, {
      subtasks: subCount.get(t.id) || 0,
      weight: weights.get(t.projectId) || 1
    });
    xpFromTasks += rw.xp;
    return {
      id: t.id,
      title: t.title || '(无标题)',
      complexity: rw.complexity,
      xp: rw.xp,
      gold: rw.gold,
      completedTime: t.completedTime
    };
  });

  // 金币与经验流水
  const inRangeEvents = events.filter((e) => inRange(e.t, from, to));
  let goldIn = 0;
  let goldOut = 0;
  let xpFromEvents = 0;
  const spend = new Map();
  const kinds = new Map();

  for (const e of inRangeEvents) {
    const gold = Number(e.gold) || 0;
    const xp = Number(e.xp) || 0;
    if (gold > 0) goldIn += gold;
    if (gold < 0) {
      goldOut += -gold;
      const key = e.type || 'misc';
      spend.set(key, (spend.get(key) || 0) + -gold);
    }
    if (xp > 0) xpFromEvents += xp;
    kinds.set(e.type || 'misc', (kinds.get(e.type || 'misc') || 0) + 1);
  }

  const focusPomos = pomodoros.filter((p) => (p.type || 'focus') === 'focus' && inRange(p.startTime, from, to));
  const minutes = focusPomos.reduce((n, p) => n + (Number(p.duration) || 0), 0);

  // 习惯打卡：统计区间内每天达标的次数
  let habitChecks = 0;
  for (const h of state.habits || []) {
    const goal = Number(h.goal) || 1;
    for (const [key, val] of Object.entries(h.records || {})) {
      const ts = new Date(`${key}T12:00:00`).getTime();
      if (!inRange(ts, from, to)) continue;
      const v = val === true ? goal : Number(val) || 0;
      if (v >= goal) habitChecks += 1;
    }
  }

  // 难度分布
  const buckets = BUCKETS.map((b) => ({ label: b.label, count: 0, xp: 0 }));
  for (const t of withXp) {
    const idx = BUCKETS.findIndex((b) => t.complexity >= b.min && t.complexity <= b.max);
    const slot = buckets[idx < 0 ? 0 : idx];
    slot.count += 1;
    slot.xp += t.xp;
  }

  const top = withXp.slice().sort((a, b) => b.xp - a.xp).slice(0, 3);

  return {
    done: doneTasks.length,
    subs: doneSubs,
    xp: xpFromEvents || xpFromTasks, // 优先用流水，没有流水时用规则估算（老数据/events 被截断）
    goldIn,
    goldOut,
    goldNet: goldIn - goldOut,
    minutes,
    pomodoros: focusPomos.length,
    habits: habitChecks,
    avgXp: doneTasks.length ? Math.round((xpFromEvents || xpFromTasks) / doneTasks.length) : 0,
    avgComplexity: withXp.length
      ? Math.round((withXp.reduce((n, t) => n + t.complexity, 0) / withXp.length) * 10) / 10
      : 0,
    spend: [...spend.entries()]
      .map(([type, gold]) => ({ type, label: SPEND_LABEL[type] || type, gold }))
      .sort((a, b) => b.gold - a.gold),
    buckets,
    top,
    events: inRangeEvents.length
  };
}

/* ------------------------------ 趋势与洞察 ------------------------------ */

function dailySeries(state, from, days) {
  const tasks = state.tasks || [];
  const events = state.events || [];
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const day = D.addDays(from, i);
    const next = D.addDays(day, 1);
    const done = tasks.filter((t) => t.status === 2 && t.completedTime && inRange(t.completedTime, day, next)).length;
    const xp = events
      .filter((e) => inRange(e.t, day, next) && Number(e.xp) > 0)
      .reduce((n, e) => n + (Number(e.xp) || 0), 0);
    out.push({ date: D.dayKey(day), label: '日一二三四五六'[day.getDay()], dow: day.getDay(), done, xp });
  }
  return out;
}

const pct = (now, prev) => {
  if (!prev) return now > 0 ? null : 0; // null = 上期没数据，不编百分比
  return Math.round(((now - prev) / prev) * 100);
};

function insights(cur, prev, daily) {
  const out = [];

  if (cur.done === 0 && cur.pomodoros === 0) {
    out.push('这一周没有完成记录，先从一个 10 分钟的小任务开始就好。');
    return out;
  }

  const doneDelta = pct(cur.done, prev.done);
  if (doneDelta === null) {
    out.push(`完成 ${cur.done} 个任务${cur.subs ? `（另有 ${cur.subs} 个子项）` : ''}，上期没有完成记录，没有可比的基线。`);
  } else if (Math.abs(doneDelta) >= 15) {
    out.push(`完成数比上期${doneDelta > 0 ? '多了' : '少了'} ${Math.abs(cur.done - prev.done)} 个（${doneDelta > 0 ? '+' : ''}${doneDelta}%）。`);
  } else if (cur.done) {
    out.push(`完成 ${cur.done} 个任务${cur.subs ? `（另有 ${cur.subs} 个子项）` : ''}，节奏和上期差不多。`);
  }

  if (cur.spend.length) {
    const top = cur.spend[0];
    const total = cur.spend.reduce((n, s) => n + s.gold, 0);
    const share = total ? Math.round((top.gold / total) * 100) : 0;
    out.push(`金币主要花在${top.label}（${top.gold} 金，占支出 ${share}%）。`);
  }

  if (cur.goldOut > cur.goldIn && cur.goldOut > 0) {
    out.push(`这期支出 ${cur.goldOut} 金、收入 ${cur.goldIn} 金，花超了 ${cur.goldOut - cur.goldIn} 金。`);
  } else if (cur.goldIn > 0) {
    out.push(`净攒下 ${cur.goldNet} 金，可以留着换点真东西。`);
  }

  if (cur.minutes) {
    out.push(`专注 ${(cur.minutes / 60).toFixed(1)} 小时（${cur.pomodoros} 个番茄），平均每个任务 ${cur.avgXp} XP。`);
  }

  // 加权是否合理的自查
  const heavy = cur.buckets[2].count + cur.buckets[3].count;
  if (cur.done >= 5) {
    if (heavy === 0) {
      out.push('这期完成的都是轻任务，难度加成一直没触发 —— 如果确实在啃硬骨头，记得拆子任务、写备注，让经验反映真实投入。');
    } else if (cur.avgXp >= 30) {
      out.push(`平均每个任务 ${cur.avgXp} XP 偏高，说明任务普遍偏重；如果觉得升级太快，可以调低 RULES 里的基数。`);
    }
  }

  const busiest = daily.slice().sort((a, b) => b.done - a.done)[0];
  if (busiest && busiest.done > 0) {
    out.push(`最勤快的是周${busiest.label}，完成 ${busiest.done} 个。`);
  }

  return out;
}

/* ------------------------------ Markdown 周报 ------------------------------ */

function toMarkdown(r) {
  const c = r.current;
  const pv = r.previous;
  const d = r.delta;
  const pctText = (n) => (n === null || n === undefined ? '—' : n > 0 ? `+${n}%` : `${n}%`);

  const out = [];
  out.push(`## ${r.label}回顾 · ${r.fromDate} ~ ${r.toDate}`);
  out.push('');
  out.push('| 指标 | 本期 | 上期 | 变化 |');
  out.push('| --- | --- | --- | --- |');
  out.push(`| 完成任务 | ${c.done} 个${c.subs ? `（+${c.subs} 子项）` : ''} | ${pv.done} 个 | ${pctText(d.done)} |`);
  out.push(`| 获得经验 | ${c.xp} XP | ${pv.xp} XP | ${pctText(d.xp)} |`);
  out.push(`| 金币收入 | +${c.goldIn} | +${pv.goldIn} | ${pctText(d.goldIn)} |`);
  out.push(`| 金币支出 | -${c.goldOut} | -${pv.goldOut} | — |`);
  out.push(`| 净金币 | ${c.goldNet >= 0 ? '+' : ''}${c.goldNet} | ${pv.goldNet >= 0 ? '+' : ''}${pv.goldNet} | — |`);
  out.push(`| 专注 | ${(c.minutes / 60).toFixed(1)} h（${c.pomodoros} 个番茄） | ${(pv.minutes / 60).toFixed(1)} h | ${pctText(d.minutes)} |`);
  out.push(`| 习惯打卡 | ${c.habits} 次 | ${pv.habits} 次 | — |`);
  out.push('');

  if (c.spend.length) {
    out.push(`**金币去向**：${c.spend.map((s) => `${s.label} ${s.gold} 金`).join(' · ')}`);
    out.push('');
  }

  const buckets = c.buckets.filter((b) => b.count);
  if (buckets.length) {
    out.push(`**难度分布**：${buckets.map((b) => `${b.label} ${b.count} 个（均 ${Math.round(b.xp / b.count)} XP）`).join(' · ')}`);
    out.push('');
  }

  if (c.top.length) {
    out.push('**最值钱的几个**');
    c.top.forEach((t, i) => out.push(`${i + 1}. +${t.xp} XP ${t.title}${t.complexity ? `（难度 +${t.complexity}）` : ''}`));
    out.push('');
  }

  out.push('**每日完成**');
  out.push('');
  out.push(`| ${r.daily.map((x) => x.label).join(' | ')} |`);
  out.push(`| ${r.daily.map(() => '---').join(' | ')} |`);
  out.push(`| ${r.daily.map((x) => x.done || '·').join(' | ')} |`);
  out.push('');

  if (r.insights.length) {
    out.push('**看点**');
    r.insights.forEach((s) => out.push(`- ${s}`));
    out.push('');
  }

  out.push(`> 数据来自 dida 本地库 · 平均每任务 ${c.avgXp} XP · 平均难度 ${c.avgComplexity}`);
  return out.join('\n');
}

/* ------------------------------ 入口 ------------------------------ */

function build(state, opts = {}) {
  const now = opts.now ? new Date(opts.now) : new Date();
  const period = opts.period || 'week';
  const range = rangeOf(period, now);

  const cur = summarize(state, range.from, range.to);
  const prev = summarize(state, range.prevFrom, range.prevTo);
  const daily = dailySeries(state, range.from, range.days);
  // 对齐到同一组星期几，用来画「本周 vs 上周」双柱
  const prevDaily = dailySeries(state, range.prevFrom, range.days);

  return {
    period,
    label: range.label,
    from: range.from.getTime(),
    to: range.to.getTime(),
    fromDate: D.dayKey(range.from),
    toDate: D.dayKey(D.addDays(range.to, -1)),
    current: cur,
    previous: prev,
    delta: {
      done: pct(cur.done, prev.done),
      xp: pct(cur.xp, prev.xp),
      goldIn: pct(cur.goldIn, prev.goldIn),
      minutes: pct(cur.minutes, prev.minutes)
    },
    daily,
    prevDaily,
    compare: [
      { key: 'done', label: '完成任务', unit: '个', cur: cur.done, prev: prev.done },
      { key: 'xp', label: '获得经验', unit: 'XP', cur: cur.xp, prev: prev.xp },
      { key: 'goldIn', label: '金币收入', unit: '金', cur: cur.goldIn, prev: prev.goldIn },
      { key: 'minutes', label: '专注时长', unit: '分钟', cur: cur.minutes, prev: prev.minutes },
      { key: 'habits', label: '习惯打卡', unit: '次', cur: cur.habits, prev: prev.habits }
    ],
    insights: insights(cur, prev, daily)
  };
}

module.exports = { rangeOf, build, summarize, dailySeries, toMarkdown, SPEND_LABEL };
