/**
 * A snowball: gathered in the hand, thrown, and bursting on whatever it hits. Coordinates are CSS px.
 * The ball and the splashes are lit pixel by pixel on small canvases, so they read as lumps of snow, not as dots.
 *
 * Snowfall moves and draws it in its own frame loop.
 */

/** How big a ball gets, and how big it must be to hold together when let go. */
export const BALL_MOST = 25;
const BALL_LEAST = 10;
const GRAVITY = 1700;
const FASTEST = 3400;

type Rgb = [number, number, number];
/** Lit and shaded snow; on a light page it needs more shade to show. */
export interface SnowTone { lit: Rgb; shade: Rgb }
export const SNOW_DARK: SnowTone = { lit: [255, 255, 255], shade: [112, 136, 176] };
export const SNOW_LIGHT: SnowTone = { lit: [246, 250, 255], shade: [112, 140, 178] };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise in space, 0..1. */
const noise = (x: number, y: number, z: number) => {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let [u, v, w] = [x - i, y - j, z - k];
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  w = w * w * (3 - 2 * w);
  const row = (b: number, c: number) => {
    const p = hash(i, j + b, k + c);
    return p + (hash(i + 1, j + b, k + c) - p) * u;
  };
  const near = row(0, 0) + (row(1, 0) - row(0, 0)) * v;
  return near + (row(0, 1) + (row(1, 1) - row(0, 1)) * v - near) * w;
};

const LIGHT = [-0.48, -0.68, 0.56];
/** Snow of a tone, lit by `amount` 0..1, into a pixel. */
const paint = (data: Uint8ClampedArray, i: number, { lit, shade }: SnowTone, amount: number, alpha: number) => {
  for (let c = 0; c < 3; c++) data[i + c] = shade[c] + (lit[c] - shade[c]) * amount;
  data[i + 3] = alpha * 255;
};

/** Draws a lumpy ball, turned by `roll` and `tilt`, to fill `canvas`. */
function drawBall(canvas: HTMLCanvasElement, tone: SnowTone, roll: number, tilt: number, own: number) {
  const n = canvas.width;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(n, n);
  const [cr, sr, ct, st] = [Math.cos(roll), Math.sin(roll), Math.cos(tilt), Math.sin(tilt)];
  const lump = (x: number, y: number, z: number) => {
    // The ball's own side of this place, so the lumps turn with it.
    const [a, b] = [x * cr + y * sr, -x * sr + y * cr];
    const [c, d] = [b * ct + z * st, -b * st + z * ct];
    return 0.65 * noise(a * 2.6 + own, c * 2.6, d * 2.6) + 0.35 * noise(a * 7 + own, c * 7, d * 7);
  };
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      const x = ((px + 0.5) / n) * 2 - 1;
      const y = ((py + 0.5) / n) * 2 - 1;
      const r = Math.hypot(x, y);
      if (r > 1) continue;
      const z = Math.sqrt(1 - r * r);
      const h = lump(x, y, z);
      const alpha = smooth(0, 3 / n, 0.86 + 0.13 * h - r);
      if (!alpha) continue;
      const e = 0.05;
      const [gx, gy] = [(lump(x + e, y, z) - h) / e, (lump(x, y + e, z) - h) / e];
      let [nx, ny, nz] = [x - gx * 0.34, y - gy * 0.34, z];
      const l = Math.hypot(nx, ny, nz) || 1;
      [nx, ny, nz] = [nx / l, ny / l, nz / l];
      const day = clamp((nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) * 0.72 + 0.36);
      paint(image.data, (py * n + px) * 4, tone, clamp(day * (0.72 + 0.42 * h) + 0.1 * (1 - z) * (1 - z)), alpha);
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** A burst of snow seen from the front, `size` px wide: a thick middle, lumps flung outward, and crumbs. */
function makeSplash(size: number, tone: SnowTone): HTMLCanvasElement {
  const n = Math.round(size);
  const blobs: { x: number; y: number; r: number }[] = [];
  const put = (a: number, far: number, r: number) => blobs.push({ x: Math.cos(a) * far, y: Math.sin(a) * far, r });
  // A clod that broke up in the middle.
  for (let i = 0; i < 16; i++) put(Math.random() * 6.3, Math.random() ** 0.7 * 0.27, 0.07 + Math.random() * 0.09);
  // Flung out along rays of every length, each one thinning into loose crumbs.
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
    const far = 0.3 + Math.random() ** 2.2 * 0.6;
    for (let at = 0.2; at < far; at += 0.035 + at * 0.05) put(a + (Math.random() - 0.5) * 0.06, at, (0.062 * (1 - at / (far + 0.12)) + 0.012) * (0.6 + Math.random() * 0.7));
    for (let k = 0; k < 3; k++) put(a + (Math.random() - 0.5) * 0.3, Math.min(0.96, far + 0.04 + Math.random() * 0.25), 0.008 + Math.random() ** 2 * 0.026);
  }
  const depth = new Float32Array(n * n);
  for (const { x, y, r } of blobs) {
    const reach = r * 1.7;
    const from = (v: number) => clamp(Math.floor(((v - reach + 1) / 2) * n), 0, n);
    const to = (v: number) => clamp(Math.ceil(((v + reach + 1) / 2) * n), 0, n);
    for (let py = from(y); py < to(y); py++) {
      for (let px = from(x); px < to(x); px++) {
        const d = Math.hypot(((px + 0.5) / n) * 2 - 1 - x, ((py + 0.5) / n) * 2 - 1 - y) / reach;
        if (d < 1) depth[py * n + px] += (1 - d * d) ** 2 * (0.22 + r * 2.6);
      }
    }
  }
  const seed = Math.random() * 99;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(n, n);
  const at = (px: number, py: number) => {
    const d = depth[clamp(py, 0, n - 1) * n + clamp(px, 0, n - 1)];
    return d && Math.min(1, d) * (0.62 + 0.5 * noise((px / n) * 26 + seed, (py / n) * 26, 3) + 0.18 * noise((px / n) * 70, (py / n) * 70, seed));
  };
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      const h = at(px, py);
      if (h < 0.12) continue;
      const [gx, gy] = [(at(px + 1, py) - at(px - 1, py)) * n * 0.035, (at(px, py + 1) - at(px, py - 1)) * n * 0.035];
      const l = Math.hypot(gx, gy, 1);
      const day = clamp(((-gx * LIGHT[0] - gy * LIGHT[1] + LIGHT[2]) / l) * 0.72 + 0.36);
      paint(image.data, (py * n + px) * 4, tone, day * (0.8 + 0.25 * h), smooth(0.12, 0.42, h) * 0.97);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

interface Bit { x: number; y: number; vx: number; vy: number; size: number; age: number; life: number; look: number; heavy: boolean }
interface Splash { image: HTMLCanvasElement; x: number; y: number; size: number; age: number; life: number; slide: number;
  /** On the glass in front of the chat, not on the wall behind it. */
  front: boolean }

interface Ball { x: number; y: number; vx: number; vy: number; r: number; roll: number; tilt: number; held: number | null; image: HTMLCanvasElement; own: number }
/** A ball on its way to the glass between the chat and whoever threw the first one. */
interface Return { from: [number, number]; to: [number, number]; age: number; size: number; ball: HTMLCanvasElement; splash: HTMLCanvasElement }

/** Where the ball can go, in the same px. */
export interface Room { left: number; right: number; top: number; bottom: number }
export interface Shelf { left: number; right: number; top: number }

const RETURN_TIME = 0.36;

export class SnowballPlay {
  ball?: Ball;
  private bits: Bit[] = [];
  private splashes: Splash[] = [];
  private returning?: Return;
  private crumbs: HTMLCanvasElement[] = [];
  private hand: { x: number; y: number; at: number }[] = [];

  constructor(readonly tone: SnowTone) {
    for (let i = 0; i < 5; i++) {
      const crumb = document.createElement('canvas');
      crumb.width = crumb.height = 26;
      drawBall(crumb, tone, i * 1.3, i, i * 17);
      this.crumbs.push(crumb);
    }
  }

  get idle() {
    return !this.ball && !this.returning && !this.bits.length && !this.splashes.length;
  }

  /** Starts a ball under the pointer. */
  grab(x: number, y: number) {
    const image = document.createElement('canvas');
    image.width = image.height = 72;
    this.ball = { x, y, vx: 0, vy: 0, r: 2, roll: 0, tilt: 0, held: 0, image, own: Math.random() * 50 };
    this.hand = [{ x, y, at: performance.now() }];
  }

  /** A flake that reached the ball in the hand makes it grow faster. */
  feed() {
    if (this.ball && this.ball.held !== null) this.ball.held += 0.035;
  }

  /** The pointer moved with the ball in it. */
  carry(x: number, y: number) {
    this.hand.push({ x, y, at: performance.now() });
    if (this.hand.length > 12) this.hand.shift();
  }

  /** Lets go: it flies on as fast as the hand moved, or falls apart when there is too little of it. */
  release() {
    const { ball } = this;
    if (!ball || ball.held === null) return;
    ball.held = null;
    if (ball.r < BALL_LEAST) {
      this.crumble(ball.x, ball.y, ball.r * 0.8, 0, 0);
      this.ball = undefined;
      return;
    }
    const now = performance.now();
    const last = this.hand[this.hand.length - 1];
    const first = this.hand.find((p) => now - p.at < 90) ?? last;
    const seconds = Math.max(0.016, (last.at - first.at) / 1000);
    let [vx, vy] = now - last.at > 90 ? [0, 0] : [(last.x - first.x) / seconds, (last.y - first.y) / seconds];
    const fast = Math.hypot(vx, vy);
    if (fast > FASTEST) [vx, vy] = [(vx / fast) * FASTEST, (vy / fast) * FASTEST];
    ball.vx = vx;
    ball.vy = vy;
  }

  /** Snow that comes off something: `amount` says how much, vx and vy the way it is thrown. */
  crumble(x: number, y: number, amount: number, vx: number, vy: number) {
    for (let i = 0; i < amount * 1.7; i++) {
      const a = Math.random() * Math.PI * 2;
      const fast = Math.random() ** 1.6 * (70 + amount * 15);
      const heavy = Math.random() < 0.55;
      this.bits.push({
        x: x + Math.cos(a) * amount * 0.4, y: y + Math.sin(a) * amount * 0.4, vx: Math.cos(a) * fast + vx, vy: Math.sin(a) * fast + vy,
        size: heavy ? 2 + Math.random() ** 2 * 8 : 14 + Math.random() * 30, age: 0, life: heavy ? 1.6 : 0.5 + Math.random() * 0.6, look: Math.floor(Math.random() * 5), heavy,
      });
    }
  }

  /** A burst stuck to something; it slides and melts. */
  private stick(x: number, y: number, size: number, life: number, slide: number, front: boolean, image = makeSplash(size, this.tone)) {
    this.splashes.push({ image, x, y, size, age: 0, life, slide, front });
  }

  private burst(ball: Ball, stuck: boolean) {
    this.ball = undefined;
    this.crumble(ball.x, ball.y, ball.r, -ball.vx * 0.12, -Math.abs(ball.vy) * 0.1);
    if (stuck) this.stick(ball.x, ball.y, ball.r * 5.4, 3.2, 10, false);
  }

  /** Someone throws one back: it grows from `from` until it hits the glass at `to`. */
  throwBack(from: [number, number], to: [number, number]) {
    const ball = document.createElement('canvas');
    ball.width = ball.height = 150;
    drawBall(ball, this.tone, 1, 0.5, 7);
    this.returning = { from, to, age: 0, size: 250, ball, splash: makeSplash(250, this.tone) };
  }

  /**
   * Moves everything on. `hits` is asked whether something is in the ball's way before the walls are; the
   * result says what the ball burst on, if it did.
   */
  step(dt: number, room: Room, shelf: Shelf | undefined, hits: (x: number, y: number) => boolean): { on: 'wall' | 'shelf' | 'target'; x: number; y: number; r: number } | undefined {
    let burst: ReturnType<SnowballPlay['step']>;
    const { ball } = this;
    if (ball && ball.held !== null) {
      ball.held += dt;
      ball.r = 2 + (BALL_MOST - 2) * (1 - Math.exp(-ball.held / 0.6));
      const hand = this.hand[this.hand.length - 1];
      const [dx, dy] = [(hand.x - ball.x) * Math.min(1, dt * 26), (hand.y - ball.y) * Math.min(1, dt * 26)];
      ball.x += dx;
      ball.y += dy;
      // Patted round while it grows, and rolled along as it is carried.
      ball.roll += dx / ball.r + dt * 1.2 * Math.exp(-ball.held);
      ball.tilt += dy / ball.r + dt * 0.8 * Math.exp(-ball.held);
    } else if (ball) {
      const steps = Math.max(1, Math.ceil((Math.hypot(ball.vx, ball.vy) * dt) / 12));
      for (let i = 0; i < steps && !burst; i++) {
        const h = dt / steps;
        const above = ball.y + ball.r <= (shelf?.top ?? 0) + 2;
        ball.vy += GRAVITY * h;
        ball.x += ball.vx * h;
        ball.y += ball.vy * h;
        const [x, y] = [clamp(ball.x, room.left, room.right), clamp(ball.y, room.top, room.bottom)];
        if (hits(ball.x, ball.y)) burst = { on: 'target', x: ball.x, y: ball.y, r: ball.r };
        else if (shelf && above && ball.y + ball.r > shelf.top && ball.x > shelf.left && ball.x < shelf.right) burst = { on: 'shelf', x: ball.x, y: shelf.top, r: ball.r };
        else if (ball.x - ball.r * 0.5 < room.left || ball.x + ball.r * 0.5 > room.right || ball.y - ball.r * 0.5 < room.top || ball.y + ball.r * 0.5 > room.bottom) burst = { on: 'wall', x, y, r: ball.r };
      }
      ball.roll += (ball.vx / ball.r) * dt * 0.25;
      ball.tilt += (ball.vy / ball.r) * dt * 0.25;
      if (burst) {
        [ball.x, ball.y] = [burst.x, burst.y];
        this.burst(ball, burst.on === 'wall');
      } else if (Math.random() < dt * 60) {
        this.bits.push({ x: ball.x, y: ball.y, vx: ball.vx * 0.2, vy: ball.vy * 0.2, size: 2 + Math.random() * 12, age: 0, life: 0.5, look: 0, heavy: Math.random() < 0.4 });
      }
    }
    const back = this.returning;
    if (back) {
      back.age += dt;
      if (back.age >= RETURN_TIME) {
        this.returning = undefined;
        this.stick(back.to[0], back.to[1], back.size, 2.6, 46, true, back.splash);
        this.crumble(back.to[0], back.to[1], 34, 0, -40);
      }
    }
    for (const b of this.bits) {
      b.age += dt;
      b.vy += (b.heavy ? GRAVITY * 0.75 : 60) * dt;
      const brake = Math.exp(-dt * (b.heavy ? 0.6 : 4.5));
      b.vx *= brake;
      b.vy *= brake;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (!b.heavy) b.size += dt * 26;
    }
    this.bits = this.bits.filter((b) => b.age < b.life && b.y < room.bottom + 20);
    for (const s of this.splashes) {
      s.age += dt;
      // It sticks for a moment before it starts to slip.
      s.y += s.slide * smooth(0.25, 1.4, s.age) * dt;
    }
    this.splashes = this.splashes.filter((s) => s.age < s.life);
    return burst;
  }

  /** What sticks to the wall behind the chat, or to the glass in front of it. */
  drawSplashes(ctx: CanvasRenderingContext2D, front: boolean) {
    for (const s of this.splashes) {
      if (s.front !== front) continue;
      const pop = 0.72 + 0.28 * smooth(0, 0.09, s.age);
      const slump = 1 + 0.16 * smooth(0.3, s.life, s.age) * Math.min(1, s.slide / 20);
      ctx.globalAlpha = 1 - smooth(s.life * 0.5, s.life, s.age);
      ctx.drawImage(s.image, s.x - (s.size * pop) / 2, s.y - (s.size * pop) / 2, s.size * pop, s.size * pop * slump);
    }
    ctx.globalAlpha = 1;
  }

  /** Everything in the air; `soft` is a blurred dot, for the powder. */
  draw(ctx: CanvasRenderingContext2D, soft: CanvasImageSource) {
    this.drawSplashes(ctx, true);
    for (const b of this.bits) {
      const left = 1 - b.age / b.life;
      ctx.globalAlpha = b.heavy ? Math.min(1, left * 3) : left * 0.3;
      ctx.drawImage(b.heavy ? this.crumbs[b.look] : soft, b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
    }
    ctx.globalAlpha = 1;
    const { ball, returning } = this;
    if (ball) {
      drawBall(ball.image, this.tone, ball.roll, ball.tilt, ball.own);
      ctx.drawImage(ball.image, ball.x - ball.r, ball.y - ball.r, ball.r * 2, ball.r * 2);
    }
    if (returning) {
      // Coming at the viewer: slow to grow at first, then all at once.
      const t = returning.age / RETURN_TIME;
      const near = 1 / (1 - 0.86 * t);
      const r = 13 * near;
      const x = returning.from[0] + (returning.to[0] - returning.from[0]) * t;
      const y = returning.from[1] + (returning.to[1] - returning.from[1]) * t - Math.sin(Math.PI * t) * 46;
      ctx.drawImage(returning.ball, x - r, y - r, r * 2, r * 2);
    }
  }
}
