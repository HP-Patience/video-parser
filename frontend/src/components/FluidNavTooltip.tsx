import { useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { navigationGroups, pageIcons, pageNames, type Page } from '../features/navigation/navigation';

type Props = {
  page: Page;
  mobile: boolean;
  activeCount: number;
  onNavigate: (page: Page, focus?: boolean) => void;
};

const utilityPages: Page[] = ['accounts', 'settings'];
const navPages = [...navigationGroups.flatMap(group => group.pages), ...utilityPages];

export default function FluidNavTooltip({ page, mobile, activeCount, onNavigate }: Props) {
  const shell = useRef<HTMLElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const labelRef = useRef<HTMLSpanElement>(null);
  const [hint, setHint] = useState<Page | null>(null);
  const [capsule, setCapsule] = useState({ x: 0, y: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const element = shell.current;
    if (!element) return;
    const measure = () => {
      const current = hint || page;
      const button = buttonRefs.current[navPages.indexOf(current)];
      if (!button) return;
      const shellRect = element.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      const labelWidth = labelRef.current?.getBoundingClientRect().width || 0;
      setCapsule({
        x: buttonRect.left - shellRect.left,
        y: buttonRect.top - shellRect.top,
        width: Math.min(buttonRect.width, labelWidth + 17 + 11 + 24),
        ready: true,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hint, page, mobile]);

  const navButton = (name: Page, index: number) => <button key={name} ref={element => { buttonRefs.current[index] = element; }}
    className="nav-button" type="button" aria-current={page === name ? 'page' : undefined}
    onPointerEnter={event => { if (event.pointerType !== 'touch') setHint(name); }}
    onPointerLeave={event => { if (event.pointerType !== 'touch') setHint(null); }}
    onFocus={() => setHint(name)} onBlur={() => setHint(null)}
    onClick={() => onNavigate(name, mobile)}>
    <Icon name={pageIcons[name]} /><span className="nav-button-label">{pageNames[name]}</span>
    {name === 'tasks' && activeCount > 0 && <b className="nav-count">{activeCount}<span className="sr-only"> 项进行中</span></b>}
  </button>;

  return <div ref={shell} className="fluid-nav-shell">
    <nav className="sidebar-nav" aria-label="工作区导航">{navigationGroups.map(group => <div className="nav-group" key={group.id}
      role="group" aria-labelledby={`nav-group-${group.id}`}>
      <p className="nav-caption" id={`nav-group-${group.id}`}>{group.label}</p>
      <div className="nav-group-items">{group.pages.map(name => navButton(name, navPages.indexOf(name)))}</div>
    </div>)}</nav>
    <nav className="sidebar-utility sidebar-settings" aria-label="账号与设置">
      {utilityPages.map(name => navButton(name, navPages.indexOf(name)))}
    </nav>
    <div className="fluid-nav-capsule" aria-hidden="true" style={{
      transform: `translate3d(${capsule.x}px, ${capsule.y}px, 0)`,
      width: capsule.width,
      opacity: capsule.ready ? 1 : 0,
    }}>
      <Icon name={pageIcons[hint || page]} /><span ref={labelRef}>{pageNames[hint || page]}</span>
    </div>
  </div>;
}
