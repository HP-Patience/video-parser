import { isActive, type TaskInfo } from '../../lib/jobs';

export type TaskCenterGroup = 'running' | 'attention' | 'history';
export type TaskCenterFilter = 'all' | TaskCenterGroup;

export const defaultTaskCenterFilter: TaskCenterFilter = 'all';

export function taskCenterGroup(job: TaskInfo): TaskCenterGroup {
  if (isActive(job.state)) return 'running';
  if (['failed', 'cancelled', 'interrupted', 'partial', 'login_required'].includes(job.state)) return 'attention';
  return 'history';
}

export function hasTaskCenterStatus(job: TaskInfo, filter: TaskCenterFilter) {
  return filter === 'all' || taskCenterGroup(job) === filter;
}

export const taskCenterGroupLabels: Record<TaskCenterGroup, string> = {
  running: '正在运行',
  attention: '需要处理',
  history: '历史记录',
};
