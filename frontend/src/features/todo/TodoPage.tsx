import { useEffect, useState } from 'react';
import './todo.css';

export default function TodoPage() {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/workspace/todo/entry', { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then(value => { if (!controller.signal.aborted) setUrl(value.url); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '待办清单加载失败'); });
    return () => controller.abort();
  }, []);
  return <div className="todo-page">
    {!url && !error && <div className="todo-app-status" role="status">正在加载待办清单…</div>}
    {error && <div className="todo-app-status is-error" role="alert">无法加载待办清单：{error}</div>}
    {url && <iframe className="todo-app-frame" src={url} title="待办清单" allow="clipboard-write" />}
  </div>;
}
