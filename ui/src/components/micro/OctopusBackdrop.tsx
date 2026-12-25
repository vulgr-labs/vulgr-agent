/**
 * Octopuses swimming behind an empty chat, or one big one beside the welcome (octopusMotion moves them,
 * octopusScene draws them).
 *
 * Consumed in ClaudeChatView, under the chat's content, and in Onboarding. Anything marked `data-calm` beside it is
 * something to read, and gets only faint specks behind it.
 */
import React, { useEffect, useRef } from 'react';
import { useTheme } from '../../theme.js';
import type { Lead } from './octopusMotion.js';
import { OctopusScene } from './octopusScene.js';

/** Frames per second: they move slowly, so more would only cost power. */
const FPS = 30;

export const OctopusBackdrop: React.FC<{
  /** Their main colour, as #rrggbb. */
  color: string;
  paused: boolean;
  /** Only one, told where to be. */
  lead?: Lead;
}> = ({ color, paused, lead }) => {
  const { theme } = useTheme();
  const lookRef = useRef<{ color: string; light: boolean; lead?: Lead }>({ color, light: false });
  lookRef.current = { color, light: theme === 'light', lead };
  const hostRef = useRef<HTMLDivElement>(null);
  const still = !!lead?.still;
  /** Draws the one picture of a still octopus again. */
  const redraw = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || paused) return undefined;
    // Made here, not in the markup: a canvas can't be used again once its drawing context is let go.
    const canvas = document.createElement('canvas');
    canvas.className = 'h-full w-full';
    const scene = OctopusScene.create(canvas);
    if (!scene) return undefined;
    host.append(canvas);

    const draw = (seconds: number, visible: number) => {
      const origin = host.getBoundingClientRect();
      const calm = Array.from(host.parentElement?.querySelectorAll('[data-calm]') ?? [], (el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return { left: left - origin.left, top: top - origin.top, width, height };
      });
      scene.draw(seconds, { ...lookRef.current, shown: visible, calm });
    };
    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      scene.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
      // Resizing clears the canvas: drawn again at once, or it would blink while the sidebar slides.
      draw(0, shown);
    };
    let shown = still ? 1 : 0;
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const from = performance.now();
    let last = from;
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 1000 / FPS - 5 || !host.clientWidth) return;
      const seconds = (now - last) / 1000;
      last = now;
      shown = Math.min(1, (now - from) / 1500);
      draw(seconds, shown);
    };
    if (still) redraw.current = () => draw(0, 1);
    else raf = requestAnimationFrame(frame);
    return () => {
      redraw.current = undefined;
      cancelAnimationFrame(raf);
      observer.disconnect();
      scene.dispose();
      canvas.remove();
    };
  }, [paused, still]);

  useEffect(() => redraw.current?.(), [color, theme, lead]);

  return <div ref={hostRef} aria-hidden data-octopus className="pointer-events-none absolute inset-0 overflow-hidden" />;
};
