/**
 * Snow behind the chat, drawn on one canvas so React isn't involved per frame. The nearer flakes
 * settle on the chat box and on the greeting's logo and pile up there; the others pass behind.
 *
 * Consumed in ClaudeChatView, under the chat's content, while the header's snowflake is on.
 */
import React, { useEffect, useRef } from 'react';
import { useTheme } from '../../theme.js';

/** How deep the snow gets on the chat box, in px: less in a chat being read, where text ends right above it. */
const BOX_DEPTH = 15;
const BOX_DEPTH_QUIET = 6;
/** The flat tops of the logo's two upper triangles, in VulgrMark's 512 units, stroke included. */
const MARK_TOPS = [{ left: 26, right: 247 }, { left: 266, right: 487 }];
const MARK_TOP = 51;
const MARK_CORNER = 44;

/** Something snow settles on: a level top edge with rounded ends, in canvas coordinates. */
interface Ledge {
  id: string;
  left: number;
  top: number;
  width: number;
  corner: number;
  /** The deepest the snow gets on it. */
  depth: number;
}

interface Flake {
  x: number;
  y: number;
  /** 0 far to 1 near: near flakes are bigger, brighter and faster. */
  near: number;
  phase: number;
  lands: boolean;
}

/** Width of one column of settled snow: finer on something as small as the logo. */
const columnOf = (ledge: Ledge) => (ledge.width > 100 ? 4 : 1);

/** How far the ledge has curved down `x` px along it. */
const dropAt = (ledge: Ledge, x: number) => {
  const { corner } = ledge;
  const edge = Math.max(0, Math.min(x, ledge.width - x));
  return edge >= corner ? 0 : corner - Math.sqrt(corner * corner - (corner - edge) ** 2);
};

/** The deepest the snow may get `x` px along the ledge: nothing at the ends, slightly uneven between them. */
const depthAt = (ledge: Ledge, x: number) => {
  const { width, depth } = ledge;
  const t = Math.min(1, Math.max(0, (Math.min(x, width - x) - Math.min(5, width * 0.04)) / Math.min(40, width * 0.45)));
  return depth * t * t * (3 - 2 * t) * (0.8 + 0.13 * Math.sin(x * 0.019 + 1.3) + 0.07 * Math.sin(x * 0.053));
};

/** One flake settling `at` px along the ledge: a soft bump, smaller the deeper the snow already is. */
const settle = (ledge: Ledge, pile: Float32Array, at: number) => {
  const column = columnOf(ledge);
  const spread = Math.min(6, ledge.width / 4);
  const height = Math.min(2.2, ledge.width * 0.08);
  for (let i = Math.max(0, Math.ceil((at - spread * 2.5) / column)); i < pile.length && i * column <= at + spread * 2.5; i++) {
    const most = depthAt(ledge, i * column);
    if (pile[i] < most) pile[i] += height * Math.exp(-(((i * column - at) / spread) ** 2) / 2) * (1 - pile[i] / most);
  }
};

export const Snowfall: React.FC<{
  /** Fewer, fainter flakes, for a chat being read. */
  quiet: boolean;
  /** Something covers the chat: nothing is drawn, and the settled snow is kept. */
  paused: boolean;
}> = ({ quiet, paused }) => {
  const { theme } = useTheme();
  const light = theme === 'light';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const quietRef = useRef(quiet);
  quietRef.current = quiet;
  /** Height of the settled snow on each ledge, column by column. */
  const pilesRef = useRef(new Map<string, Float32Array>());

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || paused) return undefined;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    // White doesn't show on a light page: there the snow is a pale blue gray.
    const flakeColor = light ? '150, 173, 196' : '255, 255, 255';
    const [pileTop, pileBottom] = light ? ['#dbe6f0', '#bccddd'] : ['#ffffff', '#c9d4e2'];

    // One soft dot, scaled for every flake.
    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const d = dot.getContext('2d')!;
    const soft = d.createRadialGradient(16, 16, 0, 16, 16, 16);
    soft.addColorStop(0, `rgba(${flakeColor}, 1)`);
    soft.addColorStop(0.35, `rgba(${flakeColor}, 0.85)`);
    soft.addColorStop(1, `rgba(${flakeColor}, 0)`);
    d.fillStyle = soft;
    d.fillRect(0, 0, 32, 32);

    let width = 0;
    let height = 0;
    const flakes: Flake[] = [];
    const place = (f: Flake, y: number) => {
      f.x = Math.random() * (width + 40) - 20;
      f.y = y;
      f.near = Math.random();
      f.phase = Math.random() * 6.3;
      f.lands = f.near > 0.35;
      return f;
    };
    const resize = () => {
      const { width: w, height: h } = canvas.getBoundingClientRect();
      if (w === width && h === height) return;
      width = w;
      height = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const found: Record<string, Element | null> = {};
    /** Where an element is on the canvas now; the chat box moves as the text in it grows. */
    const rectOf = (selector: string, origin: DOMRect) => {
      if (!found[selector]?.isConnected) found[selector] = canvas.parentElement?.querySelector(selector) ?? null;
      const r = found[selector]?.getBoundingClientRect();
      return r?.width ? { left: r.left - origin.left, top: r.top - origin.top, width: r.width } : null;
    };
    const ledgesNow = (calm: boolean): Ledge[] => {
      const origin = canvas.getBoundingClientRect();
      const box = rectOf('.chat-composer', origin);
      const mark = rectOf('.chat-greeting .vulgr-mark', origin);
      const unit = (mark?.width ?? 0) / 512;
      return [
        // The corner is the box's rounded-2xl.
        ...(box ? [{ id: 'box', ...box, corner: 16, depth: calm ? BOX_DEPTH_QUIET : BOX_DEPTH }] : []),
        ...(mark ? MARK_TOPS.map(({ left, right }, i) => ({
          id: `mark-${i}`, left: mark.left + left * unit, top: mark.top + MARK_TOP * unit, width: (right - left) * unit,
          corner: MARK_CORNER * unit, depth: mark.width * 0.17,
        })) : []),
      ];
    };
    /** The snow settled on a ledge; on a resized one it is stretched along. */
    const pileOn = (ledge: Ledge) => {
      const old = pilesRef.current.get(ledge.id);
      const n = Math.ceil(ledge.width / columnOf(ledge)) + 1;
      if (old?.length === n) return old;
      const pile = Float32Array.from({ length: n }, (_, i) => old?.[Math.round((i / (n - 1)) * (old.length - 1))] ?? 0);
      pilesRef.current.set(ledge.id, pile);
      return pile;
    };
    /** Bumps slump into their neighbours, snow deeper than allowed melts back, and the rest is drawn. */
    const drawPile = (ledge: Ledge, pile: Float32Array, dt: number) => {
      const column = columnOf(ledge);
      const foot = ledge.top + ledge.corner;
      // Only what rises over the ledge shows: the box or logo itself covers the rest.
      const shade = ctx.createLinearGradient(0, ledge.top - ledge.depth, 0, foot);
      shade.addColorStop(0, pileTop);
      shade.addColorStop(1, pileBottom);
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(ledge.left, foot);
      for (let i = 0; i < pile.length; i++) {
        const x = Math.min(ledge.width, i * column);
        if (i > 0 && i < pile.length - 1) pile[i] += ((pile[i - 1] + pile[i + 1]) / 2 - pile[i]) * Math.min(1, dt * 0.8);
        if (pile[i] > depthAt(ledge, x) + 0.5) pile[i] = Math.max(0, pile[i] - dt * 3);
        ctx.lineTo(ledge.left + x, ledge.top + dropAt(ledge, x) - pile[i]);
      }
      ctx.lineTo(ledge.left + ledge.width, foot);
      ctx.fill();
    };

    let raf = 0;
    let last = performance.now();
    let time = Math.random() * 100;
    let shown = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      // Slow flakes look the same at 30 frames a second, for half the work.
      if (dt < 1 / 35) return;
      last = now;
      if (!width || !height) return;
      time += dt;
      shown = Math.min(1, shown + dt);
      const calm = quietRef.current;

      const wanted = Math.min(220, Math.round((width * height) / (calm ? 10000 : 5000)));
      while (flakes.length < wanted) flakes.push(place({} as Flake, Math.random() * height));
      if (flakes.length > wanted) flakes.length = wanted;

      const settled = ledgesNow(calm).map((ledge) => ({ ledge, pile: pileOn(ledge) }));
      const wind = 7 * Math.sin(time * 0.13) + 4 * Math.sin(time * 0.37);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.y += (22 + f.near * 50) * dt;
        f.x += (wind * (0.4 + f.near) + Math.sin(time * 0.9 + f.phase) * 9) * dt;
        if (f.y > height + 6 || f.x < -30 || f.x > width + 30) place(f, -6);
        for (const { ledge, pile } of f.lands ? settled : []) {
          const x = f.x - ledge.left;
          if (x <= 0 || x >= ledge.width) continue;
          const surface = ledge.top + dropAt(ledge, x) - pile[Math.round(x / columnOf(ledge))];
          if (f.y < surface || f.y > surface + 8) continue;
          settle(ledge, pile, x);
          place(f, -6);
          break;
        }
        const size = 3.5 + f.near ** 1.4 * 7.5;
        ctx.globalAlpha = (0.35 + f.near * 0.55) * (calm ? 0.6 : 1) * shown;
        ctx.drawImage(dot, f.x - size / 2, f.y - size / 2, size, size);
      }

      ctx.globalAlpha = 0.95 * shown;
      for (const { ledge, pile } of settled) drawPile(ledge, pile, dt);
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [light, paused]);

  return <canvas ref={canvasRef} aria-hidden data-snowfall className="pointer-events-none absolute inset-0 h-full w-full" />;
};
