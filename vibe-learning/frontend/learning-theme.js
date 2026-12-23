import { Moon, Sun } from 'lucide';
import { createMorph } from 'morphicons/dom';

const root = document.documentElement;
const button = document.querySelector('#btn-theme');
const key = 'vl-learning-theme';
const system = matchMedia('(prefers-color-scheme: dark)');
const savedTheme = () => {
  try {
    const value = localStorage.getItem(key);
    if (value === 'light' || value === 'dark') return value;
  } catch { /* 浏览器禁用了存储 */ }
};
const systemTheme = () => system.matches ? 'dark' : 'light';
const queryTheme = () => {
  const value = new URLSearchParams(location.search).get('theme');
  return value === 'light' || value === 'dark' ? value : null;
};
// 被别的页面用 iframe 嵌进来时，主题跟着外层页面走（?theme= 与 postMessage）；单独打开时仍按自己的偏好或系统。
let embedded = queryTheme();
let preference = savedTheme();
const icon = (mode) => mode === 'dark' ? Moon : Sun;
const morph = createMorph(button.querySelector('path'), icon(embedded ?? preference ?? systemTheme()), { reducedMotion: 'user' });

function apply(mode) {
  root.dataset.theme = mode;
  button.setAttribute('aria-pressed', String(mode === 'dark'));
  morph.morphTo(icon(mode));
  document.dispatchEvent(new Event('vl-theme-change'));
}

apply(embedded ?? preference ?? systemTheme());
button.hidden = false;
button.addEventListener('click', () => {
  preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
  embedded = null;
  try { localStorage.setItem(key, preference); } catch { /* 当页仍可切换 */ }
  apply(preference);
});
system.addEventListener('change', () => { if (!embedded && !preference) apply(systemTheme()); });
window.addEventListener('storage', (event) => {
  if (event.key !== key && event.key !== null) return;
  preference = savedTheme();
  if (!embedded) apply(preference ?? systemTheme());
});
window.addEventListener('message', (event) => {
  if (event.data?.type !== 'video-parser-theme') return;
  if (event.data.theme !== 'light' && event.data.theme !== 'dark') return;
  embedded = event.data.theme;
  apply(embedded);
});
