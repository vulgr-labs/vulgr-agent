import React from 'react';
import type { WorkspaceTab } from '../types/warp.js';
import { useI18n } from '../i18n/index.js';
import { CHROME_ROW, DRAG } from './WindowChrome.js';

interface PaneToolbarProps {
  /** Missing while no terminal is open; the row stays as the window's top edge. */
  tab?: WorkspaceTab;
  /** Traffic lights and view switch, when the sidebar is closed. */
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
}

/** The terminal area's header and the window's top edge: the open terminal's name and the app tools. */
export const PaneToolbar: React.FC<PaneToolbarProps> = ({ tab, leading, trailing }) => {
  const { t } = useI18n();
  const panes = tab?.sessions.length ?? 0;

  return (
    <div className={`${CHROME_ROW} flex items-center justify-between gap-3 pr-3 border-b border-line bg-base-app select-none`} style={DRAG}>
      <div className={`flex items-center gap-3 min-w-0 ${leading ? '' : 'pl-3'}`}>
        {leading}
        {tab && (
          <div className="flex items-center gap-2 min-w-0 text-[13px]">
            <span className={`truncate font-medium ${tab.title ? 'text-zinc-200' : 'text-zinc-500'}`}>{tab.title || t.sidebar.untitled}</span>
            {panes > 1 && <span className="text-[11px] text-zinc-600 flex-shrink-0">{t.sidebar.panes(panes)}</span>}
          </div>
        )}
      </div>
      <div className="flex items-center flex-shrink-0">{trailing}</div>
    </div>
  );
};
