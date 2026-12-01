// 通用工具：日期、格式化、DOM、Markdown

export const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];
export const MONTH_CN = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

export const uid = (prefix = '') =>
  prefix + Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 7);

export const pad = (n) => String(n).padStart(2, '0');

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function endOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function addMonths(d, n) {
  const x = new Date(d);
  const day = x.getDate();
  x.setDate(1);
  x.setMonth(x.getMonth() + n);
  const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  x.setDate(Math.min(day, last));
  return x;
}

export function isSameDay(a, b) {
  if (!a || !b) return false;
  const x = new Date(a), y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

export function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
}

export function weekStartDate(d = new Date(), weekStart = 1) {
  const x = startOfDay(d);
  const diff = (x.getDay() - weekStart + 7) % 7;
  return addDays(x, -diff);
}

export function fmtTime(d) {
  const x = new Date(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

/** 滴答风格的日期显示：今天 14:00 / 明天 / 周三 / 11月12日 / 2027/1/5 */
export function fmtDue(due, allDay = false, opts = {}) {
  if (!due) return '';
  const d = new Date(due);
  const today = startOfDay();
  const diff = daysBetween(today, d);
  const time = allDay ? '' : ' ' + fmtTime(d);
  const withTime = !allDay;
  if (diff === 0) return (withTime ? '今天' + time : '今天');
  if (diff === 1) return withTime ? '明天' + time : '明天';
  if (diff === 2) return withTime ? '后天' + time : '后天';
  if (diff === -1) return withTime ? '昨天' + time : '昨天';
  if (diff > 2 && diff < 7) return '周' + WEEK_CN[d.getDay()] + time;
  if (diff < 0 && diff > -7) return '周' + WEEK_CN[d.getDay()] + time;
  if (d.getFullYear() === new Date().getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日` + (withTime ? time : '');
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` + (withTime ? time : '');
}

export function dueClass(due, allDay) {
  if (!due) return '';
  const d = new Date(due);
  const diff = daysBetween(startOfDay(), d);
  if (diff < 0) return 'overdue';
  if (diff === 0) return allDay ? 'today' : 'today';
  if (diff === 1) return 'tomorrow';
  return '';
}

export function fmtFullDate(d) {
  const x = new Date(d);
  return `${x.getFullYear()}年${x.getMonth() + 1}月${x.getDate()}日 周${WEEK_CN[x.getDay()]}`;
}

export function fmtDateTime(d) {
  const x = new Date(d);
  return `${x.getFullYear()}/${pad(x.getMonth() + 1)}/${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

export function relTime(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return min + ' 分钟前';
  const h = Math.floor(min / 60);
  if (h < 24) return h + ' 小时前';
  const d = Math.floor(h / 24);
  if (d < 30) return d + ' 天前';
  return fmtDateTime(ts).slice(0, 10);
}

export const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function debounce(fn, ms = 200) {
  let t;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.flush = (...args) => {
    clearTimeout(t);
    fn(...args);
  };
  return wrapped;
}

export function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/* ------------------------------ 极简 Markdown ------------------------------ */
export function renderMarkdown(src) {
  if (!src) return '';
  const blocks = String(src).replace(/\r\n/g, '\n').split(/\n{2,}/);
  const inline = (s) => {
    let out = esc(s);
    out = out.replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '<img src="$2" alt="$1">');
    out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    out = out.replace(/\n/g, '<br>');
    return out;
  };
  return blocks
    .map((b) => {
      const t = b.trim();
      if (!t) return '';
      if (/^```/.test(t)) {
        const body = t.replace(/^```[a-z]*\n?/, '').replace(/```$/, '');
        return `<pre><code>${esc(body)}</code></pre>`;
      }
      if (/^#{1,6}\s/.test(t)) {
        const level = Math.min(3, (t.match(/^#+/) || ['#'])[0].length);
        return `<h${level}>${inline(t.replace(/^#+\s*/, ''))}</h${level}>`;
      }
      if (/^>\s?/.test(t)) return `<blockquote>${inline(t.replace(/^>\s?/gm, ''))}</blockquote>`;
      if (/^[-*+]\s/.test(t)) {
        const items = t.split('\n').map((l) => `<li>${inline(l.replace(/^[-*+]\s+/, ''))}</li>`).join('');
        return `<ul>${items}</ul>`;
      }
      if (/^\d+[.)]\s/.test(t)) {
        const items = t.split('\n').map((l) => `<li>${inline(l.replace(/^\d+[.)]\s+/, ''))}</li>`).join('');
        return `<ol>${items}</ol>`;
      }
      if (/^(-{3,}|\*{3,})$/.test(t)) return '<hr>';
      return `<p>${inline(t)}</p>`;
    })
    .join('');
}

/* -------------------------------- 颜色工具 -------------------------------- */
export const PROJECT_COLORS = [
  '#4772FA', '#2FBF71', '#FF8A3D', '#D93939', '#9B6BF2',
  '#00B8D9', '#F5A623', '#E5679B', '#5B6B7B', '#8BC34A'
];

export function hexToRgba(hex, alpha) {
  const h = String(hex || '#4772FA').replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/* -------------------------------- 音频提示 -------------------------------- */
let audioCtx = null;
export function beep(kind = 'done') {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    const notes = kind === 'done' ? [660, 880] : [520, 780, 1040];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.18, now + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.22);
      o.connect(g).connect(audioCtx.destination);
      o.start(now + i * 0.12);
      o.stop(now + i * 0.12 + 0.25);
    });
  } catch (_) {}
}
