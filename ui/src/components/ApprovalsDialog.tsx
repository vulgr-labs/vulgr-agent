import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button.js';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog.js';
import { PageEmpty, PageRow } from './PageParts.js';

export interface PendingApproval {
  requestId: string;
  agent: string;
  tool: string;
  description: string;
  at: number;
}

/** Approvals waiting on the user, kept live for the sidebar row and the dialog. */
export function useApprovals() {
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  useEffect(() => {
    const api = window.warpApi;
    if (!api?.listApprovals) return;
    let active = true;
    void api.listApprovals().then((list: PendingApproval[]) => { if (active) setApprovals(list); });
    const off = api.onApprovalsChanged((list: PendingApproval[]) => setApprovals(list));
    return () => { active = false; off(); };
  }, []);
  return approvals;
}

const time = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });

function ApprovalRow({ approval, tr }: { approval: PendingApproval; tr: boolean }) {
  const [busy, setBusy] = useState(false);
  const answer = (allow: boolean) => {
    setBusy(true);
    void window.warpApi.answerApproval(approval.requestId, allow);
  };
  return (
    <PageRow
      label={<><span className="capitalize">{approval.agent}</span> <span className="text-zinc-500">·</span> <span className="font-mono text-[12px]">{approval.tool || (tr ? 'araç' : 'tool')}</span></>}
      hint={approval.description
        ? <span className="line-clamp-3 whitespace-pre-wrap break-words font-mono text-[11.5px] text-zinc-400">{approval.description}</span>
        : time(approval.at)}
    >
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => answer(false)}>{tr ? 'Reddet' : 'Deny'}</Button>
      <Button type="button" size="sm" disabled={busy} onClick={() => answer(true)}>{tr ? 'İzin ver' : 'Allow'}</Button>
    </PageRow>
  );
}

/** What agents are waiting to be allowed to do, opened from the sidebar row that shows up while there is something. */
export function ApprovalsDialog({ open, onOpenChange, approvals, tr }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  approvals: PendingApproval[];
  tr: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden border border-line bg-base-app p-0 sm:max-w-[520px]">
        <div className="px-6 pb-3 pt-5">
          <DialogTitle className="text-[15px] font-medium text-zinc-100">{tr ? 'Seni bekleyenler' : 'Needs you'}</DialogTitle>
          <DialogDescription className="mt-1 text-[12px] text-zinc-500">{tr ? 'Ajanlar bu araçları kullanmak için izin istiyor.' : 'Agents are asking to use these tools.'}</DialogDescription>
        </div>
        <div className="max-h-[60vh] divide-y divide-line overflow-y-auto border-t border-line px-6">
          {approvals.map((approval) => <ApprovalRow key={approval.requestId} approval={approval} tr={tr} />)}
          {!approvals.length && <PageEmpty>{tr ? 'Şu an seni bekleyen bir şey yok.' : 'Nothing is waiting on you.'}</PageEmpty>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
