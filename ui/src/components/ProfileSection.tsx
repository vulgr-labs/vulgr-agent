import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, GitBranch, Loader2, LogOut } from 'lucide-react';
import { useProfile, loadActivity, cachedActivity, type Profile } from '../profile.js';
import { useGitHubAuth } from '../hooks/useGitHubAuth.js';
import { useI18n } from '../i18n/index.js';
import { ACCENTS } from '../backdrops.js';
import { ActivityGraph, type ActivityKind, type ActivitySummary } from './ActivityGraph.js';
import { BackdropPicker } from './BackdropPicker.js';
import { Switch } from './ui/switch.js';

const KINDS: Record<ActivityKind, { en: string; tr: string }> = {
  command: { en: 'Commands', tr: 'Komut' },
  agent: { en: 'Agent sessions', tr: 'Ajan oturumu' },
  chat: { en: 'Chat messages', tr: 'Sohbet mesajı' },
  commit: { en: 'Commits', tr: 'Commit' },
  edit: { en: 'File saves', tr: 'Dosya kaydı' },
};

const MEDIA_ERRORS: Record<string, { en: string; tr: string }> = {
  type: { en: 'Pick a PNG, JPG, WebP or GIF picture.', tr: 'PNG, JPG, WebP ya da GIF bir görsel seç.' },
  size: { en: 'That picture is over 12 MB.', tr: 'Bu görsel 12 MB’tan büyük.' },
  missing: { en: 'That file could not be read.', tr: 'Dosya okunamadı.' },
};

const QUIET = 'inline-flex items-center gap-1.5 text-[12.5px] text-zinc-500 hover:text-zinc-100 transition-colors';

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">{children}</h3>
);

const Line: React.FC<{ label: string; hint?: string; stacked?: boolean; children: React.ReactNode }> = ({ label, hint, stacked, children }) => (
  <div className={`py-3 ${stacked ? '' : 'flex items-center gap-6'}`}>
    <div className="min-w-0 flex-1">
      <div className="text-[13px] text-zinc-100">{label}</div>
      {hint && <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">{hint}</p>}
    </div>
    <div className={stacked ? 'mt-3' : 'w-[240px] flex-shrink-0'}>{children}</div>
  </div>
);

/**
 * The Profile section of Settings: who you are, what you've done in Vulgr, and how it's shown.
 * Every change saves itself, like the rest of Settings.
 */
export const ProfileSection: React.FC = () => {
  const { lang, t } = useI18n();
  const isTr = lang === 'tr';
  const { state, login, cancel, logout, openProfile } = useGitHubAuth();
  const { profile, media, save, pickMedia } = useProfile();
  const [summary, setSummary] = useState<ActivitySummary | null>(() => cachedActivity() as ActivitySummary | null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    void loadActivity().then((s) => live && s && setSummary(s as ActivitySummary));
    return () => {
      live = false;
    };
  }, []);

  const user = state.status === 'signed-in' ? state.user : null;
  const pending = state.status === 'pending' ? state : null;
  const name = profile.displayName || user?.name || user?.login || (isTr ? 'Vulgr kullanıcısı' : 'Vulgr user');
  const avatar = profile.customAvatar && media.avatar ? media.avatar : user?.avatarUrl;
  const yearTotal = summary ? Object.values(summary.totals).reduce((a, b) => a + b, 0) : 0;

  const pickAvatar = async () => {
    const res = await pickMedia('avatar');
    if (res === 'canceled') return;
    if (res !== 'ok') setMediaError(MEDIA_ERRORS[res]?.[isTr ? 'tr' : 'en'] ?? res);
    else {
      setMediaError(null);
      void save({ customAvatar: true });
    }
  };

  const copyCode = (code: string) => {
    void navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const stats = [
    { value: summary?.currentStreak ?? 0, label: isTr ? 'Günlük seri' : 'Day streak' },
    { value: summary?.longestStreak ?? 0, label: isTr ? 'En uzun seri' : 'Longest streak' },
    { value: summary?.activeDays ?? 0, label: isTr ? 'Aktif gün' : 'Active days' },
    { value: yearTotal, label: isTr ? 'Toplam etkinlik' : 'Total actions' },
  ];

  const avatarChoice = (selected: boolean) =>
    `h-8 px-3 rounded-lg text-[12.5px] transition-colors ${selected ? 'bg-fg/[0.12] text-zinc-100' : 'bg-fg/[0.04] text-zinc-400 hover:text-zinc-100 hover:bg-fg/[0.08]'}`;

  return (
    <div>
      {/* Who you are */}
      <div className="flex items-center gap-4">
        <span className="w-14 h-14 flex-shrink-0 rounded-full overflow-hidden bg-fg/[0.08] flex items-center justify-center text-[20px] font-medium text-zinc-300">
          {avatar ? <img src={avatar} alt="" draggable={false} className="w-full h-full object-cover" /> : name.trim()[0]?.toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[18px] font-medium tracking-[-0.01em] text-zinc-100 truncate">{name}</h2>
          {user ? (
            <button type="button" onClick={() => openProfile(user.htmlUrl)} className={`${QUIET} mt-0.5`}>
              @{user.login} <ExternalLink size={11} />
            </button>
          ) : (
            <p className="mt-0.5 text-[12.5px] text-zinc-500">{isTr ? 'Yerel profil' : 'Local profile'}</p>
          )}
        </div>
        {user ? (
          <button type="button" onClick={logout} className={`${QUIET} hover:!text-red-300`}>
            <LogOut size={13} /> {isTr ? 'Çıkış yap' : 'Sign out'}
          </button>
        ) : (
          !pending && (
            <button
              type="button"
              onClick={() => void login()}
              disabled={state.status === 'loading'}
              className="h-8 flex items-center gap-2 px-3 rounded-lg bg-zinc-100 text-zinc-900 text-[12.5px] font-medium hover:bg-zinc-200 transition-colors disabled:opacity-50"
            >
              <GitBranch size={13} /> {isTr ? 'GitHub ile bağlan' : 'Connect GitHub'}
            </button>
          )
        )}
      </div>

      {state.status === 'signed-out' && state.error && <p className="mt-3 text-[12.5px] text-red-400">{t.profile.errors[state.error] ?? state.error}</p>}

      {pending && (
        <div className="mt-5 py-4 border-y border-line">
          <p className="text-[12.5px] text-zinc-400">{t.profile.enterCode}</p>
          <div className="mt-2 font-mono text-[22px] tracking-[0.12em] text-zinc-100 select-text">{pending.userCode}</div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="flex items-center gap-1.5 text-[12.5px] text-zinc-500">
              <Loader2 size={13} className="animate-spin" /> {t.profile.waiting}
            </span>
            <button type="button" onClick={() => copyCode(pending.userCode)} className={QUIET}>
              {copied ? <Check size={13} /> : <Copy size={13} />} {t.profile.copyCode}
            </button>
            <button type="button" onClick={() => openProfile(pending.verificationUri)} className={QUIET}>
              <ExternalLink size={13} /> {t.profile.openPage}
            </button>
            <button type="button" onClick={cancel} className={QUIET}>
              {t.common.cancel}
            </button>
          </div>
        </div>
      )}

      {/* What you've done */}
      {profile.showActivity && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <Heading>{isTr ? 'Aktivite' : 'Activity'}</Heading>
            <span className="text-[11.5px] text-zinc-600">{isTr ? 'Son 12 ay' : 'Last 12 months'}</span>
          </div>
          <div className="mt-3 grid grid-cols-4 border-y border-line py-4">
            {stats.map((stat) => (
              <div key={stat.label}>
                <div className="text-[20px] font-medium tabular-nums text-zinc-100">{stat.value.toLocaleString()}</div>
                <div className="mt-0.5 text-[12px] text-zinc-500">{stat.label}</div>
              </div>
            ))}
          </div>
          <div className="mt-5">
            <ActivityGraph summary={summary} accent={profile.accent} isTr={isTr} />
          </div>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1.5 text-[12px] text-zinc-500">
            {(Object.keys(KINDS) as ActivityKind[]).map((k) => (
              <span key={k}>
                {isTr ? KINDS[k].tr : KINDS[k].en} <span className="tabular-nums text-zinc-300">{(summary?.totals[k] ?? 0).toLocaleString()}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {/* How it's shown */}
      <section className="mt-8">
        <Heading>{isTr ? 'Düzenle' : 'Edit'}</Heading>
        <div className="mt-1.5 divide-y divide-line border-t border-line">
          <Line label={isTr ? 'Görünen ad' : 'Display name'}>
            <DraftInput value={profile.displayName} max={48} onCommit={(v) => save({ displayName: v })} placeholder={user?.name || user?.login || (isTr ? 'Adın' : 'Your name')} />
          </Line>
          <Line label={isTr ? 'Durum' : 'Status'}>
            <div className="flex gap-1.5">
              <div className="w-11 flex-shrink-0">
                <DraftInput value={profile.statusEmoji} max={4} onCommit={(v) => save({ statusEmoji: v })} placeholder="🔥" className="text-center" />
              </div>
              <div className="flex-1 min-w-0">
                <DraftInput
                  value={profile.statusText}
                  max={80}
                  onCommit={(v) => save({ statusText: v })}
                  placeholder={isTr ? 'Ne üzerinde çalışıyorsun?' : 'What are you working on?'}
                />
              </div>
            </div>
          </Line>
          <Line label={isTr ? 'Hakkında' : 'About'} hint={`${profile.bio.length}/280`} stacked>
            <DraftInput multiline value={profile.bio} max={280} onCommit={(v) => save({ bio: v })} placeholder={isTr ? 'Kendinden birkaç cümle…' : 'A few words about you…'} />
          </Line>
          <Line label="Avatar" hint={mediaError ?? undefined}>
            <div className="flex items-center justify-end gap-1.5">
              <button type="button" onClick={() => save({ customAvatar: false })} className={avatarChoice(!profile.customAvatar)}>
                GitHub
              </button>
              <button
                type="button"
                onClick={() => (media.avatar && !profile.customAvatar ? save({ customAvatar: true }) : void pickAvatar())}
                className={avatarChoice(profile.customAvatar)}
              >
                {profile.customAvatar && media.avatar ? (isTr ? 'Görseli değiştir' : 'Change picture') : isTr ? 'Kendi görselim' : 'My own picture'}
              </button>
            </div>
          </Line>
          <Line label={isTr ? 'Aktivite rengi' : 'Activity color'}>
            <div className="flex items-center justify-end gap-2">
              {ACCENTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => save({ accent: c })}
                  aria-label={c}
                  aria-pressed={c === profile.accent}
                  className="w-5 h-5 rounded-full"
                  style={{ background: c, boxShadow: c === profile.accent ? `0 0 0 2px var(--base-app), 0 0 0 3px ${c}` : undefined }}
                />
              ))}
            </div>
          </Line>
          <Line
            label={isTr ? 'Aktiviteyi göster' : 'Show activity'}
            hint={isTr ? 'Yalnızca sayılar tutulur ve bu bilgisayarda kalır.' : 'Only counts are kept, and they stay on this computer.'}
          >
            <div className="flex justify-end">
              <Switch checked={profile.showActivity} onCheckedChange={(v: boolean) => save({ showActivity: v })} />
            </div>
          </Line>
        </div>
      </section>
    </div>
  );
};

type MediaMap = Record<'avatar' | 'banner' | 'wallpaper' | 'sidebar', string | null>;

/** Where a backdrop goes: the AI chat area or the sidebars, each with its own picture and dim. */
const BACKDROP_TARGETS = {
  chat: { choice: 'wallpaper', dim: 'wallpaperDim', media: 'wallpaper' },
  sidebar: { choice: 'sidebarBackdrop', dim: 'sidebarDim', media: 'sidebar' },
} as const;

/** Backdrop picker with its dim (and, for a chat picture, blur) slider. Used in the Themes section. */
export const BackdropControls: React.FC<{
  target: 'chat' | 'sidebar';
  profile: Profile;
  save: (changes: Partial<Profile>) => Promise<void>;
  media: MediaMap;
  pick: (kind: 'wallpaper' | 'sidebar', then?: Partial<Profile>) => Promise<void>;
  clearMedia: (kind: 'wallpaper' | 'sidebar') => Promise<void>;
  isTr: boolean;
}> = ({ target, profile, save, media, pick, clearMedia, isTr }) => {
  const keys = BACKDROP_TARGETS[target];
  const choice = profile[keys.choice];
  return (
    <div className="space-y-4">
      <BackdropPicker
        allowNone
        value={choice}
        image={media[keys.media]}
        onChange={(id) => save({ [keys.choice]: id })}
        onUpload={() => pick(keys.media, { [keys.choice]: 'image' })}
        onRemoveImage={() => {
          void clearMedia(keys.media);
          if (choice === 'image') void save({ [keys.choice]: 'none' });
        }}
        accent={profile.accent}
        isTr={isTr}
      />
      {choice !== 'none' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Slider
            label={isTr ? 'Karartma' : 'Dim'}
            value={profile[keys.dim]}
            min={0.3}
            max={0.97}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            accent={profile.accent}
            onChange={(v) => save({ [keys.dim]: v })}
          />
          {target === 'chat' && choice === 'image' && (
            <Slider
              label={isTr ? 'Bulanıklık' : 'Blur'}
              value={profile.wallpaperBlur}
              min={0}
              max={30}
              step={1}
              format={(v) => `${v}px`}
              accent={profile.accent}
              onChange={(v) => save({ wallpaperBlur: v })}
            />
          )}
        </div>
      )}
    </div>
  );
};

/** A text field that saves when you stop typing or leave it. */
const DraftInput: React.FC<{
  value: string;
  max: number;
  onCommit: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  className?: string;
}> = ({ value, max, onCommit, placeholder, multiline, className = '' }) => {
  const [draft, setDraft] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Text still waiting to be saved when the field goes away (Escape, closing the sheet) is saved then.
  const unsaved = useRef<string | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(() => setDraft(value), [value]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (unsaved.current !== null) commitRef.current(unsaved.current);
    },
    []
  );
  const change = (v: string) => {
    const next = v.slice(0, max);
    setDraft(next);
    unsaved.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      unsaved.current = null;
      onCommit(next);
    }, 450);
  };
  const flush = () => {
    clearTimeout(timer.current);
    unsaved.current = null;
    if (draft !== value) onCommit(draft);
  };
  const cls = `w-full rounded-lg bg-fg/[0.05] px-2.5 text-[13px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:bg-fg/[0.08] transition-colors select-text ${className}`;
  return multiline ? (
    <textarea value={draft} onChange={(e) => change(e.target.value)} onBlur={flush} placeholder={placeholder} rows={3} className={`${cls} py-2 resize-none leading-relaxed`} />
  ) : (
    <input value={draft} onChange={(e) => change(e.target.value)} onBlur={flush} placeholder={placeholder} className={`${cls} h-8`} />
  );
};

const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  accent: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, format, accent, onChange }) => {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="block">
      <span className="flex justify-between mb-1.5 text-[11.5px] text-zinc-500">
        {label}
        <span className="tabular-nums text-zinc-400">{format(v)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        onChange={(e) => {
          const next = Number(e.target.value);
          setV(next);
          onChange(next);
        }}
        className="w-full"
        style={{ accentColor: accent }}
      />
    </label>
  );
};
