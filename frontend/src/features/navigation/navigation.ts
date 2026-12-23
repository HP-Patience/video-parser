import type { IconName } from '../../components/Icon';

export type Page = 'workspace' | 'overview' | 'learning' | 'notes' | 'books' | 'transcription' | 'tasks' | 'todo' | 'vibe-learning' | 'accounts' | 'settings';
export const pageNames: Record<Page, string> = {
  workspace: '视频工作台', overview: '视频总览', learning: '视频学习', notes: '个人笔记', books: '书籍阅读', transcription: '字幕与转写', tasks: '任务中心', todo: '待办清单', 'vibe-learning': 'Vibe Learning', accounts: '账号与登录', settings: '设置',
};
export const pageIcons: Record<Page, IconName> = {
  workspace: 'circle-play', overview: 'layout-dashboard', learning: 'file-play', notes: 'pencil', books: 'book-open', transcription: 'captions', tasks: 'list-checks', todo: 'clipboard-check', 'vibe-learning': 'sparkles', accounts: 'user-round', settings: 'settings',
};
export const navigationGroups: { id: string; label: string; pages: readonly Page[] }[] = [
  { id: 'video', label: '视频处理', pages: ['workspace', 'overview', 'tasks'] },
  { id: 'learning', label: '学习与计划', pages: ['learning', 'notes', 'books', 'todo', 'vibe-learning'] },
];

export function pageFromSearch(search: string): Page {
  const value = new URLSearchParams(search).get('page');
  if (value === 'transcription') return 'workspace';
  return value && Object.hasOwn(pageNames, value) ? value as Page : 'workspace';
}
