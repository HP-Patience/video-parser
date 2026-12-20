import Icon from '../../components/Icon';
import ProjectTitle from '../../components/ProjectTitle';
import Panel from '../../components/Panel';
import ProgressBar from '../../components/ProgressBar';
import Select from '../../components/Select';
import useTaskCenter from './useTaskCenter';
import { formatMegabytes as bytes } from '../../lib/format';
import { useEffect, useRef, useState } from 'react';
import { isActive, phases, type TaskInfo } from '../../lib/jobs';
import './tasks.css';
import { templates, sources, engines, taskDescription } from './taskDetails';
import { taskCenterGroup, taskCenterGroupLabels, type TaskCenterGroup } from './taskCenterModel';

const names: Record<string,string> = { video:'视频', subtitles:'平台字幕', transcriptions:'本地转写', analysis:'AI 分析', naming:'文件重命名' };
const fileRoles: Record<string, string> = { video: '源视频', audio: '源音频', source_subtitle: '原字幕', subtitle: '平台字幕', transcription: '转写字幕', translation: '译文', file: '文件' };
const withResult = ['subtitles','transcriptions','video','analysis'];
const retryable = ['failed','cancelled','interrupted'];
const duration = (seconds: number) => seconds < 60 ? `${Math.max(1, Math.round(seconds))} 秒` : `${Math.floor(seconds / 60)} 分 ${Math.round(seconds % 60)} 秒`;
const progressText = (job: TaskInfo) => {
  const { done = 0, total = 0 } = job.progress || {};
  if (!total) return '';
  if (job.operation === 'translation') return ` · ${done}/${total} 批`;
  if (job.kind === 'transcriptions') {
    const clock = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
    return ` · ${clock(done)} / ${clock(total)}`;
  }
  if (job.kind === 'naming' && job.phase === 'validating') return ` · ${done}/${total} 个文件`;
  if (job.kind === 'subtitles' || job.kind === 'naming') return ` · ${done}/${total} 集`;
  return ` · ${done}/${total}`;
};
const restore = (detail: { kind?: string; id?: string; projectId?: string }) => window.dispatchEvent(new CustomEvent('video-parser:restore-task',{detail}));
export default function TaskCenter({ onActivityChange, onOpenWorkspace }: {
  onActivityChange?: (count: number | null) => void; onOpenWorkspace?: () => void;
}) {
  const { jobs, error, loaded, reload, notice, facets, setFacets, resetFilters, filter, setFilter, kind, setKind, query, setQuery, statusCounts, kindCount, retrying,
    pendingCancels, visible, cancel, retry, deadCount, clearing, clearDead } = useTaskCenter(onActivityChange);
  const [confirmClear, setConfirmClear] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const filterKey = JSON.stringify([query, filter, kind, facets]);
  const [pagination, setPagination] = useState({ key: filterKey, page: 1 });
  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const page = Math.min(pagination.key === filterKey ? pagination.page : 1, pages);
  useEffect(() => { setPagination(current => current.key === filterKey && current.page === page ? current : { key: filterKey, page }); }, [filterKey, page]);
  const paged = visible.slice((page - 1) * pageSize, page * pageSize);
  const groupOrder: TaskCenterGroup[] = ['attention', 'running', 'history'];
  const grouped = groupOrder.reduce<Record<TaskCenterGroup, TaskInfo[]>>((result, group) => {
    result[group] = paged.filter(job => taskCenterGroup(job) === group);
    return result;
  }, { attention: [], running: [], history: [] });
  const goToPage = (next: number) => {
    setPagination({ key: filterKey, page: Math.max(1, Math.min(pages, next)) });
    list.current?.focus({ preventScroll: true });
    list.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  };

  // Keep an emptied selected type visible so clearing records cannot strand the filter.
  const kinds = Object.keys(names).filter(key => key === kind || jobs.some(job => job.kind === key));
  const narrowed = !!query.trim() || filter !== 'all' || kind !== 'all' || Object.values(facets).some(Boolean);
  const renderTask = (job: TaskInfo) => {
      const active = isActive(job.state);
      const showBar = job.kind === 'video' && active && job.phase === 'downloading' && !!job.progress;
      // One navigation action per row: results when they exist, retry when the project can rerun, otherwise the project.
      const viewResult = job.kind === 'naming' || !active && withResult.includes(job.kind || '') && ['completed','empty','partial'].includes(job.state);
      const projectRetry = !active && ['video','analysis'].includes(job.kind || '') && !!job.project_id && retryable.includes(job.state);
      const openProject = !active && !!job.project_id && !viewResult && !projectRetry;
      const subjects = job.subjects;
      const batch = (subjects?.length || 0) > 1;
      const headlineFiles = job.video_names?.length ? job.video_names : job.file_names || [];
      const allFiles = [...(job.video_names || [])];
      const overlaps = [...allFiles];
      for (const name of job.file_names || []) { const index = overlaps.indexOf(name); if (index >= 0) overlaps.splice(index, 1); else allFiles.push(name); }
      const files = job.file_details ?? allFiles.map(name => ({ name, role: 'file', part: job.part || null, project_id: job.project_id || null }));
      const parts = subjects?.filter(item => item.part).map(item => 'P' + item.part) || [];
      return <li key={job.id} title={`任务 ID：${job.id}${job.error_code ? `\n错误码：${job.error_code}` : ''}`}>
        <div className="task-description"><strong>{job.operation?.startsWith('folder_') ? '项目文件夹重命名' : job.operation === 'translation' ? 'AI 翻译' : names[job.kind || ''] || '任务'} · {subjects !== undefined ? batch ? <>{parts.length ? <span translate="no" title={parts.join('、')}>{parts.slice(0, 6).join('、')}{parts.length > 6 ? '…' : ''}</span> : <span>分集名称暂不可用</span>}<span>{` · 共 ${subjects.length} 集`}</span></> : <>{subjects[0]?.part ? <span translate="no">P{subjects[0].part} · </span> : null}{subjects[0]?.title ? <ProjectTitle text={subjects[0].title} projectId={subjects[0].project_id || undefined}
                    onRenamed={() => { void reload(); }} /> : <span>分集名称暂不可用</span>}</> : <>{headlineFiles.length ? <span translate="no">{headlineFiles[0]}{headlineFiles.length > 1 && <span className="task-file-count"> +{headlineFiles.length - 1}</span>}</span> : <span>文件名暂不可用 · <span translate="no">{job.id.slice(0,8)}</span></span>}{job.part ? <span className="task-part">P{job.part}</span> : null}</>}</strong><p>{phases[job.phase || job.state] || job.state}{job.queue_position ? ` · 队列第 ${job.queue_position} 项` : ''}{progressText(job)}{active && !showBar && job.progress?.bytes ? ` · ${bytes(job.progress.bytes)}${job.progress.total_bytes ? ' / ' + bytes(job.progress.total_bytes) : ''}` : ''}{!active && job.elapsed_seconds ? ` · ${duration(job.elapsed_seconds)}` : ''}</p>
          {(files.length > 0 && (subjects !== undefined || files.length > 1) || batch) && <details className="task-files"><summary>{files.length ? <>全部文件（{files.length}）</> : '分集明细'}</summary>
            {batch && <ul className="task-subjects">{subjects!.map((item, index) => <li key={item.project_id || index}>{item.part ? <span translate="no">P{item.part} · </span> : null}{item.title ? <ProjectTitle text={item.title} compact /> : <span>分集名称暂不可用</span>}</li>)}</ul>}
            <ul>{files.map((item, index) => <li key={index}><span className="task-file-role">{batch && item.part ? <span translate="no">P{item.part} · </span> : null}{fileRoles[item.role] || fileRoles.file}：</span><span translate="no">{item.name}</span></li>)}</ul>
          </details>}
          {taskDescription(job) && <p className="task-detail" translate="no">{taskDescription(job)}</p>}
          {job.created && <small>创建于 {new Date(job.created * 1000).toLocaleString()}</small>}
          {job.state !== 'completed' && job.message && job.message !== (phases[job.phase || job.state] || job.state) && <small>{job.message}</small>}
          {showBar && <ProgressBar progress={job.progress!} />}
          {job.kind === 'transcriptions' && !job.project_id && ['failed','cancelled','interrupted'].includes(job.state) && <p className="task-file-retry-note">本地文件请回到“字幕与转写”重新选择后提交。</p>}</div>
        <div className="task-actions">{active && <button type="button" disabled={pendingCancels.includes(job.id) || job.state === 'cancelling' || (job.kind === 'naming' && job.phase === 'archiving')} aria-busy={pendingCancels.includes(job.id)} onClick={() => { void cancel(job); }}>取消任务</button>}
          {viewResult && <button type="button" className="task-primary-action" onClick={() => restore({ kind: job.kind, id: job.id })}>{job.kind === 'naming' ? active ? '查看命名进度' : '查看命名记录' : '查看结果'}</button>}
          {projectRetry && <button type="button" className="task-primary-action" onClick={() => restore({ projectId: job.project_id })}>返回项目重试</button>}
          {openProject && <button type="button" className="task-primary-action" onClick={() => restore({ projectId: job.project_id })}>打开项目</button>}
          {job.kind === 'subtitles' && ['partial', ...retryable].includes(job.state) && <button type="button" disabled={retrying.includes(job.id)} onClick={() => { void retry(job); }}>重试未完成分集</button>}
        </div>
      </li>;
  };
  return <Panel className="task-center" aria-labelledby="page-title-tasks">
    {error && <div className="task-error" role="alert"><p>{error}</p><button type="button" onClick={reload}>重新读取</button></div>}
    {jobs.length > 0 && <div className="task-search"><input type="search" aria-label="搜索任务" placeholder="搜索文件名、分集（如 P3）或任务 ID" maxLength={100}
      value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); } }} />
      {narrowed && <span className="task-result-count" role="status" aria-live="polite">{`显示 ${visible.length} / ${jobs.length} 项`}</span>}</div>}
    <div className="task-filter-tool">
      <div className="task-filters" role="group" aria-label="任务筛选">{([['all','概览'],['running','运行中'],['attention','需要处理'],['history','历史记录']] as const).map(([key,label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}<span className="chip-count">{key === 'all' ? statusCounts.all : statusCounts[key]}</span></button>)}</div>
      <details className="task-filter-menu">
        <summary>更多筛选{(kind !== 'all' || Object.values(facets).some(Boolean)) && <span className="chip-count">已应用</span>}</summary>
        <div className="task-filter-menu-body">
          <div className="task-kinds" role="group" aria-label="按类型筛选">
            {[['all', '全部类型'] as const, ...kinds.map(key => [key, names[key]] as const)].map(([key, label]) => [key, label, kindCount(key)] as const).map(([key, label, count]) =>
              <button key={key} type="button" className="chip" aria-pressed={kind === key} onClick={() => setKind(key)}>{label}<span className="chip-count">{count}</span></button>)}
          </div>
          <div className="task-advanced-filters">
            {([['template', '分析类型', templates], ['engine', '执行工具', engines], ['source', '分析依据', sources], ['model', '模型', {}]] as const).map(([key, label, labels]) =>
              <label key={key}>{label}<Select ariaLabel={label} value={facets[key]}
                onChange={value => setFacets(old => ({ ...old, [key]: value }))} options={[
                  { value: '', label: '全部' },
                  ...Array.from(new Set(jobs.map(job => job.details?.[key]).filter((v): v is string => !!v))).sort().map(value => ({
                    value, label: (labels as Record<string, string>)[value] || value,
                  })),
                ]} /></label>)}
            <label>开始日期<input type="date" aria-label="开始日期" value={facets.after} onChange={e => setFacets(old => ({ ...old, after: e.target.value }))} /></label>
            <label>结束日期<input type="date" aria-label="结束日期" value={facets.before} onChange={e => setFacets(old => ({ ...old, before: e.target.value }))} /></label>
          </div>
          <div className="task-filter-menu-actions">
            {deadCount > 0 && !confirmClear && <button type="button" className="task-clear" onClick={() => setConfirmClear(true)}>清理失败记录<span className="chip-count">{deadCount}</span></button>}
            {(kind !== 'all' || Object.values(facets).some(Boolean)) && <button type="button" onClick={resetFilters}>重置筛选</button>}
          </div>
        </div>
      </details>
    </div>
    {confirmClear && deadCount > 0 && <div className="task-clear-confirm" role="alert">
      <p>删除 {deadCount} 条失败、已取消或重启中断的任务记录？已生成的文件和归档不受影响。</p>
      <button type="button" className="primary" disabled={clearing} aria-busy={clearing} onClick={() => { void clearDead().then(() => setConfirmClear(false)); }}>{clearing ? '清理中…' : '确认清理'}</button>
      <button type="button" disabled={clearing} onClick={() => setConfirmClear(false)}>取消</button>
    </div>}
    <div ref={list} tabIndex={-1} aria-label="任务列表" className="task-list-region">{groupOrder.map(group => grouped[group].length > 0 && <section key={group} className="task-section" data-task-group={group} aria-labelledby={`task-group-${group}`}>
      <h2 id={`task-group-${group}`}>{group === 'history' && filter === 'all' ? '最近完成' : taskCenterGroupLabels[group]}<span className="chip-count">{grouped[group].length}</span></h2>
      <ul aria-label={taskCenterGroupLabels[group]} className="task-list">{grouped[group].map(renderTask)}</ul>
    </section>)}</div>
    {visible.length > 0 && <nav className="task-pagination" aria-label="任务分页">
      <span role="status">共 {visible.length} 条，第 {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, visible.length)} 条</span>
      <div className="task-page-controls">
        <button type="button" disabled={page === 1} onClick={() => goToPage(page - 1)}>上一页</button>
        {Array.from({ length: pages }, (_, index) => index + 1).map(number => <button type="button" key={number}
          aria-label={`第 ${number} 页`} aria-current={page === number ? 'page' : undefined} onClick={() => goToPage(number)}>{number}</button>)}
        <button type="button" disabled={page === pages} onClick={() => goToPage(page + 1)}>下一页</button>
      </div>
      <span className="task-page-size">每页 {pageSize} 条，第 {page} / {pages} 页</span>
    </nav>}
    {!loaded && !jobs.length && !error && <div className="task-empty" role="status">
      <Icon name="loader-circle" className="spinner" /><strong>正在读取任务记录</strong><p>处理进度和最近结果会显示在这里。</p>
    </div>}
    {loaded && !jobs.length && !error && <div className="task-empty">
      <Icon name="list-checks" /><strong>还没有任务记录</strong><p>解析视频、生成字幕或 AI 分析后，进度会自动出现在这里。</p>
      {onOpenWorkspace && <button type="button" className="primary" onClick={onOpenWorkspace}>去视频工作台</button>}
    </div>}
    {jobs.length > 0 && !visible.length && <div className="task-empty">
      <Icon name="scan-eye" /><strong>没有匹配的任务</strong><p>可以清除搜索或筛选条件后重新查看。</p>
      <button type="button" onClick={resetFilters}>清除筛选</button>
    </div>}
    {jobs.length >= 100 && <p className="task-catalog-note">最多展示最近100项。</p>}
    {notice && <p role="status">{notice}</p>}
  </Panel>;
}
