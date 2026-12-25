/**
 * Octopuses swimming behind an empty chat (octopusMotion moves them, octopusScene draws them).
 *
 * Consumed in ClaudeChatView, under the chat's content. Anything marked `data-calm` beside it is
 * something to read, and gets only faint specks behind it.
 */
import React, { useEffect, useRef } from 'react';
import { useTheme } from '../../theme.js';
import { OctopusScene } from './octopusScene.js';

/** Frames per second: they move slowly, so more would only cost power. */
const FPS = 30;

export const OctopusBackdrop: React.FC<{
  /** Their main colour, as #rrggbb. */
  color: string;
  paused: boolean;
}> = ({ color, paused }) => {
  const { theme } = useTheme();
  const lookRef = useRef({ color, light: false });
  lookRef.current = { color, light: theme === 'light' };
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || paused) return undefined;
    // Made here, not in the markup: a canvas can't be used again once its drawing context is let go.
    const canvas = document.createElement('canvas');
    canvas.className = 'h-full w-full';
    const scene = OctopusScene.create(canvas);
    if (!scene) return undefined;
    host.append(canvas);

    const resize = () => {
      if (host.clientWidth && host.clientHeight) scene.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
    };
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
      const origin = host.getBoundingClientRect();
      const calm = Array.from(host.parentElement?.querySelectorAll('[data-calm]') ?? [], (el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return { left: left - origin.left, top: top - origin.top, width, height };
      });
      scene.draw(seconds, { ...lookRef.current, shown: Math.min(1, (now - from) / 1500), calm });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      scene.dispose();
      canvas.remove();
    };
  }, [paused]);

  return <div ref={hostRef} aria-hidden data-octopus className="pointer-events-none absolute inset-0 overflow-hidden" />;
};
