/**
 * Snow behind the chat, drawn on one canvas so React isn't involved per frame. The nearer flakes
 * settle on the chat box and on the greeting's logo and pile up there; the others pass behind.
 *
 * It falls through the whole window, and the chat only shows its part of it: opening the sidebar covers some
 * snow and closing it uncovers what was falling there, instead of starting over in the new width.
 *
 * Something to find: hold the mouse down on an empty spot and the flakes gather into a snowball to throw. The
 * corners of the chat have someone living behind them (angryOctopus).
 *
 * Consumed in ClaudeChatView, under the chat's content, while the header's snowflake is on.
 */
import React, { useEffect, useRef } from 'react';
import { useAmbience } from '../../ambience.js';
import { useTheme } from '../../theme.js';
import type { AngryOctopusScene, Corner } from './angryOctopus.js';
import { SNOW_DARK, SNOW_LIGHT, SnowballPlay, type Room } from './snowball.js';

/** How deep the snow gets on the chat box, in px: less in a chat being read, where text ends right above it. */
const BOX_DEPTH = 15;
const BOX_DEPTH_QUIET = 6;
/** The flat tops of the logo's two upper triangles, in VulgrMark's 512 units, stroke included. */
const MARK_TOPS = [{ left: 26, right: 247 }, { left: 266, right: 487 }];
const MARK_TOP = 51;
const MARK_CORNER = 44;

/** Something snow settles on: a level top edge with rounded ends, in window coordinates. */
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
  /** 0 to 1 as it fades in, and back as there get to be fewer. */
  shown: number;
}

/** How long the mouse is held still before snow gathers in it, in ms: a shorter press, or a drag, is something else. */
const HOLD = 170;
/** How far from the hand flakes are drawn into the ball, and from a corner of the chat a ball wakes who lives there. */
const REACH = 190;
const CORNER_REACH = 190;
/** With nobody throwing, the octopus's drawing context is let go after this many seconds. */
const KEEP_SCENE = 20;
/** Where holding the mouse means something else already. */
const BUSY = 'a, button, input, textarea, select, summary, label, img, svg, video, pre, code, table, [role="button"], [role="link"], [role="menu"], [role="listbox"], [role="dialog"], [contenteditable], [draggable="true"], [data-calm], .chat-composer';

const isEmptySpot = (target: EventTarget | null) =>
  target instanceof HTMLElement && !target.closest(BUSY) && !Array.from(target.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());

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

/** The octopus that came out of a corner. */
interface Guest {
  corner: Corner;
  /** Seconds since it was hit. */
  t: number;
  /** It was hit again and is still red. */
  rage: number;
  thrown: boolean;
  /** Its head, in window coordinates, once it is out. */
  head?: { x: number; y: number };
}

export const Snowfall: React.FC<{
  /** Fewer, fainter flakes, for a chat being read. */
  quiet: boolean;
  /** Something covers the chat: nothing is drawn, and the snow stays as it is. */
  paused: boolean;
}> = ({ quiet, paused }) => {
  const { theme } = useTheme();
  const { octopusColor } = useAmbience();
  const light = theme === 'light';
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Over the chat, for the snowball and the octopus; empty until someone makes one. */
  const frontHostRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef({ quiet, octopusColor });
  liveRef.current = { quiet, octopusColor };
  /** Height of the settled snow on each ledge, column by column. */
  const pilesRef = useRef(new Map<string, Float32Array>());
  /** Kept here so that neither a pause nor another theme starts the snow over. */
  const flakesRef = useRef<Flake[]>([]);

  useEffect(() => {
    const host = hostRef.current;
    const area = host?.parentElement;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const frontHost = frontHostRef.current;
    const front = frontRef.current;
    const frontCtx = front?.getContext('2d');
    if (!host || !area || !canvas || !ctx || !frontHost || !front || !frontCtx || paused) return undefined;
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

    /** The window's size. The canvases are as big as it and stay put in it, so only resizing the window clears them. */
    let width = 0;
    let height = 0;
    let dpr = 1;
    /** The part of the window the chat is in. */
    let room: Room = { left: 0, right: 0, top: 0, bottom: 0 };
    const flakes = flakesRef.current;
    const place = (f: Flake, y: number) => {
      f.x = Math.random() * (width + 40) - 20;
      f.y = y;
      f.near = Math.random();
      f.phase = Math.random() * 6.3;
      f.lands = f.near > 0.35;
      return f;
    };
    const fit = (c: HTMLCanvasElement) => {
      const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      c.style.width = `${width}px`;
      c.style.height = `${height}px`;
    };
    /** Measures the chat and puts the canvases back over the window. */
    const measure = () => {
      const { left, right, top, bottom } = host.getBoundingClientRect();
      room = { left, right, top, bottom };
      const ratio = Math.max(1, window.devicePixelRatio || 1);
      if (width !== window.innerWidth || height !== window.innerHeight || dpr !== ratio) {
        [width, height, dpr] = [window.innerWidth, window.innerHeight, ratio];
        fit(canvas);
        if (front.width) fit(front);
      }
      for (const c of [canvas, front]) c.style.transform = `translate(${-left}px, ${-top}px)`;
    };

    const found: Record<string, Element | null> = {};
    /** Where an element is now; the chat box moves as the text in it grows. */
    const rectOf = (selector: string) => {
      if (!found[selector]?.isConnected) found[selector] = area.querySelector(selector);
      const r = found[selector]?.getBoundingClientRect();
      return r?.width ? { left: r.left, top: r.top, width: r.width } : null;
    };
    const ledgesNow = (calm: boolean): Ledge[] => {
      const box = rectOf('.chat-composer');
      const mark = rectOf('.chat-greeting .vulgr-mark');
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
      const pile = new Float32Array(n);
      for (let i = 0; old && i < n; i++) {
        const at = (i / (n - 1)) * (old.length - 1);
        const k = Math.min(old.length - 2, Math.floor(at));
        pile[i] = old[k] + (old[k + 1] - old[k]) * (at - k);
      }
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

    const play = new SnowballPlay(light ? SNOW_LIGHT : SNOW_DARK);
    /** Where the mouse is: what the octopus stares at, and throws at. */
    const pointer = { x: 0, y: 0 };
    let guest: Guest | undefined;
    let octopus: { canvas: HTMLCanvasElement; scene: AngryOctopusScene; module: typeof import('./angryOctopus.js'); warm: boolean } | undefined;
    let loading = false;
    let closed = false;
    let restless = 0;

    /** Gets the octopus ready while the ball is still in the hand. */
    const wake = async () => {
      if (octopus || loading) return;
      loading = true;
      try {
        const module = await import('./angryOctopus.js');
        if (closed) return;
        const view = document.createElement('canvas');
        view.style.position = 'absolute';
        const scene = module.AngryOctopusScene.create(view);
        if (!scene) return;
        frontHost.prepend(view);
        octopus = { canvas: view, scene, module, warm: false };
      } finally {
        loading = false;
      }
    };
    const sleep = () => {
      octopus?.scene.dispose();
      octopus?.canvas.remove();
      octopus = undefined;
      guest = undefined;
    };
    /** The octopus's square in its corner of the chat. */
    const sideNow = () => Math.round(Math.max(200, Math.min(460, (room.right - room.left) * 0.8, (room.bottom - room.top) * 0.72)));

    const moveGuest = (dt: number) => {
      if (!octopus || !guest) return;
      const { scene, module, canvas: view } = octopus;
      if (scene.status !== 'ready') {
        // Without it, a corner is only a corner.
        if (scene.status === 'failed') guest = undefined;
        return;
      }
      const { corner } = guest;
      const side = sideNow();
      const [left, top] = [corner.x < 0 ? room.left : room.right - side, corner.y > 0 ? room.top : room.bottom - side];
      if (view.width !== Math.round(side * dpr)) scene.resize(side, dpr);
      view.style.cssText = `position:absolute;width:${side}px;height:${side}px;left:${left - room.left}px;top:${top - room.top}px`;
      guest.t += dt;
      const from = guest.head ?? { x: left + side / 2, y: top + side / 2 };
      const look: [number, number] = [Math.max(-1, Math.min(1, (pointer.x - from.x) / 420)), Math.max(-1, Math.min(1, (from.y - pointer.y) / 420))];
      const { hand, head } = scene.draw(guest.t, { corner, look, rage: guest.rage, color: liveRef.current.octopusColor });
      guest.head = { x: left + head[0] * side, y: top + head[1] * side };
      if (guest.t >= module.SHAKE && guest.t < module.SHAKE + 0.45) {
        // What it shakes off flies to both sides.
        const r = side * 0.1;
        play.crumble(guest.head.x + (Math.random() - 0.5) * r * 2, guest.head.y - r * (0.3 + Math.random()), 110 * dt, Math.sin(guest.t * 34) * 260, -170);
      }
      if (guest.t >= module.THROW && !guest.thrown) {
        guest.thrown = true;
        const inside = (v: number, a: number, b: number) => Math.min(Math.max(v, Math.min(a + 130, (a + b) / 2)), Math.max(b - 130, (a + b) / 2));
        play.throwBack([left + hand[0] * side, top + hand[1] * side], [inside(pointer.x, room.left, room.right), inside(pointer.y, room.top, room.bottom)]);
      }
      if (guest.t >= module.END) {
        guest = undefined;
        view.style.display = 'none';
      }
    };

    const hitsGuest = (x: number, y: number) =>
      !!guest?.head && !!octopus && guest.t > 0.9 && guest.t < octopus.module.THROW + 1.4 && Math.hypot(x - guest.head.x, y - guest.head.y) < sideNow() * 0.17;

    /** Moves the ball on, and settles what it hit. */
    const movePlay = (dt: number, box: { ledge: Ledge; pile: Float32Array } | undefined) => {
      const shelf = box && { left: box.ledge.left + 8, right: box.ledge.left + box.ledge.width - 8, top: box.ledge.top };
      const burst = play.step(dt, room, shelf, hitsGuest);
      if (burst?.on === 'shelf' && box) {
        for (let i = 0; i < 26; i++) settle(box.ledge, box.pile, burst.x - box.ledge.left + (Math.random() + Math.random() - 1) * burst.r * 2.4);
      } else if (burst?.on === 'target' && guest && octopus) {
        guest = { ...guest, t: octopus.module.AGAIN, rage: 1, thrown: false };
      } else if (burst?.on === 'wall' && !guest) {
        const corner: Corner = { x: burst.x < (room.left + room.right) / 2 ? -1 : 1, y: burst.y < (room.top + room.bottom) / 2 ? 1 : -1 };
        const away = Math.hypot(burst.x - (corner.x < 0 ? room.left : room.right), burst.y - (corner.y > 0 ? room.top : room.bottom));
        if (away < CORNER_REACH) guest = { corner, t: 0, rage: 0, thrown: false };
      }
      moveGuest(dt);
      restless = play.idle && !guest ? restless + dt : 0;
      if (restless > KEEP_SCENE) sleep();
    };

    let time = Math.random() * 100;
    const draw = (dt: number) => {
      if (!width || !height || room.right <= room.left) return;
      const calm = liveRef.current.quiet;
      time += dt;

      const wanted = Math.min(300, Math.round((width * height) / (calm ? 10000 : 5000)));
      while (flakes.length < wanted) flakes.push({ ...place({} as Flake, Math.random() * height), shown: 0 });

      const settled = ledgesNow(calm).map((ledge) => ({ ledge, pile: pileOn(ledge) }));
      const wind = 7 * Math.sin(time * 0.13) + 4 * Math.sin(time * 0.37);
      const hand = play.ball && play.ball.held !== null ? play.ball : undefined;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      flakes.forEach((f, i) => {
        f.shown = Math.max(0, Math.min(1, f.shown + (i < wanted ? dt : -dt)));
        f.y += (22 + f.near * 50) * dt;
        f.x += (wind * (0.4 + f.near) + Math.sin(time * 0.9 + f.phase) * 9) * dt;
        if (hand) {
          const [dx, dy] = [hand.x - f.x, hand.y - f.y];
          const away = Math.hypot(dx, dy);
          if (away < hand.r + 5) {
            play.feed();
            Object.assign(place(f, -6), { shown: 0 });
          } else if (away < REACH) {
            const pull = Math.min(1, (90 + 620 * (1 - away / REACH)) * dt / away);
            f.x += dx * pull;
            f.y += dy * pull;
          }
        }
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
        if (f.x < room.left - size || f.x > room.right + size) return;
        ctx.globalAlpha = (0.35 + f.near * 0.55) * (calm ? 0.6 : 1) * f.shown;
        ctx.drawImage(dot, f.x - size / 2, f.y - size / 2, size, size);
      });
      while (flakes.length > wanted && !flakes[flakes.length - 1].shown) flakes.pop();

      ctx.globalAlpha = 0.95;
      for (const { ledge, pile } of settled) drawPile(ledge, pile, dt);
      ctx.globalAlpha = 1;

      if (!front.width) return;
      if (dt) movePlay(dt, settled.find(({ ledge }) => ledge.id === 'box'));
      play.drawSplashes(ctx, false);
      if (play.idle && !guest) {
        // Nothing left in front of the chat: the canvas gives its memory back.
        if (!octopus) front.width = front.height = 0;
        else frontCtx.clearRect(0, 0, front.width, front.height);
        return;
      }
      frontCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      frontCtx.clearRect(0, 0, width, height);
      play.draw(frontCtx, dot);
    };

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      // Slow flakes look the same at 30 frames a second, for half the work; a thrown ball needs them all.
      if (dt < 1 / 35 && (!front.width || (play.idle && !guest))) return;
      last = now;
      if (octopus && !octopus.warm && octopus.scene.status === 'ready') {
        // Drawn once while it is still out of sight, so that nothing waits for it when a corner is hit.
        octopus.warm = true;
        octopus.scene.resize(1, 1);
        octopus.scene.draw(0, { corner: { x: -1, y: -1 }, look: [0, 0], rage: 0, color: liveRef.current.octopusColor });
      }
      measure();
      draw(dt);
    };
    // Runs once the new size is laid out and before it is shown, so the snow never lags behind the sidebar.
    const refit = () => {
      measure();
      draw(0);
    };
    refit();
    const observer = new ResizeObserver(refit);
    observer.observe(host);
    raf = requestAnimationFrame(frame);

    let holding = 0;
    let pressed: { x: number; y: number } | undefined;
    const letGo = () => {
      window.clearTimeout(holding);
      pressed = undefined;
      area.removeAttribute('data-throwing');
      play.release();
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || play.ball || !isEmptySpot(e.target)) return;
      pressed = { x: e.clientX, y: e.clientY };
      [pointer.x, pointer.y] = [e.clientX, e.clientY];
      holding = window.setTimeout(() => {
        if (!pressed) return;
        fit(front);
        window.getSelection()?.removeAllRanges();
        area.setAttribute('data-throwing', '');
        play.grab(pointer.x, pointer.y);
        void wake();
      }, HOLD);
    };
    const onMove = (e: PointerEvent) => {
      [pointer.x, pointer.y] = [e.clientX, e.clientY];
      if (!pressed) return;
      if (play.ball) play.carry(e.clientX, e.clientY);
      else if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 5) letGo();
    };
    area.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', letGo);
    window.addEventListener('pointercancel', letGo);
    window.addEventListener('blur', letGo);
    return () => {
      closed = true;
      letGo();
      cancelAnimationFrame(raf);
      observer.disconnect();
      area.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', letGo);
      window.removeEventListener('pointercancel', letGo);
      window.removeEventListener('blur', letGo);
      sleep();
      front.width = front.height = 0;
    };
  }, [light, paused]);

  return (
    <>
      <div ref={hostRef} aria-hidden data-snowfall className="pointer-events-none absolute inset-0 overflow-hidden">
        <canvas ref={canvasRef} className="absolute left-0 top-0 max-w-none" />
      </div>
      <div ref={frontHostRef} aria-hidden data-snowball className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        <canvas ref={frontRef} width={0} height={0} className="absolute left-0 top-0 max-w-none" />
      </div>
    </>
  );
};
