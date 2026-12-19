import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import './select.css';

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
  title?: string;
  translate?: boolean;
};

export type SelectGroup = {
  label: string;
  options: SelectOption[];
  disabled?: boolean;
};

export type SelectEntry = SelectOption | SelectGroup;

type ResolvedOption = SelectOption & { disabled: boolean };
type Section = {
  label?: string;
  items: { option: ResolvedOption; index: number }[];
};

type Props = {
  value: string;
  options: SelectEntry[];
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  title?: string;
  disabled?: boolean;
  placeholder?: string;
};

type Placement = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};

const isGroup = (entry: SelectEntry): entry is SelectGroup => 'options' in entry;

export default function Select({
  value, options, onChange, id, className = '', ariaLabel, ariaDescribedBy, title, disabled = false, placeholder = '',
}: Props) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const typing = useRef({ buffer: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [placement, setPlacement] = useState<Placement | null>(null);

  const flat: ResolvedOption[] = [];
  const sections: Section[] = [];
  for (const entry of options) {
    if (isGroup(entry)) {
      const items = entry.options.map(option => {
        const resolved = { ...option, disabled: !!(option.disabled || entry.disabled) };
        const index = flat.length;
        flat.push(resolved);
        return { option: resolved, index };
      });
      sections.push({ label: entry.label, items });
    } else {
      const resolved = { ...entry, disabled: !!entry.disabled };
      const index = flat.length;
      flat.push(resolved);
      const last = sections[sections.length - 1];
      if (last && !last.label) last.items.push({ option: resolved, index });
      else sections.push({ items: [{ option: resolved, index }] });
    }
  }

  const enabled = flat.flatMap((option, index) => option.disabled ? [] : [index]);
  const selectedIndex = flat.findIndex(option => option.value === value);
  const selected = selectedIndex >= 0 ? flat[selectedIndex] : undefined;
  const selectedLabel = selected?.label ?? placeholder;
  const signature = flat.map(option => `${option.value}\u0000${option.label}\u0000${option.disabled ? 1 : 0}`).join('\u0001');
  const optionId = (index: number) => `${listId}-option-${index}`;

  function close(focusTrigger = true) {
    setOpen(false);
    setPlacement(null);
    if (focusTrigger) trigger.current?.focus({ preventScroll: true });
  }

  function firstEnabled() {
    return enabled[0] ?? -1;
  }

  function openMenu(index = enabled.includes(selectedIndex) ? selectedIndex : firstEnabled()) {
    if (disabled) return;
    setActiveIndex(index);
    setOpen(true);
  }

  function step(from: number, delta: number) {
    if (!enabled.length) return -1;
    const position = enabled.indexOf(from);
    if (position < 0) return delta > 0 ? enabled[0] : enabled[enabled.length - 1];
    return enabled[(position + delta + enabled.length) % enabled.length];
  }

  function choose(index: number) {
    const option = flat[index];
    if (!option || option.disabled) return;
    close();
    setActiveIndex(index);
    if (option.value !== value) onChange(option.value);
  }

  function typeAhead(key: string) {
    const now = Date.now();
    const buffer = now - typing.current.at > 700 ? key : typing.current.buffer + key;
    typing.current = { buffer, at: now };
    const query = buffer.toLocaleLowerCase();
    const start = Math.max(0, activeIndex);
    const ordered = [...enabled.filter(index => index > start), ...enabled.filter(index => index <= start)];
    const candidates = enabled.filter(index => flat[index].label.toLocaleLowerCase().startsWith(query));
    const fallback = query.length > 1 ? enabled.filter(index => flat[index].label.toLocaleLowerCase().startsWith(query.at(-1)!)) : [];
    const pool = candidates.length ? candidates : fallback;
    if (!pool.length) return;
    const match = ordered.find(index => pool.includes(index)) ?? pool[0];
    if (!open) setOpen(true);
    setActiveIndex(match);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (disabled || event.nativeEvent.isComposing) return;
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      if (!open) {
        if (key === 'End') openMenu(enabled[enabled.length - 1] ?? -1);
        else if (key === 'Home') openMenu(firstEnabled());
        else openMenu();
        return;
      }
      if (!enabled.length) return;
      if (key === 'Home') setActiveIndex(enabled[0]);
      else if (key === 'End') setActiveIndex(enabled[enabled.length - 1]);
      else setActiveIndex(current => step(current, key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (open) {
        if (activeIndex >= 0) choose(activeIndex);
      } else openMenu();
      return;
    }
    if (key === 'Tab') {
      if (open) setOpen(false);
      return;
    }
    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      typeAhead(key);
    }
  }

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    if (activeIndex >= 0 && flat[activeIndex] && !flat[activeIndex].disabled) return;
    setActiveIndex(enabled.includes(selectedIndex) ? selectedIndex : firstEnabled());
  }, [open, signature, activeIndex, selectedIndex, enabled]);

  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    const place = () => {
      const anchor = trigger.current;
      const panel = popup.current;
      if (!anchor || !panel) return;
      const rect = anchor.getBoundingClientRect();
      const margin = 8;
      const gap = 6;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const availableWidth = Math.max(0, viewportWidth - margin * 2);
      const width = Math.min(availableWidth, Math.max(rect.width, Math.min(280, availableWidth)));
      const left = Math.max(margin, Math.min(rect.left, viewportWidth - width - margin));
      const desiredHeight = Math.min(360, Math.max(panel.scrollHeight, 48));
      const below = viewportHeight - rect.bottom - margin - gap;
      const above = rect.top - margin - gap;
      const flip = below < Math.min(desiredHeight, 176) && above > below;
      const maxHeight = Math.max(64, Math.min(360, flip ? above : below));
      const height = Math.min(desiredHeight, maxHeight);
      const rawTop = flip ? rect.top - gap - height : rect.bottom + gap;
      const top = Math.max(margin, Math.min(viewportHeight - margin - height, rawTop));
      const next = { top, left, width, maxHeight };
      setPlacement(current => current
        && current.top === next.top && current.left === next.left
        && current.width === next.width && current.maxHeight === next.maxHeight ? current : next);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, signature]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !popup.current?.contains(target)) setOpen(false);
    };
    const focusOutside = (event: FocusEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !popup.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', focusOutside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', focusOutside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !placement || activeIndex < 0) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
  }, [open, placement, activeIndex, listId]);

  const popupStyle: CSSProperties = placement
    ? { top: placement.top, left: placement.left, width: placement.width, maxHeight: placement.maxHeight }
    : { top: 0, left: 0, width: 280, visibility: 'hidden' };

  return <div className={['vp-select', disabled ? 'is-disabled' : '', className].filter(Boolean).join(' ')}>
    <button ref={trigger} id={id} type="button" className="vp-select-trigger" role="combobox"
      aria-label={ariaLabel} aria-describedby={ariaDescribedBy} aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
      aria-disabled={disabled || undefined} disabled={disabled}
      title={title ?? selected?.title} onClick={() => open ? close() : openMenu()} onKeyDown={onKeyDown}>
      <span className="vp-select-value" translate={selected?.translate === false ? 'no' : undefined}>{selectedLabel}</span>
      <svg className="vp-select-chevron" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    {open && createPortal(
      <div ref={popup} id={listId} className={'vp-select-popup' + (placement ? ' is-placed' : '')}
        role="listbox" aria-label={ariaLabel} style={popupStyle}>
        {sections.map((section, sectionIndex) => {
          const items = section.items.map(({ option, index }) => {
            const isSelected = option.value === value;
            return <button key={`${index}:${option.value}`} id={optionId(index)} type="button"
              className={'vp-select-option' + (index === activeIndex ? ' is-active' : '')}
              role="option" aria-selected={isSelected} aria-disabled={option.disabled || undefined}
              disabled={option.disabled} tabIndex={-1} title={option.title}
              onMouseDown={event => event.preventDefault()} onMouseEnter={() => { if (!option.disabled) setActiveIndex(index); }}
              onClick={() => choose(index)}>
              <span className="vp-select-option-label" translate={option.translate === false ? 'no' : undefined}>{option.label}</span>
              <span className="vp-select-check" aria-hidden="true">
                {isSelected && <svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
              </span>
            </button>;
          });
          return section.label
            ? <div key={`group:${sectionIndex}:${section.label}`} className="vp-select-group" role="group" aria-label={section.label}>
              <div className="vp-select-group-label" aria-hidden="true">{section.label}</div>{items}
            </div>
            : <div key={`plain:${sectionIndex}`} className="vp-select-plain" role="presentation">{items}</div>;
        })}
      </div>, document.body)}
  </div>;
}
