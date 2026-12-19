import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { Media, VideoProjectSummary } from '../lib/api';
import { videoDisplayTitle } from '../lib/projectTitles';
import { phases } from '../lib/jobs';
import type { TaskInfo } from '../lib/jobs';
import Icon from './Icon';
import ProgressBar from './ProgressBar';
import ProgressiveImage from './ProgressiveImage';
import VideoControls from './VideoControls';

const KEY_OWNERS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="separator"], [role="listbox"], dialog, [role="dialog"], [popover]';

type Props = {
  learning: boolean;
  switching?: VideoProjectSummary;
  projectId?: string; title?: string; coverURL?: string | null; media: Media | null; onlineURL?: string | null;
  videoRef: RefObject<HTMLVideoElement | null>; coverError: boolean;
  onCoverError: () => void; onVideoError: () => void;
  /** Return true when the play request was handled by resume logic. */
  onPlay?: () => boolean;
  preparing: boolean; failed: boolean; message: string; task?: TaskInfo;
  cancelDisabled: boolean; retryDisabled: boolean; onCancel: () => void; onRetry: () => void;
};
export default function MediaStage({ learning, switching, projectId, title, coverURL, media, onlineURL, videoRef, coverError, onCoverError,
  onVideoError, onPlay, preparing, failed, message, task, cancelDisabled, retryDisabled, onCancel, onRetry }: Props) {
  const state = media ? 'player' : preparing ? 'progress' : failed ? 'failure' : onlineURL ? 'online' : 'cover';
  const cancelled = task?.state === 'cancelled';
  useEffect(() => {
    if (!media || switching) return;
    // A mouse click leaves focus on the subtitle or tab. Tab navigation still owns its keys.
    let clicked: Element | null = null;
    function pointer(event: PointerEvent) {
      clicked = event.target instanceof Element ? event.target.closest('button, a, summary') : null;
    }
    function playbackKey(event: KeyboardEvent) {
      if (event.key === 'Tab') clicked = null;
      const space = event.key === ' ' || event.code === 'Space';
      if (!space && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
      const video = videoRef.current;
      const target = event.target;
      if (!video || !(target instanceof Element) || target.closest(KEY_OWNERS) || video.closest('[inert]')) return;
      const control = target.closest('button, a, summary, [role="slider"]');
      if (control && control !== clicked) return;
      if (!learning && !space && target !== video) return;
      const box = video.getBoundingClientRect();
      if (!box.height || (!learning && (box.bottom < 0 || box.top > window.innerHeight))) return;
      event.preventDefault();
      if (target.closest('[role="tab"]')) event.stopPropagation();
      if (!space) {
        video.currentTime = Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration : Infinity, video.currentTime + (event.key === 'ArrowRight' ? 5 : -5)));
        return;
      }
      if (event.repeat) return;
      if (video.paused || video.ended) void video.play().catch(() => undefined);
      else video.pause();
    }
    if (learning) window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('keydown', playbackKey, learning);
    return () => {
      window.removeEventListener('pointerdown', pointer, true);
      window.removeEventListener('keydown', playbackKey, learning);
    };
  }, [videoRef, media, learning, switching]);
  return <div className={`media-stage unified-media-stage${failed && !media ? ' media-stage-failure' : ''}`} id="video-stage" data-state={state}>
    {media ? <video ref={videoRef} key={`${projectId}:${media.preview_url}`} playsInline preload="metadata" tabIndex={0} onClick={event => {
      const video = event.currentTarget;
      video.focus({ preventScroll: true });
      if (video.paused) {
        if (!onPlay?.()) void video.play().catch(() => undefined);
      } else video.pause();
    }}
      poster={coverError ? undefined : coverURL || undefined} src={media.preview_url} onError={onVideoError} aria-label="视频播放器" />
      : preparing || failed ? <div className="empty-stage download-stage"><div className="download-preview-feedback">
        <div className="download-preview-heading"><Icon name={preparing ? 'loader-circle' : cancelled ? 'x' : 'circle-play'} className={preparing ? 'spinner' : ''} />
          <span>{preparing ? '视频下载与归档' : cancelled ? '下载已取消' : task?.state === 'interrupted' ? '下载已中断' : '下载或归档未完成'}</span></div>
        {preparing && <p className="media-phase">{task?.state === 'cancelling' ? '正在取消' : phases[task?.phase || 'starting'] || '处理中'}</p>}
        <p className="download-preview-message" role={failed ? 'alert' : 'status'} aria-live="polite" aria-atomic="true">{message}</p>
        {preparing && task?.phase === 'downloading' && task.progress && <ProgressBar progress={task.progress} />}
        <div className="media-feedback-actions">{preparing ? <button type="button" disabled={cancelDisabled} onClick={onCancel}>
          {task?.state === 'cancelling' ? '正在取消…' : '取消下载'}</button> : <button type="button" className="primary" disabled={retryDisabled} onClick={onRetry}>重新下载并归档</button>}</div>
      </div></div> : onlineURL ? <iframe key={onlineURL} className="online-player" src={onlineURL}
        title="在线播放器" allow="encrypted-media; fullscreen; picture-in-picture" allowFullScreen
        sandbox="allow-scripts allow-same-origin allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />
      : coverURL && !coverError ? <ProgressiveImage src={coverURL} alt={`${title || '视频'}的封面`} decoding="async" onError={onCoverError} />
      : <div className="empty-stage"><Icon name="image" className="empty-glyph" /><p>{projectId ? '暂无可用封面，选择画质即可下载归档' : '解析链接后在这里查看视频封面'}</p></div>}
      {media && <VideoControls videoRef={videoRef} projectId={projectId} resource={media.resource} mediaKey={`${projectId}:${media.preview_url}`} />}
      {switching && <div className="media-switching" key={switching.id} role="status">
        {switching.cover_url && <img src={switching.cover_url} alt="" fetchPriority="high" onError={event => { event.currentTarget.hidden = true; }} />}
        <span><Icon name="loader-circle" className="spinner" /><span translate="no">{videoDisplayTitle(switching)}</span></span>
      </div>}
  </div>;
}
