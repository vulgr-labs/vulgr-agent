import { useEffect, useLayoutEffect, useState } from 'react';
import { useProfile } from '../profile.js';
import { useTheme } from '../theme.js';
import { backdropCss } from '../backdrops.js';

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/** The picture blurred once on a canvas (CSS can't blur a background image without blurring the content). */
function useBlurred(src: string | null, blur: number): string | null {
  const [out, setOut] = useState<string | null>(null);
  useEffect(() => {
    if (!src || blur <= 0) {
      setOut(null);
      return undefined;
    }
    let live = true;
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1800 / img.width);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      // Drawn a little larger so the blur doesn't fade the edges.
      ctx.filter = `blur(${blur * scale}px)`;
      const pad = blur * scale * 2;
      ctx.drawImage(img, -pad, -pad, w + pad * 2, h + pad * 2);
      if (live) setOut(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src, blur]);
  return out;
}

const setBackdrop = (name: 'chat' | 'sidebar', css: string | undefined, veil: string) => {
  const root = document.documentElement;
  const prefix = name === 'chat' ? '--wp' : '--sb';
  root.classList.toggle(`has-${name}-backdrop`, !!css);
  if (css) {
    root.style.setProperty(`${prefix}-image`, css);
    root.style.setProperty(`${prefix}-veil`, veil);
  } else {
    root.style.removeProperty(`${prefix}-image`);
    root.style.removeProperty(`${prefix}-veil`);
  }
};

const pictureCss = (choice: string, image: string | null) =>
  choice === 'image' ? (image ? `center / cover no-repeat url("${image}")` : undefined) : backdropCss(choice);

/**
 * The backdrops behind the AI chat and behind the sidebars, chosen separately. Surfaces
 * marked `data-backdrop="chat"` / `"sidebar"` (and their base-colored children) paint the
 * same viewport-fixed picture under a veil of the theme background, so panels stacked
 * inside still cover what's beneath them. Everything else stays plain.
 */
export const WallpaperLayer: React.FC = () => {
  const { profile, media } = useProfile();
  const { activeTheme } = useTheme();
  const blurred = useBlurred(profile.wallpaper === 'image' ? media.wallpaper : null, profile.wallpaperBlur);
  const chatCss = pictureCss(profile.wallpaper, blurred ?? media.wallpaper);
  const sidebarCss = pictureCss(profile.sidebarBackdrop, media.sidebar);

  useLayoutEffect(() => {
    setBackdrop('chat', chatCss, rgba(activeTheme.bg, profile.wallpaperDim));
  }, [chatCss, activeTheme.bg, profile.wallpaperDim]);
  useLayoutEffect(() => {
    setBackdrop('sidebar', sidebarCss, rgba(activeTheme.bg, profile.sidebarDim));
  }, [sidebarCss, activeTheme.bg, profile.sidebarDim]);

  return null;
};
