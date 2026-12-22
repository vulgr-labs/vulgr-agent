import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * Themes people make, one JSON file each in ~/.vulgr/themes. A theme is only
 * colors: anything that isn't a known key with a #rrggbb value is dropped, so a
 * shared theme file can never carry CSS or code into the app.
 */

export const SYNTAX_KEYS = ['keyword', 'string', 'number', 'type', 'fn', 'comment', 'tag'] as const;
export const TERMINAL_KEYS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
  'background',
  'foreground',
  'cursor',
] as const;

export interface UserTheme {
  /** `user:<file name without .json>`. */
  id: string;
  name: string;
  kind: 'dark' | 'light';
  bg: string;
  fg: string;
  syntax: Partial<Record<(typeof SYNTAX_KEYS)[number], string>>;
  terminal: Partial<Record<(typeof TERMINAL_KEYS)[number], string>>;
}

const HEX = /^#[0-9a-f]{6}$/i;

const hex = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  // #abc is accepted and widened.
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`.toLowerCase();
  return HEX.test(s) ? s.toLowerCase() : undefined;
};

const pick = <K extends string>(keys: readonly K[], raw: unknown): Partial<Record<K, string>> => {
  const out: Partial<Record<K, string>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const k of keys) {
    const v = hex((raw as Record<string, unknown>)[k]);
    if (v) out[k] = v;
  }
  return out;
};

/** A theme from untrusted JSON, or null when it lacks a name, kind, background or text color. */
export function parseUserTheme(raw: unknown, id = ''): UserTheme | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 40) : '';
  const kind = r.kind === 'light' ? 'light' : r.kind === 'dark' ? 'dark' : null;
  const bg = hex(r.bg);
  const fg = hex(r.fg);
  if (!name || !kind || !bg || !fg) return null;
  return { id, name, kind, bg, fg, syntax: pick(SYNTAX_KEYS, r.syntax), terminal: pick(TERMINAL_KEYS, r.terminal) };
}

/** A file name from a theme name: lowercase ASCII words joined by dashes. */
export function themeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'theme';
}

const fileOf = (id: string) => (id.startsWith('user:') ? id.slice(5) : '');
const validFile = (slug: string) => /^[a-z0-9][a-z0-9-]{0,59}$/.test(slug);

/** The theme as written to disk: what parseUserTheme reads back, without the id. */
export const toFileJson = (t: UserTheme) =>
  JSON.stringify({ name: t.name, kind: t.kind, bg: t.bg, fg: t.fg, syntax: t.syntax, terminal: t.terminal }, null, 2) + '\n';

export class UserThemeStore {
  constructor(readonly dir: string) {}

  list(): UserTheme[] {
    if (!existsSync(this.dir)) return [];
    const themes: UserTheme[] = [];
    for (const file of readdirSync(this.dir)) {
      const slug = file.replace(/\.json$/, '');
      if (!file.endsWith('.json') || !validFile(slug)) continue;
      try {
        const theme = parseUserTheme(JSON.parse(readFileSync(join(this.dir, file), 'utf-8')), `user:${slug}`);
        if (theme) themes.push(theme);
      } catch {
        // A half-written or broken file is skipped until it parses again.
      }
    }
    return themes.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Writes the theme; a new one (no id) gets a file named after it. Returns the saved theme, or null if invalid. */
  save(raw: unknown): UserTheme | null {
    const givenId = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).id : undefined;
    const theme = parseUserTheme(raw);
    if (!theme) return null;
    let slug = typeof givenId === 'string' ? fileOf(givenId) : '';
    if (!validFile(slug)) {
      const base = themeSlug(theme.name);
      slug = base;
      for (let n = 2; existsSync(join(this.dir, `${slug}.json`)); n++) slug = `${base}-${n}`;
    }
    mkdirSync(this.dir, { recursive: true });
    const saved = { ...theme, id: `user:${slug}` };
    writeFileSync(join(this.dir, `${slug}.json`), toFileJson(saved), 'utf-8');
    return saved;
  }

  remove(id: string): boolean {
    const slug = fileOf(id);
    if (!validFile(slug)) return false;
    const file = join(this.dir, `${slug}.json`);
    if (!existsSync(file)) return false;
    unlinkSync(file);
    return true;
  }

  get(id: string): UserTheme | null {
    return this.list().find((t) => t.id === id) ?? null;
  }
}
