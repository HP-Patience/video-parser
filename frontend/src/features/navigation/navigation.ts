import type { IconName } from '../../components/Icon';

export type Page = 'workspace' | 'overview' | 'learning' | 'books' | 'transcription' | 'tasks' | 'todo' | 'accounts' | 'settings';
export const pageNames: Record<Page, string> = {
  workspace: '视频工作台', overview: '视频总览', learning: '学习视图', books: '书籍', transcription: '字幕与转写', tasks: '任务中心', todo: '待办清单', accounts: '账号与登录', settings: '设置',
};
export const pageIcons: Record<Page, IconName> = {
  workspace: 'circle-play', overview: 'layout-dashboard', learning: 'file-play', books: 'book-open', transcription: 'captions', tasks: 'list-checks', todo: 'clipboard-check', accounts: 'user-round', settings: 'settings',
};
export const navigationGroups: { id: string; label: string; pages: readonly Page[] }[] = [
  { id: 'video', label: '处理视频', pages: ['workspace', 'overview'] },
  { id: 'learning', label: '学习与任务', pages: ['learning', 'books', 'tasks', 'todo'] },
];

export function pageFromSearch(search: string): Page {
  const value = new URLSearchParams(search).get('page');
  if (value === 'transcription') return 'workspace';
  return value && Object.hasOwn(pageNames, value) ? value as Page : 'workspace';
}
