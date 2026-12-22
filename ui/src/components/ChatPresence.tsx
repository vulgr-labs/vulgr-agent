import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Highlighter, MousePointer2 } from 'lucide-react';
import type { ChatHighlight, ChatPointer, ChatSignalsSnapshot } from '../../../src/types/parallelSession.js';

type SelectionMark = Omit<ChatHighlight, 'id'>;
type Point = { x: number; y: number };
type MarkRect = Point & { width: number; height: number };
type VisibleMarks = {
  pointers: (Point & { userId: number; login: string })[];
  highlights: { id: string; login: string; fading: boolean; rects: MarkRect[] }[];
  bounds?: DOMRect;
};

function findAnchor(transcript: HTMLElement, id: string) {
  return transcript.querySelector<HTMLElement>(`[data-chat-anchor="${CSS.escape(id)}"]`);
}

function selectionAnchor(node: Node) {
  return (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-chat-anchor]');
}

function selectedMark(transcript: HTMLElement): SelectionMark | undefined {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) return;
  const range = selection.getRangeAt(0);
  const anchor = selectionAnchor(range.startContainer);
  if (!anchor?.dataset.chatAnchor || !transcript.contains(anchor) || anchor !== selectionAnchor(range.endContainer)) return;
  const preceding = range.cloneRange();
  preceding.selectNodeContents(anchor);
  preceding.setEnd(range.startContainer, range.startOffset);
  const start = preceding.toString().length;
  const end = start + range.toString().length;
  if (end <= 250_000) return { anchor: anchor.dataset.chatAnchor, start, end };
}

function highlightRange(anchor: HTMLElement, mark: Pick<ChatHighlight, 'start' | 'end'>): Range | undefined {
  const walker = document.createTreeWalker(anchor, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let position = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = position + (node.textContent?.length ?? 0);
    if (!started && mark.start < next) {
      range.setStart(node, mark.start - position);
      started = true;
    }
    if (started && mark.end <= next) {
      range.setEnd(node, mark.end - position);
      return range;
    }
    position = next;
  }
}

function clippedRect(rect: DOMRect, bounds: DOMRect): MarkRect | undefined {
  const x = Math.max(rect.left, bounds.left);
  const y = Math.max(rect.top, bounds.top);
  const width = Math.min(rect.right, bounds.right) - x;
  const height = Math.min(rect.bottom, bounds.bottom) - y;
  if (width > 0 && height > 0) return { x, y, width, height };
}

const empty: VisibleMarks = { pointers: [], highlights: [] };
const pointerColors = ['#67e8f9', '#c4b5fd', '#f9a8d4', '#bef264', '#fbbf24'];

function pointerFor(el: HTMLElement, point: Point | null): ChatPointer | null {
  if (!point) return null;
  const target = document.elementFromPoint(point.x, point.y);
  if (!target || !el.contains(target)) return null;
  const underPointer = target.closest<HTMLElement>('[data-chat-anchor]');
  let anchor = underPointer;
  let bounds = anchor?.getBoundingClientRect();
  if (!bounds) {
    const viewport = el.getBoundingClientRect();
    let nearest = Infinity;
    for (const candidate of el.querySelectorAll<HTMLElement>('[data-chat-anchor]')) {
      const rect = candidate.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
      const distance = Math.max(rect.top - point.y, point.y - rect.bottom, 0);
      if (distance >= nearest) continue;
      nearest = distance;
      anchor = candidate;
      bounds = rect;
      if (distance === 0) break;
    }
  }
  if (!anchor?.dataset.chatAnchor || !bounds) return null;
  let offset: number | undefined;
  const caret = underPointer && document.caretRangeFromPoint(point.x, point.y);
  if (caret && caret.startContainer.nodeType === Node.TEXT_NODE && anchor.contains(caret.startContainer)) {
    const node = caret.startContainer;
    for (const index of [caret.startOffset, caret.startOffset - 1]) {
      if (index < 0 || index >= (node.textContent?.length ?? 0)) continue;
      const character = document.createRange();
      character.setStart(node, index);
      character.setEnd(node, index + 1);
      const rect = character.getBoundingClientRect();
      if (point.x < rect.left || point.x > rect.right || point.y < rect.top || point.y > rect.bottom) continue;
      const prefix = document.createRange();
      prefix.selectNodeContents(anchor);
      prefix.setEnd(node, index);
      const length = prefix.toString().length;
      if (length >= 250_000) break;
      offset = length;
      bounds = rect;
      break;
    }
  }
  if (!bounds.width || !bounds.height) return null;
  const fraction = (value: number) => Math.min(1, Math.max(0, value));
  return {
    anchor: anchor.dataset.chatAnchor,
    offset,
    x: fraction((point.x - bounds.left) / bounds.width),
    y: fraction((point.y - bounds.top) / bounds.height),
  };
}

export function useChatPresence(sessionId: string | null, transcript: RefObject<HTMLDivElement | null>,
  followOutput: RefObject<boolean>, isTr: boolean, loadAnchor?: (id: string) => void) {
  const pointer = useRef<Point | null>(null);
  const pending = useRef<ChatHighlight[]>([]);
  const wake = useRef(() => {});
  const latest = useRef<ChatSignalsSnapshot | undefined>(undefined);
  const load = useRef(loadAnchor);
  load.current = loadAnchor;
  const menuRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<(Point & { mark: SelectionMark }) | null>(null);
  const [visible, setVisible] = useState<VisibleMarks>(empty);

  useEffect(() => {
    if (!sessionId || !window.warpApi.updateChatSignals) return;
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const centered = new Map<string, number>();
    const exchange = async () => {
      if (busy || stopped || !transcript.current) return;
      clearTimeout(timer);
      busy = true;
      const highlight = pending.current[0];
      try {
        const response = await window.warpApi.updateChatSignals(sessionId, { pointer: pointerFor(transcript.current, pointer.current), highlight });
        if (stopped) return;
        const clockOffset = Date.now() - response.now;
        for (const item of [...response.pointers, ...response.highlights]) item.expiresAt += clockOffset;
        latest.current = response;
        if (highlight) pending.current.shift();
        failures = 0;
      } catch {
        failures += 1;
      } finally {
        busy = false;
        if (!stopped) {
          const delay = pending.current.length && !failures ? 0
            : failures ? Math.min(8000, 700 * 2 ** Math.min(failures, 4)) : document.hidden ? 2500 : 400;
          timer = setTimeout(exchange, delay);
        }
      }
    };
    wake.current = () => void exchange();
    wake.current();
    const clearPointer = () => {
      if (!pointer.current) return;
      pointer.current = null;
      wake.current();
    };
    const visibility = () => {
      if (document.hidden) clearPointer();
      else wake.current();
    };
    window.addEventListener('blur', clearPointer);
    document.addEventListener('visibilitychange', visibility);
    const paint = setInterval(() => {
      const el = transcript.current;
      const state = latest.current;
      if (!el || !state || document.hidden) return;
      const now = Date.now();
      const bounds = el.getBoundingClientRect();
      for (const [id, expiry] of centered) if (expiry <= now) centered.delete(id);
      const pointers = state.pointers.flatMap((item) => {
        if (item.expiresAt <= now || !item.anchor) return [];
        const anchor = findAnchor(el, item.anchor);
        if (!anchor) return [];
        const box = item.offset !== undefined
          ? highlightRange(anchor, { start: item.offset, end: item.offset + 1 })?.getBoundingClientRect()
          : anchor.getBoundingClientRect();
        if (!box) return [];
        const x = box.left + box.width * item.x;
        const y = box.top + box.height * item.y;
        if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return [];
        return [{ x, y, userId: item.userId, login: item.login }];
      });
      const highlights = state.highlights.flatMap((item) => {
        if (item.expiresAt <= now) return [];
        const id = `${item.userId}:${item.id}`;
        const anchor = findAnchor(el, item.anchor);
        if (!anchor) {
          load.current?.(item.anchor);
          return [];
        }
        const range = highlightRange(anchor, item);
        if (!range) return [];
        if (!centered.has(id)) {
          const box = anchor.getBoundingClientRect();
          const selection = range.getBoundingClientRect();
          const center = box.height > el.clientHeight ? selection.top + selection.height / 2 : box.top + box.height / 2;
          followOutput.current = false;
          el.scrollTo({ top: el.scrollTop + center - bounds.top - el.clientHeight / 2, behavior: 'smooth' });
          centered.set(id, now + 60_000);
        }
        const rects = Array.from(range.getClientRects()).flatMap((rect) => clippedRect(rect, bounds) ?? []);
        return [{ id, login: item.login, fading: item.expiresAt - now <= 800, rects }];
      });
      setVisible(pointers.length || highlights.length ? { pointers, highlights, bounds } : empty);
    }, 50);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(paint);
      window.removeEventListener('blur', clearPointer);
      document.removeEventListener('visibilitychange', visibility);
      const hadPointer = pointer.current !== null;
      pointer.current = null;
      latest.current = undefined;
      pending.current = [];
      wake.current = () => {};
      setVisible(empty);
      if (hadPointer) void window.warpApi.updateChatSignals(sessionId, { pointer: null }).catch(() => {});
    };
  }, [sessionId, transcript, followOutput]);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.focus({ preventScroll: true });
    const outside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenu(null);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(null); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!sessionId || event.pointerType === 'touch') return;
    pointer.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerLeave = () => {
    if (!pointer.current) return;
    pointer.current = null;
    wake.current();
  };
  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (!sessionId) return;
    const mark = selectedMark(event.currentTarget);
    if (!mark) return;
    event.preventDefault();
    setMenu({ x: Math.min(event.clientX, window.innerWidth - 145), y: Math.min(event.clientY, window.innerHeight - 40), mark });
  };
  const { bounds } = visible;
  const point = pointer.current;
  const hovered = point ? visible.highlights.find((mark) => mark.rects.some((rect) =>
    point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height)) : undefined;
  const overlays = sessionId && createPortal(
    <>
      {bounds && <div className="pointer-events-none fixed inset-0 z-30" style={{
        clipPath: `inset(${bounds.top}px ${window.innerWidth - bounds.right}px ${window.innerHeight - bounds.bottom}px ${bounds.left}px)`,
      }}>
      {visible.highlights.flatMap((mark) => mark.rects.map((rect, index) => (
        <span key={`${mark.id}:${index}`}
          className="fixed z-20 rounded-sm bg-amber-300/35 transition-opacity duration-[800ms]"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, opacity: mark.fading ? 0 : 1 }}
          aria-hidden="true" />
      )))}
      {visible.pointers.map((item) => (
        <div key={item.userId} className="pointer-events-none fixed z-30 flex items-start gap-0.5"
          style={{ left: item.x, top: item.y, color: pointerColors[item.userId % pointerColors.length] }} aria-hidden="true">
          <MousePointer2 size={15} fill="currentColor" className="drop-shadow-[0_1px_1px_black]" />
          <span className="mt-2 max-w-28 truncate rounded bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-medium">{item.login}</span>
        </div>
      ))}
      {hovered && point && (
        <span className="fixed z-40 max-w-48 truncate rounded bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100"
          style={{ left: Math.max(bounds.left, Math.min(bounds.right - 130, point.x + 10)),
            top: point.y + (point.y + 35 > bounds.bottom ? -25 : 12) }}>
          {isTr ? `Vurgulayan: ${hovered.login}` : `Highlighted by ${hovered.login}`}
        </span>
      )}
      </div>}
      {menu && (
        <button ref={menuRef} type="button" className="fixed z-[100] flex items-center gap-2 rounded-md border border-line bg-base-elevated px-3 py-2 text-[12px] text-zinc-100 shadow-lg hover:bg-zinc-700"
          style={{ left: menu.x, top: menu.y }} onPointerDown={(event) => event.preventDefault()} onClick={() => {
            pending.current.push({ ...menu.mark, id: crypto.randomUUID() });
            window.getSelection()?.removeAllRanges();
            setMenu(null);
            wake.current();
          }}>
          <Highlighter size={14} />{isTr ? 'Vurgula' : 'Highlight'}
        </button>
      )}
    </>, document.body,
  );
  return { onPointerMove, onPointerLeave, onContextMenu, overlays };
}
