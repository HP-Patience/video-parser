import { useEffect, useRef, useState } from 'react';
import Icon from '../../components/Icon';
import { request } from '../../lib/api';
import type { ParsedVideo, VideoProject } from '../../lib/api';
import './project-panel.css';

type Props = { project: VideoProject };

export function VideoDetails({ video }: { video: ParsedVideo }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const published = video.published_at;
  const date = published && !Number.isNaN(Date.parse(published)) ? new Date(published) : null;
  return <>
    <button type="button" className="video-details-more" aria-haspopup="dialog" aria-label="视频详情" title="视频详情"
      onClick={() => dialog.current?.showModal()}><Icon name="ellipsis" /></button>
    <dialog ref={dialog} className="settings-dialog video-details" aria-labelledby="video-details-title">
      <div className="settings-heading">
        <h2 id="video-details-title">视频详情</h2>
        <button type="button" className="settings-close" aria-label="关闭" title="关闭" onClick={() => dialog.current?.close()}><Icon name="x" /></button>
      </div>
      <div className="video-details-date">发布时间
        {date && published ? <time dateTime={published}>{published.length === 10 ? published : date.toLocaleString('sv-SE')}</time> : <span>未记录</span>}
      </div>
      <h3>视频简介</h3>
      {video.description ? <p translate="no" tabIndex={0}>{video.description}</p> : <span className="muted">暂无简介</span>}
    </dialog>
  </>;
}

/* Titles are renamed by double-clicking them in place (components/ProjectTitle), so this
   panel only owns the archive path and the "open folder" action. */
export default function ProjectPanel({ project }: Props) {
  const [message, setMessage] = useState('');
  const [opening, setOpening] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); }, []);
  async function open() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setOpening(true);
    try {
      const result = await request<{ message: string }>(`/projects/${project.id}/open`, controller.signal, {});
      if (!controller.signal.aborted) setMessage(result.message);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '无法打开项目目录。');
    } finally {
      if (!controller.signal.aborted) { active.current = null; setOpening(false); }
    }
  }
  return <div className="project-panel">
    <div className="project-actions">
      <code className="project-path" title={`outputs/${project.location}`}>outputs/{project.location}</code>
      <button type="button" aria-label="打开项目文件夹" title="打开项目文件夹" disabled={opening} aria-busy={opening} onClick={() => { void open(); }}><Icon name="external-link" />打开</button>
    </div>
    {message && <p className="project-message" aria-live="polite">{message}</p>}
  </div>;
}
