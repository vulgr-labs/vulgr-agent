import { toast } from 'sonner';
import { worktreeId } from './worktree.js';

/** Makes a worktree for work in `cwd`, named after it. In a large repository this takes a while, so a notice shows meanwhile. */
export async function createWorktree(cwd: string, name: string, isTr: boolean): Promise<{ folder: string; worktreePath: string; branchName: string }> {
  const notice = toast.loading(isTr ? 'Worktree hazırlanıyor…' : 'Preparing the worktree…');
  try {
    return await window.warpApi.createSandbox({ cwd, runId: worktreeId(name) });
  } finally {
    toast.dismiss(notice);
  }
}
