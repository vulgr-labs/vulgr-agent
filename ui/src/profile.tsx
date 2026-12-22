import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type MediaKind = 'avatar' | 'banner' | 'wallpaper' | 'sidebar';

/** Mirrors src/engine/profile.ts; the main process validates everything saved. */
export interface Profile {
  displayName: string;
  bio: string;
  statusEmoji: string;
  statusText: string;
  accent: string;
  banner: string;
  customAvatar: boolean;
  showActivity: boolean;
  wallpaper: string;
  wallpaperDim: number;
  wallpaperBlur: number;
  sidebarBackdrop: string;
  sidebarDim: number;
}

export const DEFAULT_PROFILE: Profile = {
  displayName: '',
  bio: '',
  statusEmoji: '',
  statusText: '',
  accent: '#ff7a45',
  banner: 'ember',
  customAvatar: false,
  showActivity: true,
  wallpaper: 'none',
  wallpaperDim: 0.78,
  wallpaperBlur: 0,
  sidebarBackdrop: 'none',
  sidebarDim: 0.85,
};

interface ProfileContextValue {
  profile: Profile;
  /** Picked pictures as data URLs (null when none). */
  media: Record<MediaKind, string | null>;
  save: (changes: Partial<Profile>) => Promise<void>;
  /** Opens a file picker: 'ok', 'canceled', or why the picture was refused ('type' | 'size' | 'missing'). */
  pickMedia: (kind: MediaKind) => Promise<string>;
  clearMedia: (kind: MediaKind) => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

/**
 * Pictures arrive as data URLs; they're turned into blob URLs once so every <img> and CSS
 * background gets a short URL to an already decoded picture instead of megabytes of base64.
 */
async function toBlobUrl(dataUrl: string | null | undefined): Promise<string | null> {
  if (!dataUrl) return null;
  // Decoded by hand: fetch() of a data: URL is blocked by the page's connect-src policy.
  const match = /^data:([^;,]+);base64,(.*)$/.exec(dataUrl);
  if (!match) return dataUrl;
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: match[1] }));
  } catch {
    return dataUrl;
  }
}

// The last activity summary, so the profile opens with real numbers and refreshes behind them.
let activityCache: unknown = null;
let activityLoading: Promise<unknown> | null = null;
export function loadActivity(): Promise<unknown> {
  activityLoading ??= Promise.resolve(window.warpApi?.getActivity?.())
    .then((s) => (activityCache = s ?? activityCache))
    .catch(() => activityCache)
    .finally(() => {
      activityLoading = null;
    });
  return activityLoading;
}
export const cachedActivity = () => activityCache;

export const ProfileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const api = typeof window !== 'undefined' ? window.warpApi : undefined;
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [media, setMedia] = useState<Record<MediaKind, string | null>>({ avatar: null, banner: null, wallpaper: null, sidebar: null });

  useEffect(() => {
    if (!api?.getProfile) return undefined;
    let live = true;
    void api.getProfile().then((p: Profile | null) => live && p && setProfile(p));
    for (const kind of ['avatar', 'banner', 'wallpaper', 'sidebar'] as const) {
      void api
        .getProfileMedia?.(kind)
        .then(toBlobUrl)
        .then((url: string | null) => live && setMedia((m) => ({ ...m, [kind]: url })));
    }
    // An echo of our own save is ignored while newer edits are still waiting to be written.
    const off = api.onProfileChanged?.((p: Profile | null) => p && !Object.keys(pending.current).length && setProfile(p));
    // Pictures that arrived from another computer through sync.
    const offMedia = api.onProfileMediaChanged?.((kinds: string[]) => {
      for (const kind of kinds as MediaKind[]) {
        void api
          .getProfileMedia?.(kind)
          .then(toBlobUrl)
          .then((url: string | null) =>
            live &&
            setMedia((m) => {
              if (m[kind]?.startsWith('blob:')) URL.revokeObjectURL(m[kind]!);
              return { ...m, [kind]: url };
            })
          );
      }
    });
    return () => {
      live = false;
      off?.();
      offMedia?.();
    };
  }, [api]);

  // Edits show at once; writes are batched so dragging a slider or color doesn't hit the disk each frame.
  const pending = useRef<Partial<Profile>>({});
  const flushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(() => {
    clearTimeout(flushTimer.current);
    const changes = pending.current;
    pending.current = {};
    if (Object.keys(changes).length) void api?.saveProfile?.(changes);
  }, [api]);
  useEffect(() => {
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [flush]);

  const save = useCallback(
    async (changes: Partial<Profile>) => {
      setProfile((p) => ({ ...p, ...changes }));
      pending.current = { ...pending.current, ...changes };
      clearTimeout(flushTimer.current);
      flushTimer.current = setTimeout(flush, 300);
    },
    [flush]
  );

  const pickMedia = useCallback(
    async (kind: MediaKind) => {
      const res = await api?.pickProfileMedia?.(kind);
      if (!res || res.canceled) return 'canceled';
      if (res.error) return String(res.error);
      const url = await toBlobUrl(res.dataUrl);
      setMedia((m) => {
        if (m[kind]?.startsWith('blob:')) URL.revokeObjectURL(m[kind]!);
        return { ...m, [kind]: url };
      });
      return 'ok';
    },
    [api]
  );

  const clearMedia = useCallback(
    async (kind: MediaKind) => {
      await api?.clearProfileMedia?.(kind);
      setMedia((m) => {
        if (m[kind]?.startsWith('blob:')) URL.revokeObjectURL(m[kind]!);
        return { ...m, [kind]: null };
      });
    },
    [api]
  );

  const value = useMemo(() => ({ profile, media, save, pickMedia, clearMedia }), [profile, media, save, pickMedia, clearMedia]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
};

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used inside ProfileProvider');
  return ctx;
}
