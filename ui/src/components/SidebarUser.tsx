import React, { useEffect, useState } from 'react';
import { ChevronDown, Loader2, LogIn, Megaphone, UserRound } from 'lucide-react';
import { useGitHubAuth } from '../hooks/useGitHubAuth.js';
import { useProfile } from '../profile.js';
import { useI18n } from '../i18n/index.js';
import { TeamAccountBadge } from '@vulgr/team-ui';
import { dismissNotesReminder, openWhatsNew, showNotesReminder, OPEN_WHATS_NEW_EVENT } from '../whatsNew.js';
import { PlanLimits } from './PlanLimits.js';
import { useRowMenu } from './SidebarParts.js';
import { UpdateButton } from './UpdateButton.js';
import { SettingsGlyph } from './WindowChrome.js';

/** The foot of both sidebars, in one row: your picture and name, opening a menu (profile, settings, news), an update when there is one, and what is left of each agent's plan. */
export const SidebarUser: React.FC<{ onOpenProfile: () => void; onOpenSettings?: () => void }> = ({ onOpenProfile, onOpenSettings }) => {
  const { t, lang } = useI18n();
  const tr = lang === 'tr';
  const { state } = useGitHubAuth();
  const { profile, media } = useProfile();
  const user = state.status === 'signed-in' ? state.user : null;
  const avatar = profile.customAvatar && media.avatar ? media.avatar : user?.avatarUrl;
  const name = profile.displayName || user?.name || user?.login;
  // For a week after an update, a dot leads to the release notes (in case they were closed by accident).
  const [notesReminder, setNotesReminder] = useState(() => showNotesReminder(__APP_VERSION__));
  useEffect(() => {
    const recheck = () => setNotesReminder(showNotesReminder(__APP_VERSION__));
    window.addEventListener(OPEN_WHATS_NEW_EVENT, recheck);
    return () => window.removeEventListener(OPEN_WHATS_NEW_EVENT, recheck);
  }, []);
  const menu = useRowMenu([
    [
      { icon: user || name ? <UserRound size={13} /> : <LogIn size={13} />, label: name ? (tr ? 'Profil' : 'Profile') : t.profile.signIn, run: onOpenProfile },
      ...(onOpenSettings ? [{ icon: <SettingsGlyph />, label: t.profile.settings.replace(/\s*[(（].*$/, ''), run: onOpenSettings }] : []),
    ],
    [{
      icon: <Megaphone size={13} />,
      label: tr ? 'Yenilikler' : "What's new",
      mark: notesReminder,
      run: () => {
        dismissNotesReminder(__APP_VERSION__);
        setNotesReminder(false);
        openWhatsNew();
      },
    }],
  ]);

  return (
    <div className="relative px-2 py-1.5 flex-shrink-0 flex items-center gap-0.5 border-t border-line">
      <button
        type="button"
        onClick={menu.toggle}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        className={`flex-1 min-w-0 h-10 flex items-center gap-2.5 pl-1.5 pr-2 rounded-[10px] text-left transition-colors ${menu.open ? 'bg-fg/[0.06]' : 'hover:bg-fg/[0.05]'}`}
      >
        <span className="w-[22px] h-[22px] flex-shrink-0 rounded-full overflow-hidden bg-fg/[0.08] flex items-center justify-center text-zinc-400">
          {avatar ? (
            <img src={avatar} alt="" draggable={false} className="w-full h-full object-cover" />
          ) : state.status === 'loading' || state.status === 'pending' ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <UserRound size={12} />
          )}
        </span>
        <span className="min-w-0 truncate text-[14px] text-zinc-100">
          {name || (state.status === 'pending' ? t.profile.signingIn : t.profile.signIn)}
        </span>
        <TeamAccountBadge className="flex-shrink-0" />
        <span className="ml-auto flex flex-shrink-0 items-center gap-2 text-zinc-500">
          {notesReminder && <span className="w-1.5 h-1.5 rounded-full bg-signal" title={`v${__APP_VERSION__} · ${tr ? 'Neler yeni' : "What's new"}`} />}
          <ChevronDown size={14} />
        </span>
      </button>
      <UpdateButton />
      <PlanLimits tr={tr} />
      {menu.popup}
    </div>
  );
};
