import { useEffect, useRef, useState } from 'react';
import './vibe-learning.css';

const ENTRY = '/api/workspace/vibe-learning/entry';

export default function VibeLearningPage() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const [initialTheme] = useState(theme);
  useEffect(() => {
    const controller = new AbortController();
    fetch(ENTRY, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const value: { url?: unknown; detail?: unknown } = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof value.detail === 'string' && value.detail ? value.detail : 'Vibe Learning 加载失败');
        if (typeof value.url !== 'string' || !value.url) throw new Error('Vibe Learning 加载失败');
        return value.url;
      })
      .then(value => { if (!controller.signal.aborted) setUrl(value); })
      .catch(reason => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Vibe Learning 加载失败');
      });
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
  // 只在第一次加载时带主题参数；切换主题靠 postMessage，免得 iframe 刷新丢掉正在写的内容。
  const frameUrl = url ? `${url}${url.includes('?') ? '&' : '?'}theme=${initialTheme}` : '';
  return <div className="vibe-learning-page">
    {!url && !error && <div className="vibe-learning-status" role="status">正在连接 Vibe Learning…</div>}
    {error && <div className="vibe-learning-status is-error" role="alert">无法加载 Vibe Learning：{error}</div>}
    {url && <iframe ref={frame} className="vibe-learning-frame" src={frameUrl} title="Vibe Learning" allow="clipboard-write"
      onLoad={() => frame.current?.contentWindow?.postMessage({ type: 'video-parser-theme', theme }, new URL(url).origin)} />}
  </div>;
}
