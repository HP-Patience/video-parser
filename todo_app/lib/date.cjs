'use strict';
/** 日期工具（CommonJS 版，逻辑与 public/js/util.js 一致） */
const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];
const pad = (n) => String(n).padStart(2, '0');

function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function isSameDay(a, b) {
  if (a == null || b == null) return false;
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

function dayKey(d = new Date()) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

function weekStartDate(d = new Date(), weekStart = 1) {
  const x = startOfDay(d);
  const diff = (x.getDay() - weekStart + 7) % 7;
  return addDays(x, -diff);
}

function fmtTime(d) {
  const x = new Date(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
}

/** 滴答风格：今天 14:00 / 明天 / 周三 / 11月12日 / 2027/1/5 */
function fmtDue(due, allDay = false) {
  if (!due) return '';
  const d = new Date(due);
  const diff = daysBetween(startOfDay(), d);
  const time = allDay ? '' : ' ' + fmtTime(d);
  if (diff === 0) return allDay ? '今天' : '今天' + time;
  if (diff === 1) return allDay ? '明天' : '明天' + time;
  if (diff === 2) return allDay ? '后天' : '后天' + time;
  if (diff === -1) return allDay ? '昨天' : '昨天' + time;
  if (diff > 2 && diff < 7) return '周' + WEEK_CN[d.getDay()] + time;
  if (diff < 0 && diff > -7) return '周' + WEEK_CN[d.getDay()] + time;
  if (d.getFullYear() === new Date().getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日` + time;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` + time;
}

function fmtDateTime(ts) {
  const x = new Date(ts);
  return `${x.getFullYear()}/${pad(x.getMonth() + 1)}/${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

function fmtDate(ts) {
  const x = new Date(ts);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

module.exports = { WEEK_CN, pad, startOfDay, endOfDay, addDays, isSameDay, dayKey, weekStartDate, fmtTime, daysBetween, fmtDue, fmtDateTime, fmtDate };
