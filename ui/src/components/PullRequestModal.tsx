import React, { useEffect, useState } from 'react';
import { ExternalLink, GitPullRequest, GitPullRequestArrow, Sparkles, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent } from '@/components/ui/dialog.js';
import { Spinner } from '@/components/ui/spinner.js';
import { closeOnlyOnRequest } from './FlowParts.js';
import { BranchChip, LANE_COLORS, laneStyle } from './GitParts.js';
import { ToolButton, ToolHeader, toolField } from './ToolParts.js';
import { useI18n } from '../i18n/index.js';

interface PrInfo {
  branch: string | null;
  base: string | null;
  github: { owner: string; repo: string } | null;
  commits: number;
  ghReady: boolean;
}

const LABEL = 'mb-1.5 block text-[12px] text-zinc-400';

/**
 * Opens a pull request for the current branch: title and description by hand
 * or written by an AI agent from the branch's commits and diff, then created
 * with gh, or on GitHub's pre-filled page in the browser.
 */
export const PullRequestModal: React.FC<{ isOpen: boolean; onClose: () => void; cwd?: string }> = ({ isOpen, onClose, cwd }) => {
  const { t } = useI18n();
  const p = t.pr;
  const c = t.commit;
  const [info, setInfo] = useState<PrInfo | null>(null);
  const [base, setBase] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [writing, setWriting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [aiNote, setAiNote] = useState('');
  const [prUrl, setPrUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setInfo(null);
    setPrUrl(null);
    window.warpApi
      ?.pullRequestInfo?.(cwd)
      .then((i: PrInfo) => {
        setInfo(i);
        setBase((b) => b || i.base || 'main');
      })
      .catch(() => setInfo({ branch: null, base: null, github: null, commits: 0, ghReady: false }));
  }, [isOpen, cwd]);

  const problem = !info
    ? null
    : !info.github && !info.ghReady
      ? p.notGitHub
      : !info.branch || info.branch === base
        ? p.onBase(base)
        : info.commits === 0 && info.base === base
          ? p.noCommits(base)
          : null;

  const write = async () => {
    setWriting(true);
    setAiNote('');
    try {
      const res = await window.warpApi?.suggestPullRequest?.({ base, cwd });
      if (res?.title) {
        setTitle(res.title);
        setBody(res.body ?? '');
        setAiNote(c.aiWrote(res.agent ?? 'AI'));
      } else if (res?.error === 'no-changes') toast.info(p.noCommits(base));
      else if (res?.error === 'no-agent') toast.error(c.aiNoAgent);
      else toast.error(c.aiFailed(res?.detail ?? ''));
    } finally {
      setWriting(false);
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      const res = await window.warpApi?.createPullRequest?.({ base, title: title.trim(), body, cwd });
      if (!res?.url) {
        toast.error(p.failed(res?.error ?? ''));
        return;
      }
      if (res.viaBrowser) {
        toast.success(p.openedBrowser);
        onClose();
      } else {
        toast.success(p.created);
        setPrUrl(res.url);
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={closeOnlyOnRequest(onClose)}>
      <DialogContent showCloseButton={false} className="flex max-h-[84vh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 text-[13px] sm:max-w-[620px]">
        <ToolHeader
          icon={<GitPullRequestArrow />}
          title={p.title}
          detail={info?.github ? `${info.github.owner}/${info.github.repo}` : ' '}
          closeLabel={t.common.close}
        />
        <div className="min-h-0 space-y-4 overflow-y-auto border-t border-fg/[0.08] px-4 py-4">
          {!info ? (
            <div className="flex justify-center py-10">
              <Spinner />
            </div>
          ) : (
            <>
              {/* The branch on its way into the base, as in the repository window */}
              <div className="flex items-center gap-3 rounded-[10px] bg-fg/[0.03] px-3 py-2.5" style={laneStyle(LANE_COLORS[0])}>
                <BranchChip name={info.branch ?? '–'} color={LANE_COLORS[0]} icon />
                <span className="flex min-w-16 flex-1 items-center text-[color:var(--lane)]" aria-hidden>
                  <span className="size-[9px] flex-shrink-0 rounded-full border-2 border-current" />
                  <span className="h-0 flex-1 border-t-2 border-dashed border-current opacity-60" />
                  {info.commits > 0 && <span className="flex-shrink-0 px-2 text-[12px] tabular-nums text-zinc-400">{p.commits(info.commits)}</span>}
                  <span className="h-0 flex-1 border-t-2 border-dashed border-current opacity-60" />
                  <span className="size-[9px] flex-shrink-0 rounded-full bg-current" />
                </span>
                <label className="flex flex-shrink-0 items-center gap-2 text-[12px] text-zinc-400" htmlFor="pr-base">
                  {p.base}
                  <input id="pr-base" value={base} spellCheck={false} disabled={!!prUrl} onChange={(e) => setBase(e.target.value.trim())} className={`${toolField} !h-[28px] !w-32`} />
                </label>
              </div>
              {prUrl ? (
                <div className="flex items-center gap-3 rounded-[10px] bg-emerald-500/[0.09] px-3 py-2.5">
                  <GitPullRequest size={15} className="flex-shrink-0 text-emerald-400 light:text-emerald-700" />
                  <p className="min-w-0 flex-1 truncate text-zinc-100" title={prUrl}>{prUrl}</p>
                  <ToolButton onClick={() => window.open(prUrl, '_blank')} title={p.openLink}>
                    <ExternalLink />
                    GitHub
                  </ToolButton>
                </div>
              ) : (
                <>
                  {problem && (
                    <p className="flex items-center gap-2.5 rounded-[10px] bg-amber-500/[0.09] px-3 py-2.5 text-zinc-200" role="status">
                      <TriangleAlert size={15} className="flex-shrink-0 text-amber-400 light:text-amber-700" aria-hidden />
                      {problem}
                    </p>
                  )}
                  <div>
                    <label className={LABEL} htmlFor="pr-title">{p.titleLabel}</label>
                    <input id="pr-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={writing} className={`${toolField} disabled:opacity-60`} />
                  </div>
                  <div>
                    <label className={LABEL} htmlFor="pr-body">{p.bodyLabel}</label>
                    <textarea
                      id="pr-body"
                      value={body}
                      rows={9}
                      onChange={(e) => setBody(e.target.value)}
                      disabled={writing}
                      className={`${toolField} !h-auto resize-y py-2 leading-relaxed disabled:opacity-60`}
                    />
                    {aiNote && <p className="mt-1.5 text-[12px] text-zinc-500">{aiNote}</p>}
                  </div>
                </>
              )}
            </>
          )}
        </div>
        {!prUrl && info && (
          <div className="flex flex-shrink-0 items-center gap-3 border-t border-fg/[0.08] px-4 py-3">
            <ToolButton variant="ghost" className="-ml-1.5" disabled={writing || creating || !!problem} onClick={() => void write()}>
              {writing ? <Spinner /> : <Sparkles />}
              {writing ? c.aiWriting : p.aiWrite}
            </ToolButton>
            <p className="min-w-0 flex-1 text-right text-[12px] leading-snug text-zinc-500">{info.ghReady ? p.viaGh : p.viaBrowser}</p>
            <ToolButton variant="default" className="flex-shrink-0" disabled={!title.trim() || writing || creating || !!problem} onClick={() => void create()}>
              {creating ? <Spinner /> : <GitPullRequest />}
              {p.create}
            </ToolButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
