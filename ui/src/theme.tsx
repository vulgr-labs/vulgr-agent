import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';

import { getThemeDef, getUserThemes, isThemeId, setUserThemes, themeVars, type ThemeDef, type ThemeId, type UserThemeFile } from './themes.js';

/** A theme from themes.ts, or the system's light/dark mode. */
export type ThemePreference = ThemeId | 'system';
export type Theme = 'dark' | 'light';
/** The theme shown, with the system preference resolved. */
export type Palette = ThemeId;

const STORAGE_KEY = 'vulgr.theme';
/** Set once the saved "dark" has been moved to Vulgr Dark, the new default. */
const MIGRATED_KEY = 'vulgr.themeVulgrDark';
/** The dark palette the light/dark toggle goes back to. */
const LAST_DARK_KEY = 'vulgr.themeLastDark';

export const isThemePreference = (v: unknown): v is ThemePreference => v === 'system' || isThemeId(v);

const readPreference = (): ThemePreference => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' && !localStorage.getItem(MIGRATED_KEY)) {
      localStorage.setItem(MIGRATED_KEY, '1');
      localStorage.setItem(STORAGE_KEY, 'vulgr-dark');
      return 'vulgr-dark';
    }
    localStorage.setItem(MIGRATED_KEY, '1');
    if (isThemePreference(saved)) return saved;
  } catch {}
  return 'vulgr-dark';
};

const readLastDark = (): Palette => {
  try {
    const saved = localStorage.getItem(LAST_DARK_KEY);
    if (isThemeId(saved) && getThemeDef(saved).kind === 'dark') return saved;
  } catch {}
  return 'vulgr-dark';
};

/** Variables set on <html> for the current derived theme, so they can be removed on the next switch. */
let appliedVars: string[] = [];

const systemTheme = (): Theme =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';

interface ThemeValue {
  preference: ThemePreference;
  /** The theme actually shown (system preference resolved). */
  theme: Theme;
  /** Which palette that is; the system's dark mode uses Vulgr Dark. */
  palette: Palette;
  /** The theme being drawn: the palette's, or the one being edited. */
  activeTheme: ThemeDef;
  /** Themes people made, from ~/.vulgr/themes. */
  userThemes: ThemeDef[];
  /** Draws the app in a theme that isn't saved yet (the theme editor), or stops with null. */
  setPreview: (theme: ThemeDef | null) => void;
  /** Reads ~/.vulgr/themes again, e.g. right after a save, before selecting the theme. */
  refreshUserThemes: () => Promise<void>;
  setPreference: (preference: ThemePreference) => void;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

/**
 * Global theme context. Mounted once in ui/src/main.tsx wrapping App.
 * Puts `dark` or `light` on <html>, plus `vulgr` for Vulgr Dark. Dark is the
 * original palette; `.vulgr` swaps in warm neutrals and `.light` inverts the
 * zinc scale (styles/index.css). The other themes (themes.ts) set the same
 * variables inline over the dark/light class, so components keep their classes
 * and every theme follows automatically.
 * Settings, XtermPane and the notification UI consume this context.
 */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preference, setPreferenceState] = useState<ThemePreference>(readPreference);
  const [system, setSystem] = useState<Theme>(systemTheme);

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: light)');
    if (!query) return;
    const onChange = () => setSystem(query.matches ? 'light' : 'dark');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const [userThemes, setUserThemesState] = useState<ThemeDef[]>(getUserThemes);
  const [preview, setPreview] = useState<ThemeDef | null>(null);

  const applyUserThemes = useCallback((list: UserThemeFile[]) => {
    setUserThemes(Array.isArray(list) ? list : []);
    setUserThemesState(getUserThemes());
  }, []);
  const refreshUserThemes = useCallback(async () => {
    try {
      applyUserThemes(await (window as any).warpApi?.listThemes?.());
    } catch {}
  }, [applyUserThemes]);

  // User themes come from disk, and again whenever a theme file changes.
  useEffect(() => {
    void refreshUserThemes();
    return (window as any).warpApi?.onThemesChanged?.(applyUserThemes);
  }, [refreshUserThemes, applyUserThemes]);

  const palette: Palette = preference === 'system' ? (system === 'light' ? 'light' : 'vulgr-dark') : preference;
  // userThemes is read so a user theme resolves once it has loaded.
  const activeTheme = useMemo(() => preview ?? getThemeDef(palette), [preview, palette, userThemes]);
  const theme: Theme = activeTheme.kind;

  useLayoutEffect(() => {
    const root = document.documentElement;
    const def = activeTheme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    root.classList.toggle('vulgr', def.id === 'vulgr-dark');
    root.style.colorScheme = theme;
    appliedVars.forEach((name) => root.style.removeProperty(name));
    appliedVars = [];
    if (!def.builtin) {
      for (const [name, value] of Object.entries(themeVars(def))) {
        root.style.setProperty(name, value);
        appliedVars.push(name);
      }
    }
  }, [theme, activeTheme]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      if (next !== 'system' && getThemeDef(next).kind === 'dark') localStorage.setItem(LAST_DARK_KEY, next);
    } catch {}
  }, []);

  const toggle = useCallback(() => setPreference(theme === 'dark' ? 'light' : readLastDark()), [theme, setPreference]);

  const value = useMemo(
    () => ({ preference, theme, palette, activeTheme, userThemes, setPreview, refreshUserThemes, setPreference, toggle }),
    [preference, theme, palette, activeTheme, userThemes, refreshUserThemes, setPreference, toggle]
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

// Hot-swapping this module would create a new context that already-mounted
// providers don't supply, crashing every consumer; reload the page instead.
if (import.meta.hot) {
  import.meta.hot.accept(() => import.meta.hot?.invalidate());
}
