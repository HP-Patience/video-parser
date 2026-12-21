import { useEffect, useRef, useState } from 'react';
import type { VideoProject, VideoProjectSummary } from '../../lib/api';
import { cachedProjects, loadProjects } from '../../lib/projectCatalog';
import './learning-project-picker.css';
import ProjectPickerMenu, { projectSearch } from './ProjectPickerMenu';

type Props = { context?: 'learning' | 'workspace' | 'notes'; current: VideoProject | null; version?: number; compact?: boolean; disabled: boolean; loadingId: string | null; onSelect: (id: string) => void };
type LearningOption = VideoProject | VideoProjectSummary;


export default function LearningProjectPicker({ context = 'learning', current, version = 0, compact = false, disabled, loadingId, onSelect }: Props) {
  const loading = !!loadingId;
  const workspace = context !== 'learning';
  const selectLabel = workspace ? '已归档视频' : '学习项目';
  const [projects, setProjects] = useState<VideoProjectSummary[]>(() => cachedProjects(version) || []);
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);
  const [reading, setReading] = useState(() => !cachedProjects(version));
  const [error, setError] = useState('');
  const consumed = useRef(0);
  useEffect(() => {
    const refresh = reload !== consumed.current;
    if (refresh) consumed.current = reload;
    const ready = cachedProjects(version);
    if (ready && !refresh) { setProjects(ready); setReading(false); setError(''); return; }
    let active = true;
    setReading(true); setError('');
    loadProjects(version, refresh).then(result => { if (active) setProjects(result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '无法读取项目列表。'); })
      .finally(() => { if (active) setReading(false); });
    return () => { active = false; };
  }, [version, reload]);
  const available: LearningOption[] = projects.map(item => current && item.id === current.id ? current : item);
  if (current && !available.some(item => item.id === current.id)) available.unshift(current);
  const matching = available.filter(item => projectSearch(item).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const options = current && !matching.some(item => item.id === current.id) ? [current, ...matching] : matching;
  return <div className={'learning-project-picker' + (compact ? ' is-compact' : '')} role="group" aria-label={workspace ? '已归档视频' : '学习项目切换'} aria-busy={reading || loading}>
    <div className="learning-project-select"><span className={compact ? 'sr-only' : undefined}>{selectLabel}</span>
      <ProjectPickerMenu label={selectLabel} current={current} pending={projects.find(item => item.id === loadingId)} items={options} query={query} setQuery={setQuery}
        alignStart={context === 'notes'} disabled={disabled || reading || available.length === 0} onSelect={onSelect} />
    </div>
    {/* Stays outside the popup: an empty or failed list disables the picker, and refresh must still be reachable. */}
    <button type="button" className="learning-project-refresh" disabled={reading || loading} onClick={() => setReload(value => value + 1)}>刷新</button>
    {/* The list read is announced for assistive tech only: a transient visible line here moved the toolbar and learning header. */}
    {reading ? <p role="status" className="sr-only">正在读取项目列表…</p>
      : loading ? <p role="status" className="sr-only">正在从本地归档切换视频…</p>
      : error ? <p className="error-text" role="alert">{error}</p>
      : projects.length === 0 ? !workspace && <p>暂无已归档项目。先在视频工作台准备视频，再来这里学习。</p>
      : query && matching.length === 0 ? <p>没有匹配的已归档项目；当前视频保持不变。</p> : null}
  </div>;
}
