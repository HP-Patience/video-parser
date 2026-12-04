import { useState, type ReactNode, type RefObject } from 'react';
import Icon from './Icon';
import ThemeMorphIcon from './ThemeMorphIcon';
import FluidNavTooltip from './FluidNavTooltip';
import { useTheme } from '../lib/theme';
import { pageNames, type Page } from '../features/navigation/navigation';

type Props = {
  page: Page; mobile: boolean; menuOpen: boolean; activeCount: number | null;
  sidebarRef: RefObject<HTMLElement | null>;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  onNavigate: (page: Page, focus?: boolean) => void;
  onOpenMenu: () => void; onCloseMenu: () => void;
  children: ReactNode; overlays: ReactNode;
};

const SIDEBAR_COLLAPSED_KEY = 'video-parser:sidebar-collapsed';

function sidebarStartsCollapsed() {
  try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'; } catch { return false; }
}

// Presentation only. Page and task state stay with their existing owners.
export default function WorkbenchLayout({ page, mobile, menuOpen, activeCount,
  sidebarRef, menuButtonRef, onNavigate, onOpenMenu, onCloseMenu,
  children, overlays }: Props) {
  const { theme, toggleTheme } = useTheme();
  const running = activeCount ?? 0;
  const [desktopCollapsed, setSidebarCollapsed] = useState(sidebarStartsCollapsed);
  const sidebarCollapsed = !mobile && desktopCollapsed;
  return <div className={'modern-app' + (sidebarCollapsed ? ' sidebar-collapsed' : '')}>
    {menuOpen && <button className="nav-scrim" aria-label="关闭导航菜单" onClick={onCloseMenu} />}
    <aside id="app-sidebar" ref={sidebarRef} className={'app-sidebar' + (menuOpen ? ' open' : '')}
      aria-label="主导航" inert={mobile && !menuOpen}
      role={menuOpen ? 'dialog' : undefined} aria-modal={menuOpen || undefined}>
      <div className="brand"><span className="brand-mark"><Icon name="clapperboard" /></span><div className="brand-copy"><strong>Video Parser</strong></div>
      </div>
      <FluidNavTooltip page={page} mobile={mobile} collapsed={sidebarCollapsed} activeCount={running} onNavigate={onNavigate} />
    </aside>
    <div className="app-shell" inert={menuOpen}>
      <header className="app-topbar">
        <button ref={menuButtonRef} className="mobile-menu" type="button" aria-label="打开导航菜单"
          aria-expanded={menuOpen} onClick={onOpenMenu}><Icon name="menu" /></button>
        <div className="topbar-heading"><h1 className="topbar-title" id={'page-title-' + page} tabIndex={-1}>{pageNames[page]}</h1></div>
        <div className="top-actions">
          {running > 0 && <button className="global-task-badge" type="button"
            aria-label={`运行任务 ${running} 项，打开任务中心`}
            onClick={() => onNavigate('tasks')}><span className="status-dot" /><span className="task-label">进行中</span><b>{running}</b></button>}
          {!mobile && <button className="sidebar-collapse" type="button" aria-label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
            aria-expanded={!sidebarCollapsed} aria-controls="app-sidebar" onClick={() => setSidebarCollapsed(value => {
              const next = !value;
              try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next)); } catch { /* Applies for this page even if storage is unavailable. */ }
              return next;
            })}><Icon name="chevron-down" /></button>}
          <a className="topbar-github" href="https://github.com/HP-Patience/video-parser" target="_blank" rel="noopener noreferrer" aria-label="打开 GitHub 项目页面" title="GitHub 项目页面"><Icon name="github" /></a>
          <button className="theme-toggle" type="button" onClick={toggleTheme}
            aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            title={theme === 'dark' ? '浅色主题' : '深色主题'}><ThemeMorphIcon theme={theme} /></button>
        </div>
      </header>
      <main className="workspace modern-main" aria-labelledby={'page-title-' + page}>{children}</main>
    </div>
    {overlays}
  </div>;
}
