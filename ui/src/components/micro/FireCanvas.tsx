/**
 * ASCII fire as a small simulation, drawn on a canvas so React isn't involved per frame.
 * Heat rises from a source along the bottom row and cools on its way up; each cell shows a
 * glyph and color for its heat, and embers break off the hottest parts and drift away.
 * The loop only runs while there is fire to draw.
 */
import React, { useEffect, useRef } from 'react';
import { useTheme } from '../../theme.js';
import { mixEffortColor } from '../../utils/effortVisuals.js';

/** Upright glyphs, light to heavy: flames read as rising strokes, not rows of dashes. */
const RAMP = " .':;!|i*#%@";
const SHADES = 12;
const STEP = 1 / 30;
const MAX_EMBERS = 48;

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  phase: number;
}

/** Ember red at the edges up to near-white at the hottest cells, or the agent's own color. */
const palette = (accent: string, light: boolean): string[] => {
  const red = accent.toLowerCase() === '#d72323';
  return Array.from({ length: SHADES }, (_, i) => {
    const d = i / (SHADES - 1);
    if (light) return mixEffortColor(accent, '#18181b', 0.1 + d * 0.35);
    // Near-black brands (Cursor, OpenCode) burn as white ash, or the fire would vanish on the dark panel.
    const base = parseInt(accent.slice(1, 3), 16) + parseInt(accent.slice(3, 5), 16) + parseInt(accent.slice(5, 7), 16) < 150 ? '#5c5e66' : accent;
    if (!red) return mixEffortColor(base, '#ffffff', d * d * 0.9);
    return d > 0.85 ? '#fff1c2' : d > 0.68 ? '#ffc061' : d > 0.48 ? '#ff7a2e' : d > 0.26 ? '#e8361f' : '#8f1712';
  });
};

export interface FireCanvasProps {
  /** 0 is out, 1 is full; it eases between values, so the fire grows and dies down. */
  intensity: number;
  /** How much heat the bottom row gets at `x` (0..1 across the canvas). */
  source: (x: number) => number;
  /** How fast heat cools per row at `x`: about 0.4 stays low, 0.15 rises high. */
  cooling: (x: number) => number;
  /** Multiplies a cell's opacity at (x, y), both 0..1, y from the top: keeps text clear. */
  fade?: (x: number, y: number) => number;
  /** A new value sets off a burst of heat and embers. */
  burst?: number;
  accent: string;
  cell?: { w: number; h: number; font: number };
  /** Space kept empty under the fire, in px. */
  floor?: number;
  /** Space above the fire that only embers fly through, in px; the fire itself is clipped below it. */
  ceiling?: number;
  /** Corner radius of the area the fire may fill. */
  radius?: number;
  /** Embers per second at full intensity. */
  embers?: number;
  opacity?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const FireCanvas: React.FC<FireCanvasProps> = (props) => {
  const { theme } = useTheme();
  const light = theme === 'light';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The loop reads the latest props from here, so they can change every render without restarting it.
  const live = useRef(props);
  live.current = props;
  const start = useRef<() => void>(() => {});
  const burstAt = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    const { w: cw, h: ch, font } = live.current.cell ?? { w: 5, h: 7, font: 8 };

    // Glyphs drawn once per shade, then copied: far cheaper than fillText per cell.
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const atlas = document.createElement('canvas');
    atlas.width = RAMP.length * cw * dpr;
    atlas.height = SHADES * ch * dpr;
    const a = atlas.getContext('2d')!;
    a.scale(dpr, dpr);
    a.font = `600 ${font}px "Geist Mono Variable", ui-monospace, monospace`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    const colors = palette(live.current.accent, light);
    colors.forEach((color, s) => {
      a.fillStyle = color;
      for (let g = 1; g < RAMP.length; g++) a.fillText(RAMP[g], g * cw + cw / 2, s * ch + ch / 2);
    });

    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let heat = new Float32Array(0);
    const embers: Ember[] = [];
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === width && rect.height === height) return;
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const { floor = 0, ceiling = 0 } = live.current;
      cols = Math.max(1, Math.ceil(width / cw));
      rows = Math.max(1, Math.ceil((height - floor - ceiling) / ch));
      heat = new Float32Array(cols * rows);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let level = 0;
    let boost = 0;
    let time = 0;
    let carry = 0;
    let spawn = 0;
    let sweep = 0;
    let lastBurst = burstAt.current;
    let last = 0;
    let raf = 0;
    let running = false;

    const stepFire = () => {
      const { source, cooling } = live.current;
      time += STEP;
      const power = level + boost;
      const bottom = (rows - 1) * cols;
      for (let c = 0; c < cols; c++) {
        const x = c / cols;
        // Slow waves make separate tongues of flame that lean and gutter; a little static keeps them alive.
        const wave = 0.5 + 0.5 * Math.sin(x * 34 + time * 2.7 + 2.4 * Math.sin(x * 9 - time * 1.3));
        const swell = 0.5 + 0.5 * Math.sin(x * 11 - time * 1.7);
        const flicker = 0.28 + 0.62 * wave * wave + 0.42 * swell + Math.random() * 0.16;
        // A new fire catches from the left.
        const lit = x <= sweep ? 1 : 0;
        heat[bottom + c] = Math.min(1.25, source(x) * flicker * power * lit);
      }
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < cols; c++) {
          const below = (r + 1) * cols;
          const drift = c + (Math.random() < 0.34 ? -1 : Math.random() < 0.5 ? 1 : 0);
          const n = heat[below + Math.max(0, Math.min(cols - 1, drift))];
          const side = heat[below + Math.max(0, Math.min(cols - 1, c + (time * 2 % 2 < 1 ? 1 : -1)))];
          const mixed = n * 0.8 + side * 0.2;
          // Cooling varies cell by cell, which breaks the rows up into licks of flame.
          heat[r * cols + c] = Math.max(0, mixed * (1 - cooling(c / cols) * (0.2 + Math.random() * 1.6)));
        }
      }
    };

    const addEmber = (x: number, y: number, fast = 1) => {
      if (embers.length >= MAX_EMBERS) embers.shift();
      embers.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 16 * fast,
        vy: -(26 + Math.random() * 44) * fast,
        age: 0,
        life: 0.7 + Math.random() * 1.1,
        phase: Math.random() * 6.3,
      });
    };

    const fireTop = () => (live.current.ceiling ?? 0);
    const draw = () => {
      const { fade, floor = 0, ceiling = 0, radius = 0, opacity = 1 } = live.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';

      ctx.save();
      if (radius > 0) {
        ctx.beginPath();
        ctx.roundRect(0, ceiling, width, height - ceiling - floor, radius);
        ctx.clip();
      }
      const top = fireTop();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = heat[r * cols + c];
          if (v < 0.07) continue;
          const d = Math.min(1, v);
          const g = Math.max(1, Math.min(RAMP.length - 1, Math.round(d * (RAMP.length - 1))));
          const s = Math.min(SHADES - 1, Math.floor(d * SHADES));
          const edge = fade ? fade((c + 0.5) / cols, (r + 0.5) / rows) : 1;
          if (edge <= 0.01) continue;
          ctx.globalAlpha = Math.min(1, 0.35 + d * 0.9) * edge * opacity;
          ctx.drawImage(atlas, g * cw * dpr, s * ch * dpr, cw * dpr, ch * dpr, c * cw, top + r * ch, cw, ch);
        }
      }
      ctx.restore();

      for (const e of embers) {
        const k = e.age / e.life;
        const s = Math.min(SHADES - 1, Math.floor((1 - k) * (SHADES - 1)));
        ctx.globalAlpha = (1 - k) * (k < 0.1 ? k * 10 : 1);
        ctx.fillStyle = colors[s];
        const size = e.life > 1.3 ? 2 : 1.5;
        ctx.fillRect(e.x + Math.sin(e.phase + e.age * 5) * 3, e.y, size, size);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || STEP);
      last = now;
      const { intensity, burst = 0, embers: rate = 0, ceiling = 0, floor = 0, source } = live.current;

      if (burst !== lastBurst) {
        lastBurst = burst;
        boost = 0.75;
        for (let i = 0; i < 26 && width; i++) {
          const x = Math.random();
          if (source(x) > 0.2) addEmber(x * width, height - floor - 2, 1.5);
        }
      }
      level += (intensity - level) * Math.min(1, dt * 3.2);
      boost *= Math.pow(0.08, dt);
      sweep = Math.min(1.05, sweep + dt * 1.6);

      carry += dt;
      while (carry >= STEP) {
        carry -= STEP;
        stepFire();
      }

      if (rate > 0 && width) {
        spawn += dt * rate * Math.max(0, level + boost);
        while (spawn >= 1) {
          spawn -= 1;
          const x = Math.random();
          const hot = heat[(rows - 1) * cols + Math.floor(x * cols)] ?? 0;
          if (hot > 0.45) addEmber(x * width, height - floor - 6 - Math.random() * ch * 3);
        }
      }
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.age += dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vy *= 1 - dt * 0.25;
        if (e.age >= e.life || e.y < -4) embers.splice(i, 1);
      }

      draw();

      const dead = intensity <= 0 && level < 0.02 && boost < 0.02 && embers.length === 0;
      if (dead) {
        running = false;
        sweep = 0;
        heat.fill(0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    start.current = () => {
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    if (live.current.intensity > 0) start.current();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      running = false;
    };
  }, [light, props.accent]);

  useEffect(() => {
    burstAt.current = props.burst ?? 0;
    if (props.intensity > 0) start.current();
  }, [props.intensity, props.burst]);

  return <canvas ref={canvasRef} aria-hidden className={`pointer-events-none ${props.className ?? ''}`} style={props.style} />;
};
