import React from 'react';
import { Loader2, LogIn } from 'lucide-react';
import { useGitHubAuth } from '../hooks/useGitHubAuth.js';
import { useProfile } from '../profile.js';
import { useI18n } from '../i18n/index.js';
import { TeamAccountBadge } from '@vulgr/team-ui';
import { SettingsGlyph } from './WindowChrome.js';

/** The foot of both sidebars: your picture and name, opening Settings > Profile, and the Settings button beside them. */
export const SidebarUser: React.FC<{ onOpenProfile: () => void; onOpenSettings?: () => void }> = ({ onOpenProfile, onOpenSettings }) => {
  const { t, lang } = useI18n();
  const { state } = useGitHubAuth();
  const { profile, media } = useProfile();
  const user = state.status === 'signed-in' ? state.user : null;
  const avatar = profile.customAvatar && media.avatar ? media.avatar : user?.avatarUrl;
  const name = profile.displayName || user?.name || user?.login;
  const label = lang === 'tr' ? 'Profilini aç' : 'Open your profile';

  return (
    <div className="px-2 pb-2 flex-shrink-0 flex items-center gap-1">
      <button
        type="button"
        onClick={onOpenProfile}
        title={label}
        aria-label={label}
        className="group flex-1 min-w-0 h-9 flex items-center gap-2.5 pl-1.5 pr-2 rounded-lg text-left hover:bg-fg/[0.05] transition-colors"
      >
        <span className="w-6 h-6 flex-shrink-0 rounded-full overflow-hidden bg-fg/[0.08] flex items-center justify-center text-zinc-400">
          {avatar ? (
            <img src={avatar} alt="" draggable={false} className="w-full h-full object-cover" />
          ) : state.status === 'loading' || state.status === 'pending' ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <LogIn size={12} />
          )}
        </span>
        <span className="min-w-0 truncate text-[13px] text-zinc-300 group-hover:text-zinc-100 transition-colors">
          {name || (state.status === 'pending' ? t.profile.signingIn : t.profile.signIn)}
        </span>
        <TeamAccountBadge className="ml-auto flex-shrink-0" />
      </button>
      {onOpenSettings && (
        <button
          type="button"
          onClick={onOpenSettings}
          title={t.profile.settings}
          aria-label={t.profile.settings}
          className="w-8 h-8 flex-shrink-0 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors"
        >
          <SettingsGlyph />
        </button>
      )}
    </div>
  );
};
