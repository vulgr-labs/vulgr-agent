/** A folder inside one of the app's worktrees: `<project>/.vulgr-worktrees/<name>/…`. */
const IN_WORKTREE = /[\\/]\.(?:vulgr|warp)-worktrees[\\/]([^\\/]+).*$/;

/** The project a path belongs to: for a folder in a worktree, the project it is a copy of. */
export const projectOf = (path: string): string => path.replace(IN_WORKTREE, '');

/** The worktree a path is in, by name; undefined for the project's own folder. */
export const worktreeName = (path: string): string | undefined => IN_WORKTREE.exec(path)?.[1];

export const isInside = (path: string, dir: string): boolean =>
  path === dir || path.startsWith(`${dir}/`) || path.startsWith(`${dir}\\`);

/** A short, readable name for a new worktree and its branch, from what it is for. */
export function worktreeId(text: string): string {
  const words = text
    .replace(/[ıİ]/g, 'i')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 28)
    .replace(/^-+|-+$/g, '');
  return `${words || 'chat'}-${Math.random().toString(36).slice(2, 6)}`;
}

/** The name of a chat continued from another: the same, with the next free number. */
export function continuedTitle(title: string, taken: string[]): string {
  const base = title.replace(/ \(\d+\)$/, '');
  let n = 2;
  while (taken.includes(`${base} (${n})`)) n += 1;
  return `${base} (${n})`;
}
