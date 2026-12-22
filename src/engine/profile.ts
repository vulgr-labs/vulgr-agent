import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

/*
 * The local profile (name, bio, colors, banner) and the chat and sidebar backdrops, in
 * ~/.vulgr/profile.json. Pictures people pick are copied into ~/.vulgr/media so
 * they survive the original being moved, and handed to the window as data URLs.
 */

export const MEDIA_KINDS = ['avatar', 'banner', 'wallpaper', 'sidebar'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export interface Profile {
  displayName: string;
  bio: string;
  /** A short "what I'm up to" line, with an optional emoji in front. */
  statusEmoji: string;
  statusText: string;
  /** #rrggbb used for the activity graph, rings and highlights. */
  accent: string;
  /** A built-in banner, or 'image' for the picked picture. */
  banner: string;
  /** Use the picked avatar picture instead of the GitHub one. */
  customAvatar: boolean;
  showActivity: boolean;
  /** Backdrop behind the AI chat: 'none', a built-in one, or 'image'. */
  wallpaper: string;
  /** 0–1: how much of the theme's background covers the backdrop. */
  wallpaperDim: number;
  /** Blur on the backdrop picture, in pixels. */
  wallpaperBlur: number;
  /** The sidebars' own backdrop, chosen apart from the chat's. */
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

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
export const IMAGE_EXTENSIONS = Object.keys(IMAGE_TYPES).map((e) => e.slice(1));
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

/** Longest side each picture is kept at: big enough for a sharp 2× screen, small enough to open fast. */
export const MEDIA_MAX_SIDE: Record<MediaKind, number> = { avatar: 512, banner: 2400, wallpaper: 3840, sidebar: 2400 };
/** Files at or under this size are left alone without decoding them to check. */
const SHRINK_CHECK_BYTES = 350 * 1024;

/**
 * Shrinks a picture to fit `maxSide` (the main process does this with Electron's image tools).
 * Returns the new bytes and extension, or null when it is already small enough or can't be read.
 */
export type ImageShrinker = (file: string, maxSide: number, keepAlpha: boolean) => { data: Buffer; ext: string } | null;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const slug = (v: unknown, fallback: string) => (typeof v === 'string' && /^[a-z0-9-]{1,32}$/.test(v) ? v : fallback);

/** A profile from untrusted JSON: unknown keys dropped, every value bounded. */
export function parseProfile(raw: unknown): Profile {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    displayName: str(r.displayName, 48),
    bio: str(r.bio, 280),
    statusEmoji: [...str(r.statusEmoji, 16)].slice(0, 2).join(''),
    statusText: str(r.statusText, 80),
    accent: typeof r.accent === 'string' && /^#[0-9a-f]{6}$/i.test(r.accent) ? r.accent.toLowerCase() : DEFAULT_PROFILE.accent,
    banner: slug(r.banner, DEFAULT_PROFILE.banner),
    customAvatar: r.customAvatar === true,
    showActivity: r.showActivity !== false,
    wallpaper: slug(r.wallpaper, DEFAULT_PROFILE.wallpaper),
    wallpaperDim: num(r.wallpaperDim, 0, 1, DEFAULT_PROFILE.wallpaperDim),
    wallpaperBlur: num(r.wallpaperBlur, 0, 40, DEFAULT_PROFILE.wallpaperBlur),
    sidebarBackdrop: slug(r.sidebarBackdrop, DEFAULT_PROFILE.sidebarBackdrop),
    sidebarDim: num(r.sidebarDim, 0, 1, DEFAULT_PROFILE.sidebarDim),
  };
}

export const isMediaKind = (v: unknown): v is MediaKind =>
  typeof v === 'string' && (MEDIA_KINDS as readonly string[]).includes(v);

export class ProfileStore {
  constructor(private readonly dir: string, private readonly shrink?: ImageShrinker) {}

  /** profile.json; its modification time is when the profile last changed (sync compares it). */
  get file() {
    return join(this.dir, 'profile.json');
  }

  private get mediaDir() {
    return join(this.dir, 'media');
  }

  get(): Profile {
    if (!existsSync(this.file)) return { ...DEFAULT_PROFILE };
    try {
      return parseProfile(JSON.parse(readFileSync(this.file, 'utf-8')));
    } catch {
      return { ...DEFAULT_PROFILE };
    }
  }

  save(raw: unknown): Profile {
    const profile = parseProfile({ ...this.get(), ...(raw && typeof raw === 'object' ? raw : {}) });
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.file, JSON.stringify(profile, null, 2) + '\n', 'utf-8');
    return profile;
  }

  /** The picture's file and type, or null when none was picked. */
  mediaInfo(kind: MediaKind): { file: string; type: string } | null {
    const file = this.mediaFile(kind);
    return file ? { file, type: IMAGE_TYPES[extname(file).toLowerCase()] } : null;
  }

  /** Stores picture bytes as they are (from the sync server, already shrunk); returns the file. */
  writeMedia(kind: MediaKind, bytes: Buffer, type: string): string | null {
    const ext = Object.keys(IMAGE_TYPES).find((e) => IMAGE_TYPES[e] === type);
    if (!ext) return null;
    this.clearMedia(kind);
    mkdirSync(this.mediaDir, { recursive: true });
    const file = join(this.mediaDir, `${kind}${ext}`);
    writeFileSync(file, bytes);
    return file;
  }

  private mediaFile(kind: MediaKind): string | null {
    if (!existsSync(this.mediaDir)) return null;
    const name = readdirSync(this.mediaDir).find((f) => f.startsWith(`${kind}.`) && IMAGE_TYPES[extname(f).toLowerCase()]);
    return name ? join(this.mediaDir, name) : null;
  }

  /** Copies a picture in as the avatar, banner or backdrop. Returns an error code when it can't. */
  setMedia(kind: MediaKind, source: string): { ok: true } | { ok: false; error: 'type' | 'size' | 'missing' } {
    const ext = extname(source).toLowerCase();
    if (!IMAGE_TYPES[ext]) return { ok: false, error: 'type' };
    if (!existsSync(source)) return { ok: false, error: 'missing' };
    if (statSync(source).size > MAX_IMAGE_BYTES) return { ok: false, error: 'size' };
    this.clearMedia(kind);
    mkdirSync(this.mediaDir, { recursive: true });
    copyFileSync(source, join(this.mediaDir, `${kind}${ext}`));
    this.optimize(kind);
    return { ok: true };
  }

  /** Shrinks an oversized picture in place (GIFs are left as they are so they keep moving). */
  optimize(kind: MediaKind): void {
    const file = this.mediaFile(kind);
    if (!file || !this.shrink || extname(file).toLowerCase() === '.gif') return;
    if (statSync(file).size <= SHRINK_CHECK_BYTES) return;
    try {
      const out = this.shrink(file, MEDIA_MAX_SIDE[kind], kind === 'avatar');
      if (!out) return;
      unlinkSync(file);
      writeFileSync(join(this.mediaDir, `${kind}${out.ext}`), out.data);
    } catch {
      // The original stays usable if shrinking fails.
    }
  }

  clearMedia(kind: MediaKind): void {
    const file = this.mediaFile(kind);
    if (file) unlinkSync(file);
  }

  /** The picture as a data URL, or null when none was picked. */
  media(kind: MediaKind): string | null {
    const file = this.mediaFile(kind);
    if (!file) return null;
    return `data:${IMAGE_TYPES[extname(file).toLowerCase()]};base64,${readFileSync(file).toString('base64')}`;
  }
}
