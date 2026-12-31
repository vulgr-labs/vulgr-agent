/**
 * How a few octopuses swim about, without anything about drawing them.
 *
 * An octopus swims mantle first. It squeezes water out of the mantle and shoots forward with its arms
 * drawn together behind it, glides while the water slows it, and lets the arms loosen as the mantle fills
 * again. Now and then it stops to hang upright with its arms spread, sinking a little between weak strokes.
 *
 * The arms remember: each point along one takes the turn and spread the body had a moment earlier, longer
 * ago the further out it is, which is what makes them stream and whip through the water.
 */

export type Vec = [number, number, number];

export const ARMS = 8;
/** Points along each arm. */
export const NODES = 40;
/** Numbers per point: where it is, which way the arm runs there, and which way its back faces. */
export const NODE_SIZE = 9;

const ARM_LENGTH = 4.3;
/** Seconds the end of an arm trails the body by, for an octopus of size 1. */
const TRAIL = 2;
const STEP = 1 / 60;
const MEMORY = 180;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec): Vec => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** What the arms need to know of a past moment. */
interface Moment {
  x: Vec;
  y: Vec;
  z: Vec;
  /** 0 with the arms drawn together, 1 with them spread wide. */
  open: number;
  /** 0 hanging still, 1 at full speed. */
  pace: number;
}

/** Half the width and height of the water in view, and the part of it that lies behind something. */
export interface Waters {
  x: number;
  y: number;
  hidden?: { left: number; right: number; top: number; bottom: number };
}

/** One octopus on its own instead of the shoal: it swims up from below, keeps to a place, and can be sent off. */
export interface Lead {
  /** Where it keeps to, from -1 to 1 across and up the water in view. */
  x: number;
  y: number;
  size: number;
  /** Off it goes, up and out of sight. */
  leaving?: boolean;
  /** In its place from the start and not moving, for someone whose system asks for less motion. */
  still?: boolean;
}
/** How near the viewer it stays. */
const LEAD_DEPTH = 0.3;

/** Whether something at this place would be mostly out of sight behind what covers the water. */
const isHidden = (x: number, y: number, { hidden: h }: Waters) =>
  !!h && x > h.left - 0.3 && x < h.right + 0.3 && y > h.bottom - 0.6 && y < h.top + 0.4;

export class Octopus {
  at: Vec;
  /** 1 with a full mantle, less while it squeezes the water out. */
  squeeze = 1;
  readonly size: number;
  /** Tells one from another where chance would otherwise repeat. */
  readonly own: number;
  private velocity: Vec = [0, 0, 0];
  private heading: Vec;
  private turning: Vec = [0, 0, 0];
  private goal: Vec = [0, 0, 0];
  private goalFor = 0;
  /** Where it is in the current stroke, 0..1. */
  private stroke: number;
  private pause = 0;
  /** 1 going somewhere, 0 hanging in place; `wants` is what it is changing to. */
  private going = 1;
  private wants = 1;
  private moodFor: number;
  private open = 0.3;
  private time: number;
  /** How far the bends have travelled down the arms: faster the faster it swims. */
  private wave = 0;
  private readonly memory: Moment[] = [];
  private now = 0;
  /** The place a lead keeps to. */
  private post?: Vec;
  private leaving = false;

  constructor(private readonly random: () => number, waters: Waters, place: number, count: number, lead?: Lead) {
    this.size = lead?.size ?? mix(0.36, 0.6, random());
    this.own = random() * 100;
    // Spread over the water to begin with, each heading its own way.
    this.at = [mix(-1, 1, (place + 0.2 + 0.6 * random()) / count) * waters.x, mix(-0.85, 0.85, random()) * waters.y, mix(-1.8, 0.5, random())];
    const a = random() * Math.PI * 2;
    this.heading = unit([Math.cos(a), Math.sin(a) * 0.6, 0]);
    this.stroke = random();
    this.moodFor = 3 + random() * 10;
    this.time = random() * 50;
    if (lead) {
      // Out of sight below and on its way up, or already hanging in its place.
      this.heading = [0, 1, 0];
      this.going = this.wants = lead.still ? 0 : 1;
      this.follow(lead, waters);
      this.at = lead.still ? [...this.post!] : [this.post![0], -waters.y - 1.9 * this.size, LEAD_DEPTH];
    }
  }

  /** Takes a lead's orders: a new place to keep to, or to leave. */
  follow({ x, y, leaving = false, still }: Lead, waters: Waters) {
    const post: Vec = [x * waters.x, y * waters.y, LEAD_DEPTH];
    if (this.post && Math.hypot(post[0] - this.post[0], post[1] - this.post[1]) > 0.3) this.wants = 1;
    this.post = post;
    if (still) this.at = [...post];
    if (leaving && !this.leaving) {
      // One strong stroke, right now.
      this.stroke = 0;
      this.pause = 0;
      this.going = 1;
    }
    this.leaving = leaving;
  }

  /** What a lead does instead of picking goals and moods of its own; returns how much harder it swims. */
  private keepToPost(post: Vec): number {
    const { at, velocity: v } = this;
    this.goal = this.leaving ? [at[0], at[1] + 10, at[2]] : post;
    this.goalFor = this.moodFor = 1;
    if (this.leaving) {
      this.wants = 1;
      return 4.5;
    }
    const far = Math.hypot(post[0] - at[0], post[1] - at[1]);
    if (far < 0.6) this.wants = 0;
    else if (far > 2.2) this.wants = 1;
    // The water carries it there too and holds it, so it settles without having to turn around.
    for (let k = 0; k < 3; k++) v[k] += ((post[k] - at[k]) * 0.9 - v[k] * 0.9) * STEP;
    // It swims as hard as it still has to rise.
    return clamp(0.35 + 0.45 * (post[1] - at[1]), 0.1, 1.7);
  }

  /** The body's axes now: y runs to the tip of the mantle, z out of the side the eyes are on. */
  get axes(): Moment {
    return this.memory[this.now];
  }

  private chooseGoal(waters: Waters, others: Octopus[]) {
    // Of a few places, one in plain sight and furthest from where the others are and are going.
    let best = -Infinity;
    for (let i = 0; i < 8; i++) {
      const p: Vec = [mix(-1.1, 1.1, this.random()) * waters.x, mix(-0.95, 0.95, this.random()) * waters.y, mix(-1.8, 0.6, this.random())];
      const room = Math.min(3, Math.hypot(p[0] - this.at[0], p[1] - this.at[1]))
        + others.reduce((least, o) => (o === this ? least : Math.min(least, Math.hypot(p[0] - o.at[0], p[1] - o.at[1]), Math.hypot(p[0] - o.goal[0], p[1] - o.goal[1]))), 3)
        - (isHidden(p[0], p[1], waters) ? 10 : 0);
      if (room > best) {
        best = room;
        this.goal = p;
      }
    }
    this.goalFor = 9 + this.random() * 6;
  }

  step(waters: Waters, others: Octopus[]) {
    this.time += STEP;
    this.goalFor -= STEP;
    this.moodFor -= STEP;
    const { at, velocity: v, post } = this;
    const effort = post ? this.keepToPost(post) : 1;
    const away: Vec = [this.goal[0] - at[0], this.goal[1] - at[1], this.goal[2] - at[2]];
    if (!post && (this.goalFor <= 0 || Math.hypot(away[0], away[1]) < 0.8)) this.chooseGoal(waters, others);
    if (this.moodFor <= 0) {
      // It only stops where all of it can be seen: the mantle stands above `at`, the arms hang below.
      const inView = Math.abs(at[0]) < waters.x * 0.8 && at[1] < waters.y - 2 * this.size && at[1] > -waters.y * 0.6
        && !isHidden(at[0], at[1], waters);
      this.wants = this.wants === 1 && inView && this.random() < 0.6 ? 0 : 1;
      this.moodFor = this.wants ? 8 + this.random() * 10 : 5 + this.random() * 6;
    }
    this.going += (this.wants - this.going) * STEP * 0.9;
    const { going } = this;

    // Strokes: quick ones on the way somewhere, slow and weak ones to stay up, with an uneven rest between them.
    if (this.pause > 0) this.pause -= STEP;
    else this.stroke += STEP / mix(3.4, 1.9 + this.size, going);
    if (this.stroke >= 1) {
      this.stroke = 0;
      this.pause = this.random() * mix(1.2, 0.7, going);
    }
    const p = this.stroke;
    const jet = p < 0.2 ? Math.sin((Math.PI * p) / 0.2) : 0;
    const squeezed = smooth(0, 0.18, p) * (1 - smooth(0.34, 0.95, p));
    this.squeeze = 1 - 0.2 * squeezed * mix(0.6, 1, going) + 0.02 * Math.sin(this.time * 2.3 + this.own);

    // It leans into where it wants to go, away from the others, and upright when it hangs.
    let wish = unit(away);
    for (const o of others) {
      if (o === this) continue;
      const d: Vec = [at[0] - o.at[0], at[1] - o.at[1], 0];
      const near = 1.4 + this.size + o.size - Math.hypot(d[0], d[1]);
      if (near > 0) {
        const u = unit(d);
        wish = [wish[0] + u[0] * near * 1.6, wish[1] + u[1] * near * 1.6, wish[2]];
      }
    }
    // A lead never dives head first.
    if (post) wish = [wish[0], Math.max(1.3, wish[1]), wish[2]];
    const idle: Vec = [0.35 * Math.sin(this.time * 0.37 + this.own), 1, 0.25];
    const aim = unit([
      mix(idle[0], wish[0] + 0.22 * Math.sin(this.time * 0.8 + this.own), going),
      mix(idle[1], wish[1] + 0.22 * Math.cos(this.time * 0.67 + this.own * 2), going),
      mix(idle[2], clamp(wish[2], -0.35, 0.35), going),
    ]);
    // Turning is a push against the water too: it builds up and dies away.
    let pull = cross(this.heading, aim);
    if (dot(this.heading, aim) < -0.8) pull = [pull[0], pull[1], pull[2] + 0.6];
    const strength = mix(1.4, 2.4 + 2.5 * jet, going);
    for (let k = 0; k < 3; k++) this.turning[k] += (pull[k] * strength - this.turning[k] * 2.2) * STEP;
    const spin = cross(this.turning, this.heading);
    this.heading = unit([this.heading[0] + spin[0] * STEP, this.heading[1] + spin[1] * STEP, this.heading[2] + spin[2] * STEP]);

    // Thrust along the body; the water brakes it less along its length than across it.
    const y = this.heading;
    const thrust = jet * mix(1.5, 7.2, going) * (0.75 + 0.5 * this.size) * effort;
    const ahead = dot(v, y);
    for (let k = 0; k < 3; k++) {
      const across = v[k] - ahead * y[k];
      v[k] += (y[k] * (thrust - ahead * 0.95) - across * 2.4) * STEP;
    }
    v[1] -= (1 - going) * 0.22 * STEP;
    for (let k = 0; k < 3; k++) at[k] += v[k] * STEP;
    at[2] = clamp(at[2], -2.2, 0.8);

    const pace = clamp(ahead / 1.3);
    this.wave += mix(1.3, 3.4, pace) * STEP;
    // Streaming behind on the way, loosening as the mantle fills; spread like a parachute when hanging.
    const loosen = smooth(0.4, 0.85, p) * (1 - smooth(0.94, 1, p));
    const hanging = 0.95 - 0.62 * smooth(0, 0.16, p) * (1 - smooth(0.3, 0.8, p));
    const spread = mix(hanging, 0.05 + 0.3 * loosen, smooth(0.15, 0.85, going));
    this.open += (spread - this.open) * STEP * (spread < this.open ? 7 : 2.6);

    // The side with the eyes stays up and toward the viewer.
    const sky = unit([0.45 * Math.sin(this.time * 0.29 + this.own * 3), 0.55, 0.85]);
    const lift = dot(sky, y);
    const z = unit([sky[0] - lift * y[0], sky[1] - lift * y[1], sky[2] - lift * y[2]]);
    this.now = this.memory.length < MEMORY ? this.memory.length : (this.now + 1) % MEMORY;
    this.memory[this.now] = { x: cross(y, z), y: [...y], z, open: this.open, pace };
  }

  /** The moment `ago` seconds back. */
  private recall(ago: number): Moment {
    const back = Math.min(this.memory.length - 1, Math.round(ago / STEP));
    return this.memory[(this.now - back + this.memory.length) % this.memory.length];
  }

  /** Writes the points of all arms to `out`: arm by arm, NODE_SIZE numbers per point. */
  arms(out: Float32Array) {
    const { at, size, own, time, wave } = this;
    const trail = TRAIL * Math.sqrt(size);
    const step = (ARM_LENGTH * size) / (NODES - 1);
    const past = Array.from({ length: NODES }, (_, i) => this.recall((i / (NODES - 1)) * trail));
    const body = past[0];
    let n = 0;
    for (let arm = 0; arm < ARMS; arm++) {
      const around = ((arm + 0.5) / ARMS) * Math.PI * 2;
      const [ca, sa] = [Math.cos(around), Math.sin(around)];
      const mine = own + arm * 2.399;
      const curl = 1.2 + 1.7 * Math.sin(time * 0.31 + mine * 1.7);
      const coil = (arm % 3 === 1 ? -1 : 1) * (3 + 2 * Math.sin(time * 0.37 + mine));
      const lift = 0.12 * Math.sin(time * 0.53 + mine);
      const root: Vec = [ca * 0.3 * size, -0.5 * size, sa * 0.3 * size];
      let px = at[0] + body.x[0] * root[0] + body.y[0] * root[1] + body.z[0] * root[2];
      let py = at[1] + body.x[1] * root[0] + body.y[1] * root[1] + body.z[1] * root[2];
      let pz = at[2] + body.x[2] * root[0] + body.y[2] * root[1] + body.z[2] * root[2];
      for (let i = 0; i < NODES; i++) {
        const s = i / (NODES - 1);
        const { x, y, z, open, pace } = past[i];
        // At speed the water combs the arms straight; at rest they bend and curl as they like.
        const loose = 1 - 0.78 * pace;
        const away = (mix(0.12, 1.5, open) + lift * loose) * (1 - 0.5 * smooth(0.08, 0.6, s))
          + (curl * smooth(0.3, 0.9, s) + coil * smooth(0.6, 1, s) ** 1.6) * loose * (0.35 + 0.65 * open)
          + mix(0.5, 0.26, pace) * smooth(0.05, 0.5, s) * Math.sin(6.4 * s - wave + mine);
        const aside = mix(0.55, 0.22, pace) * smooth(0.05, 0.6, s) * Math.sin(5 * s - wave * 0.8 + mine * 2.3);
        const [c1, s1, c2, s2] = [Math.cos(away), Math.sin(away), Math.cos(aside), Math.sin(aside)];
        const [dx, dy, dz] = [s1 * c2 * ca - s2 * sa, -c1 * c2, s1 * c2 * sa + s2 * ca];
        const [ox, oy, oz] = [c1 * ca, s1, c1 * sa];
        const tx = x[0] * dx + y[0] * dy + z[0] * dz;
        const ty = x[1] * dx + y[1] * dy + z[1] * dz;
        const tz = x[2] * dx + y[2] * dy + z[2] * dz;
        out[n++] = px;
        out[n++] = py;
        out[n++] = pz;
        out[n++] = tx;
        out[n++] = ty;
        out[n++] = tz;
        out[n++] = x[0] * ox + y[0] * oy + z[0] * oz;
        out[n++] = x[1] * ox + y[1] * oy + z[1] * oz;
        out[n++] = x[2] * ox + y[2] * oy + z[2] * oz;
        px += tx * step;
        py += ty * step;
        pz += tz * step;
      }
    }
  }
}

export class Shoal {
  readonly octopuses: Octopus[] = [];
  private left = 0;

  /** `random` gives numbers from 0 to 1, as Math.random does. */
  constructor(private readonly random: () => number = Math.random) {}

  /** Moves everyone `seconds` on, with `count` of them in the water, or only the lead. */
  advance(seconds: number, waters: Waters, count: number, lead?: Lead) {
    while (this.octopuses.length < count) {
      const fresh = new Octopus(this.random, waters, this.octopuses.length, count, lead);
      this.octopuses.push(fresh);
      // It is already under way when first seen; a lead only gets up to speed, and starts from where it was put.
      const start: Vec = [...fresh.at];
      for (let i = 0; i < 4 / STEP; i++) {
        fresh.step(waters, this.octopuses);
        if (lead) fresh.at = [...start];
      }
    }
    this.octopuses.length = count;
    if (lead) this.octopuses[0].follow(lead, waters);
    // After a long break they carry on from where they were.
    this.left += Math.min(seconds, 0.25);
    for (; this.left >= STEP; this.left -= STEP) for (const o of this.octopuses) o.step(waters, this.octopuses);
  }
}
