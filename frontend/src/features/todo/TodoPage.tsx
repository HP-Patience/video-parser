import { useEffect, useRef, useState } from 'react';
import './todo.css';

export default function TodoPage() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/workspace/todo/entry', { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then(value => { if (!controller.signal.aborted) setUrl(value.url); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '待办清单加载失败'); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const target = url ? new URL(url).origin : '';
    if (target) frame.current?.contentWindow?.postMessage({ type: 'video-parser-theme', theme }, target);
  }, [theme, url]);
  const frameUrl = url ? `${url}${url.includes('?') ? '&' : '?'}theme=${theme}` : '';
  return <div className="todo-page">
    {!url && !error && <div className="todo-app-status" role="status">正在加载待办清单…</div>}
    {error && <div className="todo-app-status is-error" role="alert">无法加载待办清单：{error}</div>}
    {url && <iframe ref={frame} className="todo-app-frame" src={frameUrl} title="待办清单" allow="clipboard-write"
      onLoad={() => frame.current?.contentWindow?.postMessage({ type: 'video-parser-theme', theme }, new URL(url).origin)} />}
  </div>;
}
