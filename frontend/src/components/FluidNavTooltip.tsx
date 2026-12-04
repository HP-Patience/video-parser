import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { navigationGroups, pageIcons, pageNames, type Page } from '../features/navigation/navigation';

type Props = {
  page: Page;
  mobile: boolean;
  collapsed: boolean;
  activeCount: number;
  onNavigate: (page: Page, focus?: boolean) => void;
};

const utilityPages: Page[] = ['accounts', 'settings'];
const navPages = [...navigationGroups.flatMap(group => group.pages), ...utilityPages];

export default function FluidNavTooltip({ page, mobile, collapsed, activeCount, onNavigate }: Props) {
  const shell = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const labels = useRef<(HTMLSpanElement | null)[]>([]);
  const leaveTimer = useRef<number | undefined>(undefined);
  const [hovered, setHovered] = useState<Page | null>(null);
  const [focused, setFocused] = useState<Page | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [positions, setPositions] = useState<{ x: number; rows: { y: number; width: number }[] }>({ x: 0, rows: [] });
  const hint = !mobile && collapsed && !dismissed ? hovered || focused : null;
  const [previousHint, setPreviousHint] = useState<Page | null>(null);
  const [animate, setAnimate] = useState(false);
  if (hint !== previousHint) {
    setPreviousHint(hint);
    setAnimate(hint !== null && previousHint !== null);
  }
  const target = positions.rows[navPages.indexOf(hint || page)];

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  function clearHover() {
    window.clearTimeout(leaveTimer.current);
    setHovered(null);
  }

  useLayoutEffect(() => {
    const element = shell.current;
    if (!element || mobile) return;
    const sidebar = element.closest('.app-sidebar');
    if (!sidebar) return;
    const measure = () => {
      const x = sidebar.getBoundingClientRect().right + 10;
      const rows = navPages.map((_, index) => {
        const rect = buttonRefs.current[index]?.getBoundingClientRect();
        return { y: rect ? rect.top + rect.height / 2 - 18 : 0, width: Math.ceil(labels.current[index]?.getBoundingClientRect().width || 0) + 28 };
      });
      setPositions({ x, rows });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    labels.current.forEach(label => { if (label) observer.observe(label); });
    sidebar.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      sidebar.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [mobile, collapsed]);

  const navButton = (name: Page, index: number) => <button key={name} ref={element => { buttonRefs.current[index] = element; }}
    className="nav-button" type="button" aria-current={page === name ? 'page' : undefined}
    onPointerEnter={event => {
      if (event.pointerType === 'touch') return;
      window.clearTimeout(leaveTimer.current);
      setHovered(name);
      setDismissed(false);
    }}
    onPointerLeave={event => {
      if (event.pointerType === 'touch') return;
      window.clearTimeout(leaveTimer.current);
      // Keep the capsule alive across the short gaps between items.
      leaveTimer.current = window.setTimeout(clearHover, 75);
    }}
    onFocus={event => { if (event.currentTarget.matches(':focus-visible')) { setFocused(name); setDismissed(false); } }}
    onBlur={() => setFocused(null)}
    onClick={() => onNavigate(name, mobile)}>
    <Icon name={pageIcons[name]} /><span className="nav-button-label">{pageNames[name]}</span>
    {name === 'tasks' && activeCount > 0 && <b className="nav-count">{activeCount}<span className="sr-only"> 项进行中</span></b>}
  </button>;

  return <div ref={shell} className="fluid-nav-shell" onPointerLeave={clearHover}
    onKeyDown={event => { if (event.key === 'Escape') setDismissed(true); }}>
    <nav className="sidebar-nav" aria-label="工作区导航">{navigationGroups.map(group => <div className="nav-group" key={group.id}
      role="group" aria-labelledby={`nav-group-${group.id}`}>
      <p className="nav-caption" id={`nav-group-${group.id}`}>{group.label}</p>
      <div className="nav-group-items">{group.pages.map(name => navButton(name, navPages.indexOf(name)))}</div>
    </div>)}</nav>
    <nav className="sidebar-utility sidebar-settings" aria-label="账号与设置">
      {utilityPages.map(name => navButton(name, navPages.indexOf(name)))}
    </nav>
    {!mobile && collapsed && createPortal(<div className={'fluid-nav-capsule' + (animate ? ' is-animating' : '')} aria-hidden="true" style={{
      left: positions.x,
      transform: `translateY(${target?.y ?? 0}px)`,
      width: hint ? target?.width : 0,
      opacity: hint && target ? 1 : 0,
    }}>
      {/* Counter-move the labels so the moving capsule reveals each stationary row. */}
      <div className="fluid-nav-track" style={{ transform: `translateY(${- (target?.y ?? 0)}px)` }}>
        {navPages.map((name, index) => <span key={name} ref={element => { labels.current[index] = element; }}
          style={{ top: positions.rows[index]?.y ?? 0 }}>{pageNames[name]}</span>)}
      </div>
    </div>, document.body)}
  </div>;
}
