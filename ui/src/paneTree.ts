import type { PaneNode, TerminalSession, WorkspaceTab } from './types/warp.js';

/** Where a dragged pane or terminal lands on a pane: beside it on a side, or in its place. */
export type DropZone = 'left' | 'right' | 'top' | 'bottom' | 'center';
export type Side = Exclude<DropZone, 'center'>;

/** Drag-and-drop payloads: a whole terminal (tab), one pane of a terminal, or a terminal yet to be opened. */
export const TAB_DRAG_TYPE = 'application/x-vulgr-tab';
export const PANE_DRAG_TYPE = 'application/x-vulgr-pane';
export const NEW_DRAG_TYPE = 'application/x-vulgr-new-terminal';
export const isTerminalDrag = (types: readonly string[]) => [TAB_DRAG_TYPE, PANE_DRAG_TYPE, NEW_DRAG_TYPE].some((type) => types.includes(type));

/** The smallest share of a row or column a pane can be dragged down to, in percent. */
export const MIN_PANE_PCT = 8;

export const leaf = (id: string): PaneNode => ({ kind: 'leaf', id });

export const leafIds = (node: PaneNode): string[] => (node.kind === 'leaf' ? [node.id] : node.children.flatMap(leafIds));

/** A tab saved before trees: its sessions in one row or column. */
const legacyTree = (tab: WorkspaceTab): PaneNode | null => {
  const ids = tab.sessions.map((s) => s.id);
  if (ids.length === 0) return null;
  if (ids.length === 1) return leaf(ids[0]);
  const sizes = tab.paneSizes?.length === ids.length ? tab.paneSizes : ids.map(() => 100 / ids.length);
  return { kind: 'split', axis: tab.layout === 'split-v' ? 'y' : 'x', children: ids.map(leaf), sizes: [...sizes] };
};

/**
 * Tidies a tree: a split of one child becomes that child, a split inside a split of the same
 * direction is folded into it, and sizes always add up to 100.
 */
const tidy = (node: PaneNode): PaneNode => {
  if (node.kind === 'leaf') return node;
  const children: PaneNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, i) => {
    const c = tidy(child);
    const share = node.sizes[i] ?? 0;
    if (c.kind === 'split' && c.axis === node.axis) {
      const total = c.sizes.reduce((a, b) => a + b, 0) || 1;
      c.children.forEach((grand, j) => {
        children.push(grand);
        sizes.push((share * c.sizes[j]) / total);
      });
    } else {
      children.push(c);
      sizes.push(share);
    }
  });
  if (children.length === 1) return children[0];
  const total = sizes.reduce((a, b) => a + b, 0) || 1;
  return { kind: 'split', axis: node.axis, children, sizes: sizes.map((size) => (size / total) * 100) };
};

/** Drops a pane from the tree; null when it was the last one. */
export const removeLeaf = (node: PaneNode, id: string): PaneNode | null => {
  if (node.kind === 'leaf') return node.id === id ? null : node;
  const children: PaneNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, i) => {
    const next = removeLeaf(child, id);
    if (next) {
      children.push(next);
      sizes.push(node.sizes[i]);
    }
  });
  if (children.length === 0) return null;
  return tidy({ ...node, children, sizes });
};

/** The tab's pane tree, matched to its sessions: closed panes leave it, new ones join on the right. */
export const treeOf = (tab: WorkspaceTab): PaneNode | null => {
  const ids = new Set(tab.sessions.map((s) => s.id));
  let tree = tab.tree ?? legacyTree(tab);
  if (!tree) return null;
  for (const id of leafIds(tree)) if (!ids.has(id)) tree = tree && removeLeaf(tree, id);
  const present = new Set(tree ? leafIds(tree) : []);
  for (const id of ids) {
    if (present.has(id)) continue;
    tree = tree ? tidy({ kind: 'split', axis: 'x', children: [tree, leaf(id)], sizes: [70, 30] }) : leaf(id);
  }
  return tree ? tidy(tree) : null;
};

const axisOf = (side: Side) => (side === 'left' || side === 'right' ? 'x' : 'y');
const isBefore = (side: Side) => side === 'left' || side === 'top';

/** The share a pane gets when it joins along a whole side: the same as the panes already in that row or column. */
const edgeShare = (tree: PaneNode, side: Side) => 100 / ((tree.kind === 'split' && tree.axis === axisOf(side) ? tree.children.length : 1) + 1);

/**
 * Puts `node` beside the pane `targetId`, on the given side, where it takes half of that pane's
 * room. Without a target it goes along that whole side of the terminal.
 */
export const insertBeside = (tree: PaneNode, targetId: string | null, node: PaneNode, side: Side): PaneNode => {
  const axis = axisOf(side);
  const before = isBefore(side);
  if (targetId === null) {
    const share = edgeShare(tree, side);
    return tidy({ kind: 'split', axis, children: before ? [node, tree] : [tree, node], sizes: before ? [share, 100 - share] : [100 - share, share] });
  }
  const walk = (n: PaneNode): PaneNode => {
    if (n.kind === 'leaf') {
      if (n.id !== targetId) return n;
      return { kind: 'split', axis, children: before ? [node, n] : [n, node], sizes: [50, 50] };
    }
    return { ...n, children: n.children.map(walk) };
  };
  return tidy(walk(tree));
};

/** Two panes trade places. */
export const swapLeaves = (tree: PaneNode, a: string, b: string): PaneNode => {
  const walk = (n: PaneNode): PaneNode =>
    n.kind === 'leaf' ? (n.id === a ? leaf(b) : n.id === b ? leaf(a) : n) : { ...n, children: n.children.map(walk) };
  return walk(tree);
};

/** Moves a pane already in the tree next to another one (into its place, for 'center'), or along a whole side. */
export const movePane = (tree: PaneNode, id: string, targetId: string | null, zone: DropZone): PaneNode => {
  if (id === targetId) return tree;
  if (zone === 'center') return targetId === null ? tree : swapLeaves(tree, id, targetId);
  const rest = removeLeaf(tree, id);
  return rest ? insertBeside(rest, targetId, leaf(id), zone) : tree;
};

/** The tab with more panes: `node`, holding `sessions`, joins beside a pane or along a whole side. */
export const withPanes = (
  tab: WorkspaceTab,
  sessions: TerminalSession[],
  node: PaneNode,
  targetId: string | null,
  side: Side,
  activeSessionId = sessions[sessions.length - 1].id
): WorkspaceTab => {
  const tree = treeOf(tab);
  const all = [...tab.sessions, ...sessions];
  return {
    ...tab,
    sessions: all,
    tree: tree ? insertBeside(tree, targetId, node, side) : node,
    layout: all.length > 1 ? 'split-h' : 'single',
    paneSizes: undefined,
    activeSessionId,
  };
};

/** The tab without one of its panes. */
export const withoutPane = (tab: WorkspaceTab, id: string): WorkspaceTab => {
  const tree = treeOf(tab);
  const rest = tab.sessions.filter((s) => s.id !== id);
  return {
    ...tab,
    sessions: rest,
    tree: (tree && removeLeaf(tree, id)) || undefined,
    layout: rest.length > 1 ? 'split-h' : 'single',
    activeSessionId: tab.activeSessionId === id ? rest[0]?.id ?? '' : tab.activeSessionId,
  };
};

/** Changes the sizes of the split found by following `path` (child indexes) from the root. */
export const setSizesAt = (tree: PaneNode, path: number[], sizes: number[]): PaneNode => {
  if (path.length === 0) return tree.kind === 'split' ? { ...tree, sizes } : tree;
  if (tree.kind === 'leaf') return tree;
  const [head, ...rest] = path;
  return { ...tree, children: tree.children.map((child, i) => (i === head ? setSizesAt(child, rest, sizes) : child)) };
};

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PaneRect extends Rect {
  id: string;
}
export interface DividerRect {
  /** The split's place in the tree, and the boundary after child `index`. */
  path: number[];
  index: number;
  axis: 'x' | 'y';
  /** Where the line is (x for a row, y for a column) and what it spans, all as fractions of the grid. */
  at: number;
  from: number;
  to: number;
  /** The split's own extent along its axis, to turn a drag into a share. */
  extent: number;
  sizes: number[];
}

/** Every pane's box and every divider, as fractions of the whole grid. */
export const layoutTree = (tree: PaneNode): { panes: PaneRect[]; dividers: DividerRect[] } => {
  const panes: PaneRect[] = [];
  const dividers: DividerRect[] = [];
  const walk = (n: PaneNode, r: Rect, path: number[]) => {
    if (n.kind === 'leaf') {
      panes.push({ id: n.id, ...r });
      return;
    }
    const total = n.sizes.reduce((a, b) => a + b, 0) || 1;
    let offset = 0;
    n.children.forEach((child, i) => {
      const share = n.sizes[i] / total;
      const box: Rect =
        n.axis === 'x'
          ? { x: r.x + offset * r.w, y: r.y, w: share * r.w, h: r.h }
          : { x: r.x, y: r.y + offset * r.h, w: r.w, h: share * r.h };
      walk(child, box, [...path, i]);
      offset += share;
      if (i < n.children.length - 1) {
        dividers.push({
          path,
          index: i,
          axis: n.axis,
          at: n.axis === 'x' ? r.x + offset * r.w : r.y + offset * r.h,
          from: n.axis === 'x' ? r.y : r.x,
          to: n.axis === 'x' ? r.y + r.h : r.x + r.w,
          extent: n.axis === 'x' ? r.w : r.h,
          sizes: n.sizes.map((size) => (size / total) * 100),
        });
      }
    });
  };
  walk(tree, { x: 0, y: 0, w: 1, h: 1 }, []);
  return { panes, dividers };
};

/** The nearest side, from where the pointer is inside a box (0..1 each way). */
const sideAt = (px: number, py: number): Side => {
  const edge = Math.min(px, 1 - px, py, 1 - py);
  if (edge === px) return 'left';
  if (edge === 1 - px) return 'right';
  if (edge === py) return 'top';
  return 'bottom';
};

/** The drop zone under the pointer inside a pane; the middle counts only where panes can trade places. */
export const zoneAt = (px: number, py: number, swaps: boolean): DropZone =>
  swaps && Math.min(px, 1 - px, py, 1 - py) > 0.28 ? 'center' : sideAt(px, py);

/** The side of the whole terminal the pointer is right at (within `px` pixels of it), if any. */
export const edgeAt = (x: number, y: number, width: number, height: number, px = 22): Side | null =>
  Math.min(x, width - x, y, height - y) > px ? null
    : x <= px ? 'left' : width - x <= px ? 'right' : y <= px ? 'top' : 'bottom';

/** What a pane dropped along a whole side would fill, for the preview. */
export const edgeRect = (tree: PaneNode, side: Side): Rect => {
  const share = edgeShare(tree, side) / 100;
  return axisOf(side) === 'x'
    ? { x: side === 'left' ? 0 : 1 - share, y: 0, w: share, h: 1 }
    : { x: 0, y: side === 'top' ? 0 : 1 - share, w: 1, h: share };
};

/** The part of a pane a drop would fill, for the preview. */
export const zoneRect = (r: Rect, zone: DropZone): Rect => {
  switch (zone) {
    case 'left':
      return { ...r, w: r.w / 2 };
    case 'right':
      return { ...r, x: r.x + r.w / 2, w: r.w / 2 };
    case 'top':
      return { ...r, h: r.h / 2 };
    case 'bottom':
      return { ...r, y: r.y + r.h / 2, h: r.h / 2 };
    default:
      return r;
  }
};
