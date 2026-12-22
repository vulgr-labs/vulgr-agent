import React, { useEffect, useState } from 'react';
import { Folder } from 'lucide-react';
import { BranchMenu } from './BranchMenu.js';
import { UpdateButton } from './UpdateButton.js';
import { dismissNotesReminder, openWhatsNew, showNotesReminder, OPEN_WHATS_NEW_EVENT } from '../whatsNew.js';
import { useI18n } from '../i18n/index.js';

/** The last two folders of a path: ~/Developer/vulgr -> Developer/vulgr. */
export const shortPath = (p: string) =>
  (p || '').replace(/\\/g, '/').split('/').filter(Boolean).slice(-2).join('/');

/** The foot of both sidebars: the branch (or the folder outside a git repo), news and updates. The branch opens its menu (switch, pull request). */
export const WorkspaceCard: React.FC<{
  cwd: string;
  branch: string | null;
  isDirty: boolean;
  /** The sidebar's width, so the branch menu spans the card. */
  sidebarWidth: number;
  onBranchSwitched?: () => void;
  onOpenPullRequest?: () => void;
  sandboxCount?: number;
  onOpenSandbox?: () => void;
}> = ({ cwd, branch, isDirty, sidebarWidth, onBranchSwitched, onOpenPullRequest, sandboxCount = 0, onOpenSandbox }) => {
  const { t, lang } = useI18n();
  const PAD = 8;
  // For a week after an update, a dot reopens the release notes (in case they were closed by accident).
  const [notesReminder, setNotesReminder] = useState(() => showNotesReminder(__APP_VERSION__));
  useEffect(() => {
    const recheck = () => setNotesReminder(showNotesReminder(__APP_VERSION__));
    window.addEventListener(OPEN_WHATS_NEW_EVENT, recheck);
    return () => window.removeEventListener(OPEN_WHATS_NEW_EVENT, recheck);
  }, []);
  return (
    <div className="relative px-2 flex-shrink-0">
      <div className="relative flex items-center gap-2 h-8 pl-1 pr-1 text-[12px] text-zinc-400">
        {branch ? (
          <BranchMenu
            cwd={cwd || undefined}
            branch={branch}
            isDirty={isDirty}
            title={isDirty ? t.workspace.branchDirty(branch) : t.workspace.branchClean(branch)}
            onSwitched={() => onBranchSwitched?.()}
            onOpenPullRequest={onOpenPullRequest}
            inline={{ menuWidth: sidebarWidth - PAD * 2 }}
          />
        ) : (
          <span className="flex items-center gap-2 pl-1.5 min-w-0" title={cwd}>
            <Folder size={13} className="flex-shrink-0 text-zinc-500" aria-hidden />
            <span className="truncate">{shortPath(cwd) || (lang === 'tr' ? 'Klasör seçilmedi' : 'No folder')}</span>
          </span>
        )}
        {sandboxCount > 0 && onOpenSandbox && (
          <button
            type="button"
            onClick={onOpenSandbox}
            title={t.workspace.sandboxesHint}
            className="ml-auto flex items-center gap-1.5 h-6 px-1.5 rounded-md text-zinc-400 hover:text-zinc-200 hover:bg-fg/[0.06]"
          >
            <span className="w-1 h-1 rounded-full bg-emerald-400" />
            {sandboxCount}
          </button>
        )}
        <span className={`flex items-center ${sandboxCount > 0 && onOpenSandbox ? '' : 'ml-auto'}`}>
          {notesReminder && (
            <button
              type="button"
              onClick={() => {
                dismissNotesReminder(__APP_VERSION__);
                setNotesReminder(false);
                openWhatsNew();
              }}
              className="w-7 h-7 flex items-center justify-center"
              title={`v${__APP_VERSION__} · ${lang === 'tr' ? 'Neler yeni' : "What's new"}`}
              aria-label={lang === 'tr' ? 'Neler yeni' : "What's new"}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-signal" />
            </button>
          )}
          <UpdateButton />
        </span>
      </div>
    </div>
  );
};
