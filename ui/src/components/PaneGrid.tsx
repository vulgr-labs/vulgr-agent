import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { XtermPane } from './XtermPane.js';
import { VulgrBrand } from './VulgrMark.js';
import { Sparkles, Terminal, GripHorizontal } from 'lucide-react';
import type { PaneNode, WorkspaceTab, SessionType, TerminalSession } from '../types/warp.js';
import { useI18n } from '../i18n/index.js';
import {
  MIN_PANE_PCT,
  NEW_DRAG_TYPE,
  PANE_DRAG_TYPE,
  TAB_DRAG_TYPE,
  edgeAt,
  edgeRect,
  isTerminalDrag,
  layoutTree,
  setSizesAt,
  treeOf,
  zoneAt,
  zoneRect,
  type DividerRect,
  type DropZone,
  type Rect,
  type Side,
} from '../paneTree.js';

/**
 * PaneGrid - the open terminal's panes.
 *
 * - Layout: the tab's pane tree (`treeOf(tab)`), splits nested as deep as wanted. Every pane is
 *   drawn in one flat list, placed by the box the tree gives it, so moving a pane never
 *   remounts its terminal.
 * - Dividers: one per boundary in the tree; dragging one changes that split's sizes (`onChangeTree`).
 * - Drag and drop: a pane's grip, a terminal from the tab strip, or the "new terminal"
 *   button can be dropped on any pane's side (it goes beside it) or at the terminal's own edge
 *   (it goes along that whole side); a pane dropped on another's middle trades places with it.
 *   A preview shows where it will land.
 * - Each pane embeds its own `BottomCommandDock` via `renderDock(session)`.
 */
interface PaneGridProps {
  tab: WorkspaceTab;
  onSetActiveSession: (sessionId: string) => void;
  onCloseSession: (sessionId: string) => void;
  onPipeErrorToAgent: (targetType: SessionType, errorSnippet: string) => void;
  onChangeTree: (tree: PaneNode) => void;
  /** A pane, of this terminal or another, dropped on one of this terminal's panes, or (no target) along a whole side. */
  onDropPane: (sessionId: string, targetId: string | null, zone: DropZone) => void;
  /** Another terminal dropped here. */
  onDropTab: (tabId: string, targetId: string | null, side: Side) => void;
  /** A "new terminal" button dropped here: it opens in that place. */
  onDropNew: (targetId: string | null, side: Side) => void;
  onLaunchAgent?: (type: SessionType) => void;
  onRegisterCommandHandler?: (sessionId: string, handler: ((command: string) => void) | null) => void;
  onSessionState?: (sessionId: string, state: { busy: boolean; cwd: string; agent?: boolean }) => void;
  onCommandFinished?: (sessionId: string, result: { command?: string; exitCode: number; output: string }) => void;
  /** Each pane's own command dock, rendered under its terminal (null for none). */
  renderDock?: (session: TerminalSession) => React.ReactNode;
}

const pct = (n: number) => `${n * 100}%`;
const boxStyle = (r: Rect): React.CSSProperties => ({ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) });
/** Half the gap between two panes, on the sides where a pane meets another; at the terminal's own sides there is none. */
const paneRoom = (r: Rect): string => {
  const near = 0.001;
  return [r.y > near, r.x + r.w < 1 - near, r.y + r.h < 1 - near, r.x > near].map((meets) => (meets ? '4px' : '0')).join(' ');
};
const isOurDrag = (e: React.DragEvent) => isTerminalDrag(e.dataTransfer.types);

export const PaneGrid: React.FC<PaneGridProps> = ({
  tab,
  onSetActiveSession,
  onCloseSession,
  onPipeErrorToAgent,
  onChangeTree,
  onDropPane,
  onDropTab,
  onDropNew,
  onLaunchAgent,
  onRegisterCommandHandler,
  onSessionState,
  onCommandFinished,
  renderDock,
}) => {
  const { t, lang } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const endResize = useRef<(() => void) | null>(null);
  const [dragging, setDragging] = useState(false);
  const [drop, setDrop] = useState<{ id: string | null; zone: DropZone } | null>(null);
  /** The pane being dragged, by its grip. */
  const gripped = useRef<string | null>(null);
  const [resizing, setResizing] = useState(false);

  const tree = useMemo(() => treeOf(tab), [tab]);
  const { panes, dividers } = useMemo(() => (tree ? layoutTree(tree) : { panes: [], dividers: [] }), [tree]);
  const boxes = useMemo(() => new Map(panes.map((pane) => [pane.id, pane])), [panes]);
  const isSplit = panes.length > 1;

  useEffect(() => () => endResize.current?.(), []);

  // A drag that ends anywhere (dropped elsewhere, or Escape) takes the overlay away.
  useEffect(() => {
    if (!dragging) return;
    const end = () => {
      setDragging(false);
      setDrop(null);
    };
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, [dragging]);

  const startResize = useCallback(
    (divider: DividerRect) => (e: React.PointerEvent<HTMLDivElement>) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || !tree || e.button !== 0) return;
      e.preventDefault();
      endResize.current?.();
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      const start = divider.axis === 'x' ? e.clientX : e.clientY;
      const span = (divider.axis === 'x' ? box.width : box.height) * divider.extent;
      let frame = 0;
      setResizing(true);
      const move = (ev: PointerEvent) => {
        const delta = (((divider.axis === 'x' ? ev.clientX : ev.clientY) - start) / (span || 1)) * 100;
        const next = [...divider.sizes];
        const pair = next[divider.index] + next[divider.index + 1];
        const first = Math.min(pair - MIN_PANE_PCT, Math.max(MIN_PANE_PCT, next[divider.index] + delta));
        next[divider.index] = first;
        next[divider.index + 1] = pair - first;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => onChangeTree(setSizesAt(tree, divider.path, next)));
      };
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        endResize.current = null;
        setResizing(false);
      };
      endResize.current = end;
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    },
    [tree, onChangeTree]
  );

  /** The pane and zone under the pointer, as a drop would use them; no pane for a whole side. */
  const dropAt = (e: React.DragEvent): { id: string | null; zone: DropZone } | null => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return null;
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    // With a single pane its sides are the terminal's own.
    const edge = isSplit && edgeAt(x, y, box.width, box.height);
    if (edge) return { id: null, zone: edge };
    const fx = x / box.width;
    const fy = y / box.height;
    const pane = panes.find((p) => fx >= p.x && fx <= p.x + p.w && fy >= p.y && fy <= p.y + p.h);
    if (!pane) return null;
    const swaps = e.dataTransfer.types.includes(PANE_DRAG_TYPE) && !!gripped.current && boxes.has(gripped.current);
    return { id: pane.id, zone: zoneAt((fx - pane.x) / pane.w, (fy - pane.y) / pane.h, swaps) };
  };

  if (tab.sessions.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 select-none font-sans">
        <VulgrBrand className="mb-8" />

        <h2 className="text-sm font-semibold text-zinc-100 tracking-wide">{t.workspace.workspaceReady}</h2>
        <p className="text-xs text-zinc-500 mt-1 max-w-sm text-center leading-relaxed">
          {t.workspace.workspaceReadyHint}
        </p>

        {onLaunchAgent && (
          <div className="grid grid-cols-2 gap-3 mt-6 w-full max-w-md">
            <button
              onClick={() => onLaunchAgent('claude')}
              className="flex items-center space-x-3 p-3.5 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800/80 hover:border-zinc-700 text-left transition-all group"
            >
              <div className="p-2 rounded-lg bg-zinc-900 text-zinc-300 border border-zinc-800 group-hover:scale-105 transition-transform">
                <Sparkles size={16} className="text-violet-400" />
              </div>
              <div>
                <div className="text-xs font-semibold text-zinc-200">Claude Code</div>
                <div className="text-[10px] text-zinc-500">{t.workspace.claudeSubtitle}</div>
              </div>
            </button>

            <button
              onClick={() => onLaunchAgent('shell')}
              className="flex items-center space-x-3 p-3.5 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800/80 hover:border-zinc-700 text-left transition-all group"
            >
              <div className="p-2 rounded-lg bg-zinc-900 text-zinc-300 border border-zinc-800 group-hover:scale-105 transition-transform">
                <Terminal size={16} />
              </div>
              <div>
                <div className="text-xs font-semibold text-zinc-200">{t.workspace.shellTitle}</div>
                <div className="text-[10px] text-zinc-500">{t.workspace.shellSubtitle}</div>
              </div>
            </button>
          </div>
        )}
      </div>
    );
  }

  // A pane held over itself goes nowhere, so nothing is previewed.
  const landing = !drop ? null
    : drop.id === null ? (tree && drop.zone !== 'center' ? edgeRect(tree, drop.zone) : null)
    : drop.id === gripped.current ? null
    : boxes.has(drop.id) ? zoneRect(boxes.get(drop.id)!, drop.zone) : null;
  const zoneLabel: Record<DropZone, string> = lang === 'tr'
    ? { left: 'Sola yerleştir', right: 'Sağa yerleştir', top: 'Üste yerleştir', bottom: 'Alta yerleştir', center: 'Yer değiştir' }
    : { left: 'Place left', right: 'Place right', top: 'Place above', bottom: 'Place below', center: 'Swap' };
  const edgeLabel: Record<Side, string> = lang === 'tr'
    ? { left: 'Sola, tam boy', right: 'Sağa, tam boy', top: 'Üste, tam genişlik', bottom: 'Alta, tam genişlik' }
    : { left: 'Left, full height', right: 'Right, full height', top: 'Above, full width', bottom: 'Below, full width' };

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 w-full h-full min-h-0 min-w-0 ${resizing ? 'select-none' : ''}`}
      onDragEnter={(e) => {
        if (isOurDrag(e)) setDragging(true);
      }}
    >
      {tab.sessions.map((session) => {
        const box = boxes.get(session.id);
        if (!box) return null;
        return (
          <div
            key={session.id}
            data-pane-slot
            className="group/pane absolute flex flex-col min-h-0 min-w-0"
            style={{ ...boxStyle(box), padding: paneRoom(box) }}
          >
            {/* Split panes are boxes of their own, rounded and edged like the window's panels. */}
            <div className={`relative flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden bg-base-app ${isSplit ? 'rounded-[12px] border border-[var(--panel-edge)]' : ''}`}>
              <div className="flex-1 min-h-0 min-w-0">
                <XtermPane
                  session={session}
                  isActive={session.id === tab.activeSessionId}
                  isSplitView={isSplit}
                  onFocus={() => onSetActiveSession(session.id)}
                  onClose={() => onCloseSession(session.id)}
                  onPipeErrorToAgent={onPipeErrorToAgent}
                  onRegisterCommandHandler={onRegisterCommandHandler}
                  onSessionState={onSessionState}
                  onCommandFinished={onCommandFinished}
                />
              </div>
              {renderDock && (
                // Typing in a pane's dock makes that pane the active one.
                <div onMouseDownCapture={() => onSetActiveSession(session.id)} onFocusCapture={() => onSetActiveSession(session.id)}>
                  {renderDock(session)}
                </div>
              )}
              {isSplit && (
                // The pane's grip: drag it onto another pane's side, or onto the tab strip to make it its own terminal.
                <div
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(PANE_DRAG_TYPE, session.id);
                    e.dataTransfer.effectAllowed = 'move';
                    gripped.current = session.id;
                    onSetActiveSession(session.id);
                  }}
                  onDragEnd={() => { gripped.current = null; }}
                  title={lang === 'tr' ? 'Sürükle: başka yere koy; sekmelere bırakırsan ayrı terminal olur' : 'Drag to place it elsewhere; drop it on the tabs to make it its own terminal'}
                  className="absolute top-1 left-1/2 -translate-x-1/2 z-30 h-4 w-9 flex items-center justify-center rounded-full bg-fg/[0.08] text-zinc-500 hover:text-zinc-200 hover:bg-fg/[0.14] cursor-grab active:cursor-grabbing opacity-50 group-hover/pane:opacity-100 transition-opacity"
                >
                  <GripHorizontal size={12} />
                </div>
              )}
            </div>
          </div>
        );
      })}

      {dividers.map((divider) => {
        const across = divider.axis === 'x';
        return (
          <div
            key={`${divider.path.join('.')}:${divider.index}`}
            onPointerDown={startResize(divider)}
            title={t.workspace.dragToResize}
            className={`group/div absolute z-20 flex items-center justify-center ${across ? 'w-2 -translate-x-1/2 cursor-col-resize' : 'h-2 -translate-y-1/2 cursor-row-resize'}`}
            style={
              across
                ? { left: pct(divider.at), top: pct(divider.from), height: pct(divider.to - divider.from) }
                : { top: pct(divider.at), left: pct(divider.from), width: pct(divider.to - divider.from) }
            }
          >
            <span
              className={`rounded-full bg-fg opacity-0 group-hover/div:opacity-25 group-active/div:opacity-40 transition-opacity ${
                across ? 'w-1 h-9' : 'h-1 w-9'
              }`}
            />
          </div>
        );
      })}

      {dragging && (
        // Over the terminals while something is dragged, so their own handlers don't swallow the drop.
        <div
          className="absolute inset-0 z-40"
          onDragOver={(e) => {
            if (!isOurDrag(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const next = dropAt(e);
            if (next?.id !== drop?.id || next?.zone !== drop?.zone) setDrop(next);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragging(false);
              setDrop(null);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            const at = dropAt(e);
            setDragging(false);
            setDrop(null);
            if (!at) return;
            const pane = e.dataTransfer.getData(PANE_DRAG_TYPE);
            const tabId = e.dataTransfer.getData(TAB_DRAG_TYPE);
            gripped.current = null;
            if (pane) {
              if (pane !== at.id) onDropPane(pane, at.id, at.zone);
            } else if (at.zone === 'center') return;
            else if (tabId) {
              if (tabId !== tab.id) onDropTab(tabId, at.id, at.zone);
            } else if (e.dataTransfer.types.includes(NEW_DRAG_TYPE)) onDropNew(at.id, at.zone);
          }}
        >
          {landing && drop && (
            <div
              className="absolute p-1 transition-all duration-150 ease-out motion-reduce:transition-none pointer-events-none"
              style={boxStyle(landing)}
            >
              <div className="w-full h-full rounded-[12px] border border-primary/60 bg-primary/[0.12] flex items-center justify-center">
                <span className="px-2 py-1 rounded-md bg-base-elevated/90 text-[11px] text-zinc-200 shadow">{drop.id === null && drop.zone !== 'center' ? edgeLabel[drop.zone] : zoneLabel[drop.zone]}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
