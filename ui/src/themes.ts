import type { ITheme } from '@xterm/xterm';

/*
 * Every theme the app offers. The three built-in ones (Vulgr Dark, Dark, Light)
 * are hand-tuned in styles/index.css; the rest are well-known editor themes
 * described by their background, text, code and terminal colors, from which
 * themeVars() derives the app's surface tokens and its zinc scale.
 */

export type BuiltinThemeId =
  | 'vulgr-dark'
  | 'dark'
  | 'light'
  | 'dracula'
  | 'nord'
  | 'tokyo-night'
  | 'catppuccin-mocha'
  | 'gruvbox-dark'
  | 'one-dark'
  | 'solarized-dark'
  | 'rose-pine'
  | 'github-dark'
  | 'monokai'
  | 'catppuccin-latte'
  | 'solarized-light'
  | 'github-light'
  | 'rose-pine-dawn';

/** A built-in theme, or one people made (`user:<file name>`, in ~/.vulgr/themes). */
export type ThemeId = BuiltinThemeId | `user:${string}`;

export interface Syntax {
  keyword: string;
  string: string;
  number: string;
  type: string;
  fn: string;
  comment: string;
  tag: string;
}

export interface ThemeDef {
  id: ThemeId;
  name: string;
  kind: 'dark' | 'light';
  /** Styled by a class in styles/index.css instead of derived variables. */
  builtin?: boolean;
  /** Made by the user; editable and removable. */
  user?: boolean;
  bg: string;
  fg: string;
  syntax: Syntax;
  /** ANSI colors; background, cursor and selection are filled in from bg/fg when missing. */
  terminal: ITheme;
}

const ansi = (
  c: [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string]
): ITheme => ({
  black: c[0],
  red: c[1],
  green: c[2],
  yellow: c[3],
  blue: c[4],
  magenta: c[5],
  cyan: c[6],
  white: c[7],
  brightBlack: c[8],
  brightRed: c[9],
  brightGreen: c[10],
  brightYellow: c[11],
  brightBlue: c[12],
  brightMagenta: c[13],
  brightCyan: c[14],
  brightWhite: c[15],
});

export const THEMES: ThemeDef[] = [
  {
    id: 'vulgr-dark',
    name: 'Vulgr Dark',
    kind: 'dark',
    builtin: true,
    bg: '#17181c',
    fg: '#f4f5f7',
    syntax: { keyword: '#c8a8e9', string: '#a9cf9f', number: '#eab27c', type: '#8fc3d6', fn: '#e3e5ea', comment: '#6f727c', tag: '#e8a091' },
    terminal: {
      background: '#17181c',
      foreground: '#dfe1e6',
      cursor: '#e8352e',
      cursorAccent: '#17181c',
      selectionBackground: '#33363f',
      ...ansi(['#1e1f24', '#ec7a70', '#a4cf85', '#e6bb66', '#7fabd6', '#c49ad4', '#74c2c0', '#dfe1e6', '#5a5d68', '#f49b91', '#bfe09f', '#f2d188', '#a3c6e6', '#d9b8e6', '#98d8d5', '#f4f5f7']),
    },
  },
  {
    id: 'dark',
    name: 'Dark',
    kind: 'dark',
    builtin: true,
    bg: '#08080a',
    fg: '#fafafa',
    syntax: { keyword: '#c4a7e7', string: '#a6c9a0', number: '#e0b483', type: '#8fbcd4', fn: '#d6d6dc', comment: '#6b6b74', tag: '#e09c9c' },
    terminal: {
      background: '#000000',
      foreground: '#e4e4e7',
      cursor: '#ededed',
      cursorAccent: '#000000',
      selectionBackground: '#27272a',
      ...ansi(['#18181b', '#ef4444', '#22c55e', '#eab308', '#3b82f6', '#a855f7', '#06b6d4', '#f4f4f5', '#52525b', '#f87171', '#4ade80', '#fde047', '#60a5fa', '#c084fc', '#22d3ee', '#ffffff']),
    },
  },
  {
    id: 'light',
    name: 'Light',
    kind: 'light',
    builtin: true,
    bg: '#ffffff',
    fg: '#18181b',
    syntax: { keyword: '#7c4dbd', string: '#3f7a3a', number: '#a35f14', type: '#2a6a8f', fn: '#26262b', comment: '#8a8a93', tag: '#b23b3b' },
    terminal: {
      background: '#ffffff',
      foreground: '#27272a',
      cursor: '#18181b',
      cursorAccent: '#ffffff',
      selectionBackground: '#d4d4d8',
      ...ansi(['#18181b', '#dc2626', '#16a34a', '#a16207', '#2563eb', '#9333ea', '#0891b2', '#a1a1aa', '#71717a', '#ef4444', '#22c55e', '#ca8a04', '#3b82f6', '#a855f7', '#06b6d4', '#3f3f46']),
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    kind: 'dark',
    bg: '#282a36',
    fg: '#f8f8f2',
    syntax: { keyword: '#ff79c6', string: '#f1fa8c', number: '#bd93f9', type: '#8be9fd', fn: '#50fa7b', comment: '#6272a4', tag: '#ff79c6' },
    terminal: ansi(['#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2', '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff']),
  },
  {
    id: 'nord',
    name: 'Nord',
    kind: 'dark',
    bg: '#2e3440',
    fg: '#eceff4',
    syntax: { keyword: '#81a1c1', string: '#a3be8c', number: '#b48ead', type: '#8fbcbb', fn: '#88c0d0', comment: '#616e88', tag: '#81a1c1' },
    terminal: ansi(['#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0', '#4c566a', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4']),
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    kind: 'dark',
    bg: '#1a1b26',
    fg: '#c0caf5',
    syntax: { keyword: '#bb9af7', string: '#9ece6a', number: '#ff9e64', type: '#2ac3de', fn: '#7aa2f7', comment: '#565f89', tag: '#f7768e' },
    terminal: ansi(['#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6', '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5']),
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    kind: 'dark',
    bg: '#1e1e2e',
    fg: '#cdd6f4',
    syntax: { keyword: '#cba6f7', string: '#a6e3a1', number: '#fab387', type: '#f9e2af', fn: '#89b4fa', comment: '#6c7086', tag: '#f38ba8' },
    terminal: ansi(['#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#bac2de', '#585b70', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#a6adc8']),
  },
  {
    id: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    kind: 'dark',
    bg: '#282828',
    fg: '#ebdbb2',
    syntax: { keyword: '#fb4934', string: '#b8bb26', number: '#d3869b', type: '#fabd2f', fn: '#8ec07c', comment: '#928374', tag: '#fe8019' },
    terminal: ansi(['#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984', '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2']),
  },
  {
    id: 'one-dark',
    name: 'One Dark',
    kind: 'dark',
    bg: '#282c34',
    fg: '#d7dae0',
    syntax: { keyword: '#c678dd', string: '#98c379', number: '#d19a66', type: '#e5c07b', fn: '#61afef', comment: '#5c6370', tag: '#e06c75' },
    terminal: ansi(['#282c34', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf', '#5c6370', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#ffffff']),
  },
  {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    kind: 'dark',
    bg: '#002b36',
    fg: '#eee8d5',
    syntax: { keyword: '#859900', string: '#2aa198', number: '#d33682', type: '#b58900', fn: '#268bd2', comment: '#586e75', tag: '#cb4b16' },
    terminal: {
      foreground: '#93a1a1',
      ...ansi(['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#586e75', '#cb4b16', '#859900', '#b58900', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3']),
    },
  },
  {
    id: 'rose-pine',
    name: 'Rosé Pine',
    kind: 'dark',
    bg: '#191724',
    fg: '#e0def4',
    syntax: { keyword: '#31748f', string: '#f6c177', number: '#ebbcba', type: '#9ccfd8', fn: '#ebbcba', comment: '#6e6a86', tag: '#eb6f92' },
    terminal: ansi(['#26233a', '#eb6f92', '#31748f', '#f6c177', '#9ccfd8', '#c4a7e7', '#ebbcba', '#e0def4', '#6e6a86', '#eb6f92', '#31748f', '#f6c177', '#9ccfd8', '#c4a7e7', '#ebbcba', '#e0def4']),
  },
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    kind: 'dark',
    bg: '#0d1117',
    fg: '#e6edf3',
    syntax: { keyword: '#ff7b72', string: '#a5d6ff', number: '#79c0ff', type: '#ffa657', fn: '#d2a8ff', comment: '#8b949e', tag: '#7ee787' },
    terminal: ansi(['#484f58', '#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4', '#6e7681', '#ffa198', '#56d364', '#e3b341', '#79c0ff', '#d2a8ff', '#56d4dd', '#ffffff']),
  },
  {
    id: 'monokai',
    name: 'Monokai',
    kind: 'dark',
    bg: '#272822',
    fg: '#f8f8f2',
    syntax: { keyword: '#f92672', string: '#e6db74', number: '#ae81ff', type: '#66d9ef', fn: '#a6e22e', comment: '#75715e', tag: '#f92672' },
    terminal: ansi(['#272822', '#f92672', '#a6e22e', '#f4bf75', '#66d9ef', '#ae81ff', '#a1efe4', '#f8f8f2', '#75715e', '#f92672', '#a6e22e', '#f4bf75', '#66d9ef', '#ae81ff', '#a1efe4', '#f9f8f5']),
  },
  {
    id: 'catppuccin-latte',
    name: 'Catppuccin Latte',
    kind: 'light',
    bg: '#eff1f5',
    fg: '#4c4f69',
    syntax: { keyword: '#8839ef', string: '#40a02b', number: '#fe640b', type: '#df8e1d', fn: '#1e66f5', comment: '#9ca0b0', tag: '#d20f39' },
    terminal: ansi(['#5c5f77', '#d20f39', '#40a02b', '#df8e1d', '#1e66f5', '#ea76cb', '#179299', '#acb0be', '#6c6f85', '#d20f39', '#40a02b', '#df8e1d', '#1e66f5', '#ea76cb', '#179299', '#bcc0cc']),
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    kind: 'light',
    bg: '#fdf6e3',
    fg: '#073642',
    syntax: { keyword: '#859900', string: '#2aa198', number: '#d33682', type: '#b58900', fn: '#268bd2', comment: '#93a1a1', tag: '#cb4b16' },
    terminal: {
      foreground: '#586e75',
      ...ansi(['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#93a1a1', '#657b83', '#cb4b16', '#859900', '#b58900', '#268bd2', '#6c71c4', '#2aa198', '#586e75']),
    },
  },
  {
    id: 'github-light',
    name: 'GitHub Light',
    kind: 'light',
    bg: '#ffffff',
    fg: '#1f2328',
    syntax: { keyword: '#cf222e', string: '#0a3069', number: '#0550ae', type: '#953800', fn: '#8250df', comment: '#6e7781', tag: '#116329' },
    terminal: ansi(['#24292f', '#cf222e', '#116329', '#4d2d00', '#0969da', '#8250df', '#1b7c83', '#6e7781', '#57606a', '#a40e26', '#1a7f37', '#633c01', '#218bff', '#a475f9', '#3192aa', '#8c959f']),
  },
  {
    id: 'rose-pine-dawn',
    name: 'Rosé Pine Dawn',
    kind: 'light',
    bg: '#faf4ed',
    fg: '#575279',
    syntax: { keyword: '#286983', string: '#ea9d34', number: '#d7827e', type: '#56949f', fn: '#d7827e', comment: '#9893a5', tag: '#b4637a' },
    terminal: ansi(['#f2e9e1', '#b4637a', '#286983', '#ea9d34', '#56949f', '#907aa9', '#d7827e', '#575279', '#9893a5', '#b4637a', '#286983', '#ea9d34', '#56949f', '#907aa9', '#d7827e', '#575279']),
  },
];

const BY_ID = new Map<ThemeId, ThemeDef>(THEMES.map((t) => [t.id, t]));

/** A user theme as stored on disk (see src/engine/userThemes.ts). */
export interface UserThemeFile {
  id: string;
  name: string;
  kind: 'dark' | 'light';
  bg: string;
  fg: string;
  syntax?: Partial<Syntax>;
  terminal?: ITheme;
}

const ANSI_KEYS = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
] as const;
export type AnsiKey = (typeof ANSI_KEYS)[number];
export const ANSI_COLOR_KEYS: readonly AnsiKey[] = ANSI_KEYS;

/** Code and terminal colors a user theme starts from when it leaves them out. */
const defaultsFor = (kind: 'dark' | 'light') => {
  const base = BY_ID.get(kind === 'dark' ? 'dark' : 'light')!;
  const terminal: ITheme = {};
  for (const k of ANSI_KEYS) terminal[k] = base.terminal[k];
  return { syntax: base.syntax, terminal };
};

export const userThemeDef = (u: UserThemeFile): ThemeDef => {
  const d = defaultsFor(u.kind);
  return {
    id: u.id as ThemeId,
    name: u.name,
    kind: u.kind,
    user: true,
    bg: u.bg,
    fg: u.fg,
    syntax: { ...d.syntax, ...u.syntax },
    terminal: { ...d.terminal, ...u.terminal },
  };
};

let userThemes: ThemeDef[] = [];
export const setUserThemes = (list: UserThemeFile[]) => {
  userThemes = list.map(userThemeDef);
};
export const getUserThemes = () => userThemes;

export const isThemeId = (v: unknown): v is ThemeId =>
  typeof v === 'string' && (BY_ID.has(v as ThemeId) || /^user:[a-z0-9][a-z0-9-]*$/.test(v));
/** The theme, or Vulgr Dark when it's unknown (a user theme not loaded yet, or deleted). */
export const getThemeDef = (id: ThemeId): ThemeDef => BY_ID.get(id) ?? userThemes.find((t) => t.id === id) ?? THEMES[0];

/** The file form of a theme, for saving or exporting it. */
export const toUserThemeFile = (t: ThemeDef, id = t.user ? t.id : ''): UserThemeFile => {
  const terminal: ITheme = {};
  for (const k of ANSI_KEYS) if (t.terminal[k]) terminal[k] = t.terminal[k];
  return { id, name: t.name, kind: t.kind, bg: t.bg, fg: t.fg, syntax: { ...t.syntax }, terminal };
};

/** WCAG contrast ratio of two colors, 1 to 21. */
export const contrast = (a: string, b: string): number => {
  const lum = (hex: string) => {
    const [r, g, b2] = rgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// ── Color math (sRGB, enough for mixing neutrals) ──

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

/** `a` moved toward `b` by `t` (0..1). */
export const mix = (a: string, b: string, t: number): string => {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const ch = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${ch(r1, r2)}${ch(g1, g2)}${ch(b1, b2)}`;
};

const alpha = (hex: string, a: number) => {
  const [r, g, b] = rgb(hex);
  return `rgb(${r} ${g} ${b} / ${a})`;
};

/**
 * How much of the text color each zinc step holds over the background. The
 * scale means the same in dark and light themes (100 is strong text, 900 a
 * chip just off the background), so one table serves both.
 */
const ZINC_STEPS: Array<[number, number]> = [
  [50, 1],
  [100, 0.96],
  [200, 0.91],
  [300, 0.81],
  [400, 0.62],
  [500, 0.44],
  [600, 0.29],
  [700, 0.18],
  [800, 0.1],
  [900, 0.055],
];

/** The colors a theme card draws its miniature with. */
export const themeSwatch = (t: ThemeDef) => ({
  bg: t.bg,
  side: mix(t.bg, t.fg, 0.025),
  line: alpha(t.fg, t.kind === 'dark' ? 0.08 : 0.09),
  text: mix(t.bg, t.fg, 0.91),
  muted: mix(t.bg, t.fg, 0.29),
  chip: mix(t.bg, t.fg, 0.07),
});

/** CSS variables for a derived theme, set on <html> over the dark/light class. */
export function themeVars(t: ThemeDef): Record<string, string> {
  const dark = t.kind === 'dark';
  const at = (r: number) => mix(t.bg, t.fg, r);
  const beyond = dark ? mix(t.bg, '#000000', 0.25) : mix(t.bg, '#ffffff', 0.4);
  const vars: Record<string, string> = {
    '--base-app': t.bg,
    '--base-surface': at(0.025),
    '--base-elevated': at(0.05),
    '--base-overlay': beyond,
    '--base-raised': at(0.04),
    '--base-inset': at(0.03),
    '--line': alpha(t.fg, dark ? 0.08 : 0.09),
    '--background': t.bg,
    '--foreground': at(0.96),
    '--fg-overlay': t.fg,
    '--card': at(0.05),
    '--card-foreground': at(0.96),
    '--popover': at(0.05),
    '--popover-foreground': at(0.96),
    '--primary': at(0.96),
    '--primary-foreground': t.bg,
    '--secondary': at(0.09),
    '--secondary-foreground': at(0.96),
    '--muted': at(0.06),
    '--muted-foreground': at(0.62),
    '--accent': at(0.1),
    '--accent-foreground': at(0.96),
    '--border': alpha(t.fg, 0.1),
    '--input': alpha(t.fg, 0.14),
    '--ring': alpha(t.fg, 0.28),
    '--sidebar': at(0.025),
    '--sidebar-foreground': at(0.96),
    '--sidebar-primary': at(0.96),
    '--sidebar-primary-foreground': t.bg,
    '--sidebar-accent': at(0.1),
    '--sidebar-accent-foreground': at(0.96),
    '--sidebar-border': alpha(t.fg, 0.08),
    '--sidebar-ring': alpha(t.fg, 0.28),
    '--color-zinc-950': beyond,
    // Inset panels (bg-black/40 …): deeper than the background in dark themes, a soft gray in light ones.
    '--color-black': dark ? mix(t.bg, '#000000', 0.5) : at(0.12),
    '--syn-keyword': t.syntax.keyword,
    '--syn-string': t.syntax.string,
    '--syn-number': t.syntax.number,
    '--syn-type': t.syntax.type,
    '--syn-fn': t.syntax.fn,
    '--syn-comment': t.syntax.comment,
    '--syn-tag': t.syntax.tag,
  };
  for (const [step, r] of ZINC_STEPS) vars[`--color-zinc-${step}`] = at(r);
  return vars;
}

/** The terminal palette, with background, cursor and selection taken from the theme when not given. */
export function terminalTheme(theme: ThemeId | ThemeDef): ITheme {
  const t = typeof theme === 'string' ? getThemeDef(theme) : theme;
  return {
    background: t.bg,
    foreground: mix(t.bg, t.fg, 0.91),
    cursor: mix(t.bg, t.fg, 0.96),
    cursorAccent: t.bg,
    selectionBackground: mix(t.bg, t.fg, 0.18),
    ...t.terminal,
  };
}
