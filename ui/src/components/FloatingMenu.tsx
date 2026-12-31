import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

export interface FloatingMenuItem {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  /** The shortcut that does the same, shown at the end of the row. */
  keys?: string;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Something new behind it. */
  mark?: boolean;
  /** A setting that is on now. */
  on?: boolean;
}

/** Where a menu opens: at the pointer, or along a row or button (`start`/`end`: which edge they share). */
export type MenuPlace = { x: number; y: number } | { row: DOMRect; align: 'start' | 'end'; button: Element };

const EDGE = 8;

/** A row, its icon and the line between groups, for panels that hold more than a plain list of actions. */
export const MENU_ROW = 'w-full h-[32px] flex items-center gap-2.5 px-2 rounded-[8px] text-left text-zinc-200 outline-none hover:bg-fg/[0.08] focus-visible:bg-fg/[0.08]';
export const MENU_ICON = 'flex-shrink-0 text-zinc-300';
export const MenuLine: React.FC = () => <div className="mx-2 my-1 h-px bg-fg/[0.08]" role="separator" />;

/** Places an open menu inside the window, and closes it on a click elsewhere, on scrolling and when the window changes. */
export function useMenuPlace(panel: React.RefObject<HTMLElement | null>, place: MenuPlace, onClose: () => void): React.CSSProperties {
  const [spot, setSpot] = useState<React.CSSProperties>({ left: 0, top: 0, visibility: 'hidden' });
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const box = panel.current;
    if (!box) return;
    const [w, h] = [box.offsetWidth, box.offsetHeight];
    const fit = (value: number, size: number, room: number) => Math.max(EDGE, Math.min(value, room - size - EDGE));
    let left: number, top: number, toLeft: boolean, up: boolean;
    if ('row' in place) {
      const { row, align } = place;
      up = row.bottom + 4 + h > window.innerHeight - EDGE && row.top - 4 - h >= EDGE;
      toLeft = align === 'end';
      left = toLeft ? row.right - w : row.left;
      top = up ? row.top - 4 - h : row.bottom + 4;
    } else {
      // At the window's edges it opens to the pointer's other side.
      toLeft = place.x + w > window.innerWidth - EDGE;
      up = place.y + h > window.innerHeight - EDGE;
      left = toLeft ? place.x - w : place.x;
      top = up ? place.y - h : place.y;
    }
    setSpot({ left: fit(left, w, window.innerWidth), top: fit(top, h, window.innerHeight), transformOrigin: `${up ? 'bottom' : 'top'} ${toLeft ? 'right' : 'left'}` });
  }, [place]);

  useEffect(() => {
    const leave = () => close.current();
    const outside = (e: Event) => {
      const target = e.target as Node | null;
      if (panel.current?.contains(target)) return;
      // The button that opened it closes it itself.
      if (e.type === 'pointerdown' && 'button' in place && place.button.contains(target)) return;
      leave();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('wheel', outside, { capture: true, passive: true });
    window.addEventListener('resize', leave);
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('wheel', outside, true);
      window.removeEventListener('resize', leave);
      window.removeEventListener('blur', leave);
    };
  }, [place]);

  return spot;
}

/**
 * The app's small menu, for right clicks and for buttons that open one. It stays inside the window
 * and leaves the focus and the selected text where they are, so Copy and Paste act on them. Arrow
 * keys and Enter work too; a click elsewhere, scrolling and Escape close it.
 */
export const FloatingMenu: React.FC<{ groups: FloatingMenuItem[][]; place: MenuPlace; width?: number; onClose: () => void }> = ({ groups, place, width, onClose }) => {
  const panel = useRef<HTMLDivElement>(null);
  const style = useMenuPlace(panel, place, onClose);
  const [active, setActive] = useState(-1);
  const shown = groups.filter((group) => group.length > 0);
  const items = shown.flat();
  const latest = useRef({ items, active, onClose });
  latest.current = { items, active, onClose };

  useEffect(() => {
    const close = () => latest.current.onClose();
    const onKey = (e: KeyboardEvent) => {
      const { items: all, active: at } = latest.current;
      const usable = all.flatMap((item, i) => (item.disabled ? [] : [i]));
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown') setActive(usable.find((i) => i > at) ?? usable[0] ?? -1);
      else if (e.key === 'ArrowUp') setActive([...usable].reverse().find((i) => i < at) ?? usable[usable.length - 1] ?? -1);
      else if (e.key === 'Enter' && all[at]) {
        close();
        all[at].run();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  let index = -1;
  return createPortal(
    <div
      ref={panel}
      role="menu"
      data-row-menu
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerLeave={() => setActive(-1)}
      style={{ ...style, width }}
      className={`floating-menu fixed z-[100] animate-menu-in select-none font-sans text-[13px] text-zinc-200 ${width ? '' : 'w-max min-w-[212px] max-w-[320px]'}`}
    >
      {shown.map((group, i) => (
        <React.Fragment key={i}>
          {i > 0 && <div className="mx-2 my-1 h-px bg-fg/[0.07]" role="separator" />}
          {group.map((item) => {
            index += 1;
            const at = index;
            const on = active === at && !item.disabled;
            return (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                title={item.hint}
                onPointerMove={() => active !== at && setActive(at)}
                onClick={() => {
                  onClose();
                  item.run();
                }}
                className={`w-full h-[32px] flex items-center gap-2.5 px-2 rounded-[8px] text-left disabled:opacity-40 ${
                  item.danger ? `text-red-400 ${on ? 'bg-red-500/[0.12]' : ''}` : on ? 'bg-fg/[0.09] text-zinc-50' : ''
                }`}
              >
                <span className={`flex-shrink-0 [&>svg]:h-[15px] [&>svg]:w-[15px] ${item.danger ? '' : 'text-zinc-300'}`}>{item.icon}</span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.keys && <span className="pl-4 flex-shrink-0 text-[11.5px] tracking-wide text-zinc-500" aria-hidden>{item.keys}</span>}
                {item.on && <Check size={15} className="flex-shrink-0 text-signal" aria-hidden />}
                {item.mark && <span className="w-1.5 h-1.5 flex-shrink-0 rounded-full bg-signal" aria-hidden />}
              </button>
            );
          })}
        </React.Fragment>
      ))}
    </div>,
    document.body
  );
};

/** A right-click menu: call `open` from `onContextMenu` with what fits the place clicked, and render `popup`. */
export function useContextMenu() {
  const [menu, setMenu] = useState<{ place: MenuPlace; groups: FloatingMenuItem[][] } | null>(null);
  const open = useCallback((e: Pick<MouseEvent, 'clientX' | 'clientY' | 'preventDefault' | 'stopPropagation'>, groups: FloatingMenuItem[][]) => {
    if (!groups.some((group) => group.length > 0)) return;
    e.preventDefault();
    e.stopPropagation();
    setMenu({ place: { x: e.clientX, y: e.clientY }, groups });
  }, []);
  const popup = menu && <FloatingMenu groups={menu.groups} place={menu.place} onClose={() => setMenu(null)} />;
  return { open, popup };
}
