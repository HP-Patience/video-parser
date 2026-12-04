// 快速添加的自然语言解析：时间、重复、优先级、标签、清单
import { startOfDay, addDays, weekStartDate, pad } from './util.js';
import { quadrantFor } from './quadrants.js';

const CN_NUM = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
const WEEK_MAP = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

function cn2num(s) {
  if (s == null) return NaN;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (CN_NUM[s] != null) return CN_NUM[s];
  if (/^十[一二三四五六]$/.test(s)) return 10 + CN_NUM[s[1]];
  if (/^[一二三四五六七八九]十$/.test(s)) return CN_NUM[s[0]] * 10;
  return NaN;
}

/**
 * 解析输入文本，返回结构化任务字段与去掉时间词的标题
 */
export function parseQuickAdd(raw, opts = {}) {
  let text = String(raw || '');
  const out = { title: '', dueDate: null, allDay: true, priority: 0, tags: [], repeat: null, projectName: null, hadTime: false };

  /* ------------------------------ 重复规则 ------------------------------ */
  const repeatPatterns = [
    { re: /每(?:个)?工作日/, rule: { freq: 'WEEKDAY' } },
    { re: /每(?:隔)?(?:两|2)周([一二三四五六日天])/, rule: (m) => ({ freq: 'WEEKLY', interval: 2, byDay: [WEEK_MAP[m[1]]] }) },
    { re: /每(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/, rule: (m) => ({ freq: 'WEEKLY', byDay: [WEEK_MAP[m[1]]] }) },
    { re: /每(?:隔)?([二两三四五六七八九十\d]+)天/, rule: (m) => ({ freq: 'DAILY', interval: cn2num(m[1]) || 2 }) },
    { re: /每天|每日/, rule: { freq: 'DAILY', interval: 1 } },
    { re: /每(?:个)?月([一二三四五六七八九十\d]+)[日号]?/, rule: { freq: 'MONTHLY', interval: 1 } },
    { re: /每月/, rule: { freq: 'MONTHLY', interval: 1 } },
    { re: /每年/, rule: { freq: 'YEARLY', interval: 1 } },
    { re: /每(?:个)?(?:周|星期)/, rule: { freq: 'WEEKLY', interval: 1 } }
  ];
  for (const p of repeatPatterns) {
    const m = text.match(p.re);
    if (m) {
      out.repeat = typeof p.rule === 'function' ? p.rule(m) : Object.assign({}, p.rule);
      text = text.replace(p.re, ' ');
      break;
    }
  }

  /* -------------------------------- 标签 -------------------------------- */
  text = text.replace(/#([^\s#]{1,20})/g, (_, g) => {
    out.tags.push(g);
    return ' ';
  });

  /* ------------------------------- 优先级 ------------------------------ */
  const prioMap = [
    { re: /!(?:高|1|紧急)|！(?:高|1|紧急)|!!!/, v: 3 },
    { re: /!(?:中|2)|！(?:中|2)|!!/, v: 2 },
    { re: /!(?:低|3)|！(?:低|3)|(?<![!！])!(?![!！])/, v: 1 }
  ];
  for (const p of prioMap) {
    if (p.re.test(text)) {
      out.priority = p.v;
      text = text.replace(p.re, ' ');
      break;
    }
  }

  /* -------------------------------- 清单 -------------------------------- */
  text = text.replace(/@([^\s@]{1,20})/g, (_, g) => {
    out.projectName = g;
    return ' ';
  });

  /* ------------------------------ 日期与时间 ---------------------------- */
  const now = new Date();
  let date = null; // 日期部分
  let hour = null;
  let minute = 0;

  // 明确日期：2026-11-12 / 2026/11/12
  let m = text.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})[日号]?/);
  if (m) {
    date = new Date(+m[1], +m[2] - 1, +m[3]);
    text = text.replace(m[0], ' ');
  }
  // 11月12日 / 11-12 / 11/12
  if (!date) {
    m = text.match(/(\d{1,2})[月/-](\d{1,2})[日号]?/);
    if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) {
      date = new Date(now.getFullYear(), +m[1] - 1, +m[2]);
      text = text.replace(m[0], ' ');
    }
  }
  // 12日 / 12号
  if (!date) {
    m = text.match(/(\d{1,2})[日号]/);
    if (m && +m[1] >= 1 && +m[1] <= 31) {
      date = new Date(now.getFullYear(), now.getMonth(), +m[1]);
      if (date < startOfDay(now)) date.setMonth(date.getMonth() + 1);
      text = text.replace(m[0], ' ');
    }
  }
  // 今天 / 明天 / 后天 / 昨天
  if (!date) {
    const rel = [
      [/大后天/, 3],
      [/后天/, 2],
      [/明天|明日|明早|明晚/, 1],
      [/今天|今日|今晚|今早/, 0],
      [/昨天|昨日/, -1]
    ];
    for (const [re, delta] of rel) {
      if (re.test(text)) {
        date = addDays(startOfDay(now), delta);
        text = text.replace(re, ' ');
        break;
      }
    }
  }
  // 周几 / 下周几 / 本周几
  if (!date) {
    m = text.match(/(下下|下|本|这)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/);
    if (m) {
      const target = WEEK_MAP[m[2]];
      const ws = weekStartDate(now, 1);
      let base;
      if (m[1] === '下') base = addDays(ws, 7);
      else if (m[1] === '下下') base = addDays(ws, 14);
      else if (m[1] === '本' || m[1] === '这') base = ws;
      else {
        // 光写“周三”，取最近的一个
        const diff = (target - now.getDay() + 7) % 7;
        base = addDays(startOfDay(now), diff === 0 ? 0 : diff);
      }
      if (m[1] === '下' || m[1] === '下下' || m[1] === '本' || m[1] === '这') {
        date = addDays(base, (target - 1 + 7) % 7);
      } else {
        date = base;
      }
      text = text.replace(m[0], ' ');
    }
  }

  // 时间：15:30 / 下午3点 / 晚上8点半 / 9点
  m = text.match(/(\d{1,2})[:：](\d{2})/);
  if (m) {
    hour = +m[1];
    minute = +m[2];
    text = text.replace(m[0], ' ');
  }
  if (hour == null) {
    m = text.match(/(上午|早上|早晨|中午|下午|傍晚|晚上|夜里)?\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[点时](\s*(半|一刻|\d{1,2}分?))?/);
    if (m) {
      let h = cn2num(m[2]);
      if (!isNaN(h)) {
        const ap = m[1] || '';
        if (/下午|傍晚|晚上|夜里/.test(ap) && h < 12) h += 12;
        if (/中午/.test(ap) && h < 11) h += 12;
        if (/上午|早上|早晨/.test(ap) && h === 12) h = 0;
        // 没有明确上下午且小时小于 8，按当天已过则顺延理解（保持简单：不加 12）
        hour = h;
        const tail = (m[3] || '').trim();
        if (tail === '半') minute = 30;
        else if (tail === '一刻') minute = 15;
        else if (/^\d+/.test(tail)) minute = parseInt(tail, 10);
        text = text.replace(m[0], ' ');
      }
    }
  }
  // 时段词（无具体时刻）
  if (hour == null) {
    if (/明早|早上|早晨|上午/.test(text)) {
      hour = 9;
      text = text.replace(/明早|早上|早晨|上午/, ' ');
    } else if (/中午/.test(text)) {
      hour = 12;
      text = text.replace(/中午/, ' ');
    } else if (/下午/.test(text)) {
      hour = 14;
      text = text.replace(/下午/, ' ');
    } else if (/晚上|今晚|傍晚/.test(text)) {
      hour = 20;
      text = text.replace(/晚上|今晚|傍晚/, ' ');
    }
  }

  if (date || hour != null) {
    const base = date ? new Date(date) : new Date(now);
    if (!date && hour != null && hour < now.getHours()) {
      // 未写日期且时刻已过 → 视为明天
      base.setDate(base.getDate() + 1);
    }
    if (hour != null) {
      base.setHours(hour, minute, 0, 0);
      out.allDay = false;
      out.hadTime = true;
    } else {
      base.setHours(0, 0, 0, 0);
      out.allDay = true;
    }
    out.dueDate = base.getTime();
  }

  out.title = text.replace(/\s{2,}/g, ' ').trim();
  if (!out.title && raw) out.title = String(raw).trim();
  return out;
}

/** 输入过程中的提示：显示会被识别成什么 */
export function describeParse(p) {
  const bits = [];
  if (p.repeat) bits.push({ text: repeatShort(p.repeat), cls: '' });
  if (p.dueDate) {
    const d = new Date(p.dueDate);
    const isToday = startOfDay(d).getTime() === startOfDay().getTime();
    const label = isToday ? '今天' : `${d.getMonth() + 1}/${d.getDate()}`;
    bits.push({ text: p.allDay ? label : `${label} ${pad(d.getHours())}:${pad(d.getMinutes())}`, cls: '' });
  }
  if (p.priority) bits.push({ text: quadrantFor(p.priority).shortTitle, cls: 'p' + p.priority });
  if (p.tags.length) bits.push({ text: p.tags.map((t) => '#' + t).join(' '), cls: '' });
  if (p.projectName) bits.push({ text: '@' + p.projectName, cls: '' });
  return bits;
}

function repeatShort(rule) {
  if (!rule) return '';
  if (rule.freq === 'DAILY') return '每天';
  if (rule.freq === 'WEEKDAY') return '工作日';
  if (rule.freq === 'WEEKLY') return '每' + (rule.interval === 2 ? '两' : '') + '周' + ((rule.byDay || []).map((d) => '日一二三四五六'[d]).join('') || '');
  if (rule.freq === 'MONTHLY') return '每月';
  if (rule.freq === 'YEARLY') return '每年';
  return '重复';
}
