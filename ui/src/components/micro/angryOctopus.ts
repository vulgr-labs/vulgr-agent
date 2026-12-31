/**
 * The octopus that lives behind the corners of the chat. Hit a corner with a snowball and it heaves itself
 * out with snow on its head, blinks, shakes it off, turns red with rage, throws one back and sulks off.
 *
 * A lit 3D animal, unlike the dashes of octopusScene: a mesh with a shadow of its own, wet skin whose bumps
 * rise as it gets angry, suckers, and eyes with lids. `poseAt` says where everything is at a moment; the
 * vertex shader shapes body, lids and siphon from it, and finds the arms in a texture filled every frame.
 *
 * Snowfall loads it when the first snowball is made.
 */

type Vec = [number, number, number];
export interface Corner { x: -1 | 1; y: -1 | 1 }

const ARMS = 8;
const NODES = 72;
const NODE_SIZE = 9;
/** Half the side of the square of water in view, in model units, and the camera's distance. */
const HALF = 3.1;
const CAMERA = 11;
const ARM_LENGTH = 4.7;
const SHADOW = 1024;

/** When things happen, in seconds from the hit. */
export const SHAKE = 1.75;
const RAGE = 2.35;
const WIND_UP = 3.55;
export const THROW = 4.2;
const LEAVE = 5.7;
export const END = 6.9;
/** Hit once more, it carries on from here. */
export const AGAIN = 1.45;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Vec, b: Vec, t: number): Vec => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec): Vec => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** 0 to 1, a little too far and back again. */
const heave = (t: number) => {
  const k = clamp(t) - 1;
  return 1 + 2.3 * k * k * k + 1.3 * k * k;
};

/** Where an arm reaches: its tip, which way it bends on the way, and which way its back faces there. */
interface Reach { tip: Vec; bend: Vec; back: Vec; late: number; sway: number; curl: number }

/** For a bottom left corner: the wall is on the left, the floor below. Around the body, from the front right on. */
const FROM_BELOW: Reach[] = [
  { tip: [1.25, 1.1, 0.7], bend: [0.5, -1.7, 0.5], back: [0.35, 0.2, -1], late: 0.5, sway: 0.14, curl: 3.4 },
  { tip: [0.75, -2.86, 1.25], bend: [-0.9, 0.75, 0.2], back: [0, 1, 0.25], late: 0.3, sway: 0.07, curl: 2.6 },
  { tip: [-1.95, -2.9, 1.5], bend: [0.2, 0.7, 0.3], back: [0, 1, 0.3], late: 0.36, sway: 0.07, curl: 4.2 },
  { tip: [-2.86, -0.1, 0.75], bend: [0.75, -0.7, 0.4], back: [1, 0, 0.3], late: 0.12, sway: 0.06, curl: 3.6 },
  { tip: [-2.88, 1.55, -0.3], bend: [0.6, -1.1, 0], back: [1, 0, 0.15], late: 0, sway: 0.06, curl: 2.6 },
  { tip: [-1.2, 1.65, -1.3], bend: [-0.3, -1.4, -0.2], back: [0, 0.2, 1], late: 0.42, sway: 0.16, curl: -3.6 },
  { tip: [2.3, -1.7, -1.1], bend: [-0.9, 0.3, 0], back: [0, 1, 0.3], late: 0.2, sway: 0.12, curl: -3 },
  { tip: [2.35, -2.88, -0.1], bend: [-1.1, 0.6, 0], back: [0, 1, 0.1], late: 0.06, sway: 0.06, curl: 3.2 },
];
/** For a top left corner: it lets itself down, holding on to wall and ceiling. */
const FROM_ABOVE: Reach[] = [
  { tip: [1.5, 0.7, 0.9], bend: [-0.2, -1.5, 0.4], back: [0.35, 0.2, -1], late: 0.5, sway: 0.14, curl: 3.4 },
  { tip: [0.1, -2, 0.9], bend: [0.3, 1.1, 0.4], back: [0.5, 0, 1], late: 0.34, sway: 0.16, curl: -3.4 },
  { tip: [-1.5, -2.2, 0.9], bend: [0.2, 1.1, 0.4], back: [-0.2, 0, 1], late: 0.4, sway: 0.16, curl: 3.4 },
  { tip: [-2.86, -1.2, 0.6], bend: [0.75, 1, 0.4], back: [1, 0, 0.3], late: 0.12, sway: 0.06, curl: -3.4 },
  { tip: [-2.88, -2.1, -0.3], bend: [0.6, 1.2, 0], back: [1, 0, 0.15], late: 0, sway: 0.06, curl: -2.6 },
  { tip: [-0.7, -1.5, -1.2], bend: [0, 1.2, 0], back: [0, 0, 1], late: 0.44, sway: 0.16, curl: 3 },
  { tip: [1.6, -0.9, -1.1], bend: [-0.4, 1.1, 0], back: [0.3, 0.3, 1], late: 0.26, sway: 0.16, curl: -3.4 },
  { tip: [2.4, 2.85, -0.2], bend: [-0.9, -0.9, 0], back: [0, -1, 0.1], late: 0.06, sway: 0.06, curl: -3 },
];

export interface Pose {
  at: Vec;
  /** The body's axes: y to the tip of the mantle, z out of the face. */
  axes: [Vec, Vec, Vec];
  anger: number;
  flush: number;
  snow: number;
  /** How far the lids are shut, 0..1. */
  blink: number;
  breath: number;
  huff: number;
  gaze: [number, number];
  arms: Float32Array;
  /** The tip of the arm that throws. */
  hand: Vec;
}

/** Everything about the octopus `t` seconds after it was hit. `look` is where it stares, -1..1 across the view and up; `rage` keeps it red after another hit. */
export function poseAt(t: number, corner: Corner, look: [number, number], rage: number, arms: Float32Array): Pose {
  const below = corner.y < 0;
  // Worked out for the left; the right is its mirror image.
  const lookX = -look[0] * corner.x;
  const gone = smooth(LEAVE, LEAVE + 0.85, t);
  const out = heave((t - 0.42) / 0.95) * (1 - gone * gone);
  const anger = clamp(Math.max(rage, smooth(RAGE, RAGE + 0.75, t))) * (1 - 0.4 * smooth(LEAVE, LEAVE + 0.6, t));
  const shaking = smooth(SHAKE, SHAKE + 0.12, t) * (1 - smooth(SHAKE + 0.5, SHAKE + 0.8, t));
  const trembling = anger * (1 - smooth(THROW, THROW + 0.5, t));
  const windUp = smooth(WIND_UP, WIND_UP + 0.5, t) * (1 - smooth(THROW - 0.09, THROW + 0.02, t));
  const lunge = smooth(THROW - 0.1, THROW + 0.04, t) * (1 - smooth(THROW + 0.25, THROW + 0.9, t));

  const hidden: Vec = below ? [-4.9, -5.3, -0.7] : [-4.9, 5.2, -0.7];
  const place: Vec = below ? [-1.42, -1.42, 0] : [-1.5, 1.2, 0];
  const at = add(mix3(hidden, place, out), [
    0.05 * Math.sin(t * 1.3) + 0.03 * trembling * Math.sin(t * 47) - 0.22 * windUp + 0.3 * lunge,
    0.06 * Math.sin(t * 1.9) + 0.03 * trembling * Math.sin(t * 53) + 0.16 * anger - 0.12 * windUp + 0.1 * lunge,
    0.5 * anger - 0.35 * windUp + 0.5 * lunge,
  ]);
  const turn = 0.5 * shaking * Math.sin(t * 34);
  const up = unit([(below ? 0.12 : -0.2) + 0.22 * shaking * Math.sin(t * 34 + 0.6) + 0.1 * lunge - 0.1 * windUp, 1, 0.1 + 0.3 * lunge - 0.2 * windUp + 0.16 * anger]);
  const toward: Vec = [0.3 + 0.38 * lookX + turn, 0.12 + 0.2 * look[1] - 0.1 * anger, 1];
  const face = unit(add(toward, up, -dot(toward, up)));
  const axes: [Vec, Vec, Vec] = [cross(up, face), up, face];
  const toWorld = ([x, y, z]: Vec): Vec => [
    at[0] + axes[0][0] * x + axes[1][0] * y + axes[2][0] * z,
    at[1] + axes[0][1] * x + axes[1][1] * y + axes[2][1] * z,
    at[2] + axes[0][2] * x + axes[1][2] * y + axes[2][2] * z,
  ];

  let hand: Vec = [0, 0, 0];
  (below ? FROM_BELOW : FROM_ABOVE).forEach((reach, arm) => {
    const around = ((arm + 0.5) / ARMS) * Math.PI * 2;
    const [ca, sa] = [Math.cos(around), Math.sin(around)];
    const root = toWorld([ca * 0.31, -0.5, sa * 0.31]);
    const outward = toWorld([ca * 1.05, -0.95, sa * 1.05]);
    // The first arms feel their way out of the corner before the body follows, and let go last.
    const came = smooth(0.05 + reach.late, 0.75 + reach.late, t) * (1 - smooth(LEAVE + 0.12, LEAVE + 0.95 - reach.late * 0.4, t));
    let tip = mix3(below ? [-3.7, -3.8, reach.tip[2]] : [-3.7, 3.8, reach.tip[2]], reach.tip, came);
    let { bend } = reach;
    if (arm === 0) {
      // Back over its head with the snow, then at the viewer.
      tip = mix3(tip, below ? [0.35, 2.2, -1.1] : [0.9, 2.1, -1], windUp);
      tip = mix3(tip, [2.1, below ? -0.3 : -0.4, 3.4], lunge);
      bend = mix3(bend, [0.9, -0.9, 0.2], windUp);
    } else if (arm === 1 && below) {
      // It slaps the floor.
      const slap = (from: number) => (t > from && t < from + 0.36 ? Math.sin((Math.PI * (t - from)) / 0.36) ** 0.7 : 0);
      tip = add(tip, [0.1, 1.5, 0.4], slap(RAGE + 0.35) + slap(RAGE + 0.8));
    } else if (arm === 5 || arm === 6) {
      tip = add(tip, [0.25 * Math.sin(t * 2.1 + arm), 0.3 * Math.sin(t * 1.7 + arm * 2), 0], 1 + trembling);
    }
    const p2 = add(tip, bend);
    const curve = (u: number): Vec => {
      // How the curve from root to tip runs at u.
      const v = 1 - u;
      return [0, 1, 2].map((k) => 3 * v * v * (outward[k] - root[k]) + 6 * v * u * (p2[k] - outward[k]) + 3 * u * u * (tip[k] - p2[k])) as Vec;
    };
    const lengths = [0];
    for (let i = 1; i <= 24; i++) lengths.push(lengths[i - 1] + Math.hypot(...curve((i - 0.5) / 24)) / 24);
    const straight = lengths[24];
    const step = ARM_LENGTH / (NODES - 1);
    let p = root;
    let run = unit(curve(0));
    let back = unit(toWorld([ca, 0.25, sa]).map((v, k) => v - at[k]) as Vec);
    let k = 0;
    let n = arm * NODES * NODE_SIZE;
    for (let i = 0; i < NODES; i++) {
      const s = i / (NODES - 1);
      const along = s * ARM_LENGTH;
      if (along <= straight) {
        while (k < 23 && lengths[k + 1] < along) k++;
        run = unit(curve((k + (along - lengths[k]) / (lengths[k + 1] - lengths[k] || 1)) / 24));
      } else {
        // What is left of the arm rolls up at the tip, tighter and tighter.
        const left = (along - straight) / Math.max(0.6, ARM_LENGTH - straight);
        const twist = (reach.curl * (0.35 + 1.7 * left) + 0.7 * Math.sin(t * 1.6 + arm * 2.4)) * step;
        run = unit(add(run, back, -twist));
      }
      const loose = smooth(0.12, 0.6, s) * reach.sway * (1 + 0.7 * trembling);
      const side = cross(run, back);
      const go = unit(add(add(run, side, loose * Math.sin(along * 2.3 - t * 3.1 + arm * 1.9)), back, loose * 0.8 * Math.sin(along * 2 - t * 2.6 + arm)));
      const wish = along <= straight ? add(back, reach.back, 0.09) : back;
      back = unit(add(wish, go, -dot(wish, go)));
      arms.set([...p, ...go, ...back], n);
      n += NODE_SIZE;
      p = add(p, go, step);
      if (arm === 0 && i === Math.round(NODES * 0.9)) hand = p;
    }
  });

  const lidded = (from: number) => Math.max(0, 1 - Math.abs(t - from) / 0.09);
  const pose: Pose = {
    at, axes, anger, arms, hand,
    flush: Math.max(rage, smooth(RAGE - 0.1, RAGE + 1, t)) * (1 - 0.35 * smooth(LEAVE, LEAVE + 0.8, t)),
    snow: 1 - smooth(SHAKE + 0.1, SHAKE + 0.5, t),
    blink: Math.max(lidded(1.28), lidded(1.52), 0.85 * shaking, lidded(RAGE + 0.15), 0.9 * smooth(LEAVE, LEAVE + 0.3, t)),
    breath: 1 + 0.035 * Math.sin(t * 2.4) + 0.12 * anger + 0.05 * anger * Math.sin(t * 9) + 0.08 * windUp - 0.1 * lunge,
    huff: anger * (0.5 + 0.5 * Math.sin(t * 9)),
    gaze: [clamp(lookX * 0.45, -0.32, 0.32), clamp(look[1] * 0.35, -0.24, 0.24)],
  };
  if (corner.x > 0) {
    // Mirrored in x: places and axes flip, and arms change sides so that left stays left on the body.
    const flip = (v: Vec): Vec => [-v[0], v[1], v[2]];
    pose.at = flip(at);
    pose.hand = flip(hand);
    pose.axes = [[axes[0][0], -axes[0][1], -axes[0][2]], flip(axes[1]), flip(axes[2])];
    pose.gaze[0] *= -1;
    for (let i = 0; i < arms.length; i += 3) arms[i] = -arms[i];
  }
  return pose;
}

/** `k` of the way from one pose to another, written into the arms of the second. */
function between(a: Pose, b: Pose, k: number): Pose {
  for (let i = 0; i < b.arms.length; i++) b.arms[i] = mix(a.arms[i], b.arms[i], k);
  const up = unit(mix3(a.axes[1], b.axes[1], k));
  const toward = mix3(a.axes[2], b.axes[2], k);
  const face = unit(add(toward, up, -dot(toward, up)));
  const numbers = (['anger', 'flush', 'snow', 'blink', 'breath', 'huff'] as const).map((name) => [name, mix(a[name], b[name], k)]);
  return {
    ...b, ...Object.fromEntries(numbers), at: mix3(a.at, b.at, k), axes: [cross(up, face), up, face], hand: mix3(a.hand, b.hand, k),
    gaze: [mix(a.gaze[0], b.gaze[0], k), mix(a.gaze[1], b.gaze[1], k)],
  };
}

/** One number for the part and three for the place on it. */
const STRIDE = 4;
const [BODY, ARM, WEB, EYE, LID, SIPHON] = [0, 1, 2, 3, 4, 5];

function buildMesh(): { vertices: Float32Array; indices: Uint16Array } {
  const vertices: number[] = [];
  const indices: number[] = [];
  const sheet = (rows: number, cols: number, part: number, place: (r: number, c: number) => Vec) => {
    const base = vertices.length / STRIDE;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        vertices.push(part, ...place(r / rows, c / cols));
        if (r === rows || c === cols) continue;
        const i = base + r * (cols + 1) + c;
        indices.push(i, i + 1, i + cols + 1, i + 1, i + cols + 2, i + cols + 1);
      }
    }
  };
  const round = Math.PI * 2;
  sheet(72, 72, BODY, (r, c) => [r, c * round, 0]);
  for (let arm = 0; arm < ARMS; arm++) sheet(NODES - 1, 18, ARM, (r, c) => [r * (NODES - 1), c * round, arm]);
  for (let arm = 0; arm < ARMS; arm++) sheet(12, 10, WEB, (r, c) => [c, r, arm]);
  for (const side of [-1, 1]) {
    sheet(20, 32, EYE, (r, c) => [r * Math.PI * 0.7, c * round, side]);
    for (const lid of [1, 2]) sheet(18, 36, LID, (r, c) => [r, c * round, side * lid]);
  }
  sheet(14, 20, SIPHON, (r, c) => [r, c * round, 0]);
  return { vertices: Float32Array.from(vertices), indices: Uint16Array.from(indices) };
}

const VERTEX = `#version 300 es
precision highp float; precision highp sampler2D;
layout(location=0) in vec4 v;
uniform mat4 camera, sun; uniform bool fromSun;
uniform sampler2D arms;
uniform vec3 at; uniform mat3 turn;
uniform float anger, breath, huff, snow, blink, wall;
out vec3 vPlace; out vec3 vNormal; out vec3 vSkin; out vec4 vSun; out vec3 vLocal; flat out float vPart; out float vAlong;

const float PI = 3.14159265;
const float ALONG = ${ARM_LENGTH.toFixed(2)};
const float EYE_Y = 0.0;
/** Height and radius of mantle and head, from the tip down. */
const vec2 OUTLINE[14] = vec2[](vec2(1.62,0.0), vec2(1.59,0.2), vec2(1.49,0.42), vec2(1.3,0.63), vec2(1.04,0.77), vec2(0.76,0.8), vec2(0.5,0.71),
  vec2(0.27,0.59), vec2(0.07,0.53), vec2(-0.12,0.54), vec2(-0.3,0.57), vec2(-0.47,0.55), vec2(-0.62,0.44), vec2(-0.76,0.2));

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec2 outline(float u) {
  float p = clamp(u, 0.0, 1.0) * 13.0; int i = int(min(12.0, floor(p))); float t = p - float(i);
  vec2 a = OUTLINE[max(i - 1, 0)], b = OUTLINE[i], c = OUTLINE[i + 1], d = OUTLINE[min(i + 2, 13)];
  return b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)));
}
float apart(float a, float b) { float d = a - b; return atan(sin(d), cos(d)); }

/** Mantle and head: mounds under the eyes, brows that come down and together in anger, a mantle that swells. */
vec3 bodyShape(float u, float a) {
  vec2 o = outline(u);
  float y = o.x, r = max(o.y, 0.0), mantle = smoothstep(0.15, 0.75, y);
  for (float side = -1.0; side < 2.0; side += 2.0) {
    float d = apart(a, PI * 0.5 - side * 0.68);
    r += 0.12 * exp(-pow((y - EYE_Y) / 0.26, 2.0) - pow(d / 0.42, 2.0));
    // Positive toward the middle of the face.
    float inner = d * side;
    float brow = EYE_Y + 0.27 - anger * (0.03 + 0.24 * inner);
    r += (0.05 + 0.15 * anger) * exp(-pow((y - brow) / 0.075, 2.0) - pow((d - side * 0.08) / 0.4, 2.0));
  }
  float middle = apart(a, PI * 0.5);
  r -= 0.07 * anger * exp(-pow(middle / 0.13, 2.0) - pow((y - 0.14) / 0.2, 2.0));
  r *= mix(1.0, breath, mantle);
  vec3 dir = vec3(cos(a), 0.0, sin(a));
  vec3 p = vec3(r * dir.x * 1.03, y * mix(1.0, 0.5 + 0.5 * breath, mantle), r * dir.z * 0.96);
  p.z -= 0.17 * mantle * y * y;
  p.x += 0.05 * mantle * sin(y * 2.0);
  // Skin hangs in soft folds, and the snow lies thick on top.
  p += dir * 0.035 * (noise(vec3(dir.xz * 2.2, y * 2.6) + 4.0) - 0.5) * smoothstep(1.6, 1.2, y);
  float cap = smoothstep(0.75, 1.3, y + 0.55 * (noise(vec3(p.xz * 3.0, 2.0)) - 0.5) + 0.25 * p.z) * snow;
  p += (dir * o.y + vec3(0.0, max(y, 0.0) * 0.55, 0.0)) * cap * (0.1 + 0.1 * noise(p * 5.0));
  return p;
}
/** Its eyes: where they sit and which way they look out. */
void eyeAxes(float side, out vec3 centre, out vec3 ahead, out vec3 right, out vec3 up) {
  float a = PI * 0.5 - side * 0.68;
  centre = vec3(cos(a) * 0.56, EYE_Y, sin(a) * 0.55);
  ahead = normalize(vec3(side * 0.5, 0.04, 0.87));
  right = normalize(cross(vec3(0.0, 1.0, 0.0), ahead)); up = cross(ahead, right);
}
const float EYE_R = 0.2;
vec3 lidShape(float t, float phi, float side, bool upper) {
  vec3 centre, ahead, right, up; eyeAxes(side, centre, ahead, right, up);
  // The pole tips toward the middle, so the inner end of the upper lid comes down: a glare.
  float tip = upper ? anger * 0.6 - 0.08 : -anger * 0.1;
  vec3 pole = normalize((upper ? up : -up) * cos(tip) - right * side * sin(tip) - ahead * 0.16);
  float edge = upper ? mix(mix(0.98, 1.3, anger), 1.98, blink) : mix(mix(0.92, 1.12, anger), 1.42, blink);
  // The lids meet at both corners of the eye.
  float theta = t * mix(1.56, edge, pow(max(sin(phi), 0.0), 0.75));
  float r = EYE_R + 0.03 + 0.024 * exp(-pow((t - 0.9) / 0.09, 2.0)) - 0.045 * smoothstep(0.95, 1.0, t);
  vec3 a1 = normalize(cross(pole, ahead)), a2 = cross(a1, pole);
  return centre + (pole * cos(theta) + (a1 * cos(phi) + a2 * sin(phi)) * sin(theta)) * r;
}
vec3 siphonShape(float t, float a) {
  vec3 from = vec3(-wall * 0.3, -0.3, 0.42), way = normalize(vec3(-wall * 0.75, -0.3, 0.6));
  vec3 side = normalize(cross(way, vec3(0.0, 1.0, 0.0))), up = cross(side, way);
  float r = mix(0.15, 0.085, smoothstep(0.0, 0.75, t)) + 0.035 * smoothstep(0.72, 1.0, t) + 0.03 * huff * smoothstep(0.3, 0.9, t);
  return from + way * t * 0.44 + up * 0.1 * t * t + (side * cos(a) + up * sin(a)) * r;
}
vec3 node(float i, float arm, int what) { return texelFetch(arms, ivec2(int(i) * 3 + what, int(arm)), 0).xyz; }
vec3 along(float i, float arm, int what) { float f = min(floor(i), ${(NODES - 2).toFixed(1)}); return mix(node(f, arm, what), node(f + 1.0, arm, what), i - f); }
float thickness(float s) { return 0.285 * pow(max(0.0, 1.0 - s), 1.12) + 0.014; }
/** The skin from one arm to the next, reaching less far halfway between and sagging a little. */
vec3 webShape(float w, float t, float arm) {
  float next = mod(arm + 1.0, ${ARMS.toFixed(1)});
  float s = t * 0.27 * (1.0 - 0.55 * sin(PI * w)), i = s * ${(NODES - 1).toFixed(1)};
  vec3 back = normalize(mix(along(i, arm, 2), along(i, next, 2), w));
  return mix(along(i, arm, 0), along(i, next, 0), w) + back * (0.35 * thickness(s) - 0.12 * sin(PI * w) * t);
}

void main() {
  vec3 p, n; const float e = 0.004;
  vPart = v.x; vAlong = 0.0; vLocal = vec3(0.0);
  if (v.x < 0.5) {
    float u = clamp(v.y, 0.0005, 0.9995);
    p = bodyShape(u, v.z);
    vec3 a = bodyShape(min(u + e, 0.9999), v.z) - bodyShape(max(u - e, 0.0001), v.z), b = bodyShape(u, v.z + e) - bodyShape(u, v.z - e);
    n = normalize(cross(b, a));
    if (v.y < 0.004) n = vec3(0.0, 1.0, 0.0);
    vSkin = vec3(cos(v.z), 0.0, sin(v.z)) * max(outline(u).y, 0.02) * 1.05 + vec3(0.0, outline(u).x, 0.0);
    vLocal = p; p = at + turn * p; n = turn * n;
  } else if (v.x < 1.5) {
    float s = v.y / ${(NODES - 1).toFixed(1)};
    vec3 back = node(v.y, v.w, 2), run = node(v.y, v.w, 1), side = cross(run, back);
    n = back * cos(v.z) + side * sin(v.z);
    float r = thickness(s), under = max(0.0, -cos(v.z));
    p = node(v.y, v.w, 0) + n * r * (1.0 - 0.24 * under);
    n = normalize(n + run * 0.06);
    vSkin = vec3(cos(v.z), sin(v.z), v.w); vAlong = s;
  } else if (v.x < 2.5) {
    p = webShape(v.y, v.z, v.w);
    n = normalize(cross(webShape(v.y + 0.02, v.z, v.w) - webShape(v.y - 0.02, v.z, v.w), webShape(v.y, v.z + 0.02, v.w) - webShape(v.y, max(0.0, v.z - 0.02), v.w)) + 1e-6);
    vSkin = p - at; vAlong = v.z;
  } else if (v.x < 3.5) {
    vec3 centre, ahead, right, up; eyeAxes(v.w, centre, ahead, right, up);
    vec3 d = vec3(sin(v.y) * cos(v.z), sin(v.y) * sin(v.z), cos(v.y));
    n = right * d.x + up * d.y + ahead * d.z;
    p = at + turn * (centre + n * EYE_R); n = turn * n; vSkin = d; vLocal = vec3(v.w, 0.0, 0.0);
  } else if (v.x < 4.5) {
    float side = sign(v.w); bool upper = abs(v.w) < 1.5;
    float t = clamp(v.y, 0.01, 0.995);
    p = lidShape(v.y, v.z, side, upper);
    n = normalize(cross(lidShape(t + e, v.z, side, upper) - lidShape(t - e, v.z, side, upper), lidShape(t, v.z + e, side, upper) - lidShape(t, v.z - e, side, upper)));
    vSkin = p; vLocal = p; vAlong = v.y; p = at + turn * p; n = turn * n;
  } else {
    p = siphonShape(v.y, v.z);
    n = normalize(cross(siphonShape(v.y, v.z + e) - siphonShape(v.y, v.z - e), siphonShape(v.y + e, v.z) - siphonShape(v.y - e, v.z)));
    vSkin = p; vLocal = p; vAlong = v.y; p = at + turn * p; n = turn * n;
  }
  vPlace = p; vNormal = n;
  vSun = sun * vec4(p + n * 0.025, 1.0);
  gl_Position = (fromSun ? sun : camera) * vec4(p, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vPlace; in vec3 vNormal; in vec3 vSkin; in vec4 vSun; in vec3 vLocal; flat in float vPart; in float vAlong;
uniform bool fromSun;
uniform sampler2DShadow shade;
uniform vec3 tint, toSun; uniform vec2 gaze; uniform float anger, flush, snow;
out vec4 color;

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 hash3(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.52 * noise(p) + 0.28 * noise(p * 2.1 + 3.0) + 0.2 * noise(p * 4.3 + 7.0); }
/** Distance to the nearest of scattered points, and that point's own number. Only right up to half a cell away, for a fraction of the work. */
vec2 cells(vec3 x) {
  vec3 i = floor(x - 0.5), f = x - i; vec2 best = vec2(9.0, 0.0);
  for (int c = 0; c < 8; c++) {
    vec3 g = vec3(float(c & 1), float((c >> 1) & 1), float(c >> 2)), o = hash3(i + g);
    float d = length(g + o - f);
    if (d < best.x) best = vec2(d, o.x);
  }
  return best;
}
/** Tilts the normal by how much higher the surface is one pixel to the right (hx) and one up (hy). */
vec3 raise(vec3 n, float hx, float hy) {
  vec3 dx = dFdx(vPlace), dy = dFdy(vPlace), r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  return normalize(abs(det) * n - sign(det) * (hx * r1 + hy * r2));
}
/** Warts: the highest of the bumps around, so two that touch leave no seam. */
float wartOn(vec3 q) {
  vec3 x = q * 5.6, i = floor(x - 0.5), f = x - i; float h = 0.0;
  for (int c = 0; c < 8; c++) {
    vec3 g = vec3(float(c & 1), float((c >> 1) & 1), float(c >> 2)), o = hash3(i + g);
    if (o.x > 0.35) h = max(h, smoothstep(0.5, 0.06, length(g + o - f)) * (0.35 + 0.65 * o.x));
  }
  return h;
}
/** Where a place on the underside of an arm is on its sucker: two rows of them, smaller and closer together toward the tip. */
float suckerAt(vec3 s, float along) { return length(vec2(fract(23.0 * (1.0 - pow(1.0 - along, 1.5)) + (s.y > 0.0 ? 0.5 : 0.0)) - 0.5, (abs(s.y) - 0.43) * 1.45)); }
float rimOf(float d) { return smoothstep(0.46, 0.36, d) * smoothstep(0.14, 0.27, d); }
float cupOf(float d) { return smoothstep(0.24, 0.1, d); }
/** Where snow lies on it; shaken, it comes off in lumps, the lowest first. */
float whiteOn(vec3 p) { return smoothstep(0.86, 1.0, p.y - 1.3 * (1.0 - snow) + 0.55 * (noise(vec3(p.xz * 3.0, 2.0)) - 0.5) + 0.25 * p.z + (0.16 + 1.2 * snow * (1.0 - snow)) * (noise(p * 11.0) - 0.5)); }
vec3 skinPlace(vec3 s, float along, bool arm) { return arm ? vec3(s.xy * 0.27, along * ${ARM_LENGTH.toFixed(1)} + s.z * 13.0) : s; }
/** How far the skin rises there: fine grain, folds, warts that stand up in anger, suckers, and the snow on it. */
float reliefAt(vec3 s, float along, vec3 local, bool arm, bool body, float under) {
  vec3 q = skinPlace(s, along, arm);
  float slim = arm ? 1.0 - along : 1.0, folds = noise(q * vec3(6.0, 15.0, 6.0) + 2.0 * noise(q * 5.0));
  float h = (0.007 * noise(q * 38.0) + 0.012 * noise(q * 17.0) + 0.026 * fbm(q * 7.0) + 0.012 * folds) * slim;
  h += wartOn(q) * mix(0.014, 0.06, anger) * (arm ? 0.6 * slim : 1.0) * (1.0 - under);
  if (arm && under > 0.0) { float d = suckerAt(s, along); h += under * (0.09 * rimOf(d) - 0.06 * cupOf(d)) * (0.1 + slim); }
  if (body && snow > 0.0) h = mix(h, 0.05 * noise(local * 9.0) + 0.03 * noise(local * 24.0), whiteOn(local));
  return h;
}
float sunlit() {
  vec3 p = vSun.xyz * 0.5 + 0.5; float sum = 0.0;
  for (int i = 0; i < 9; i++) sum += texture(shade, vec3(p.xy + vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * ${(1.5 / SHADOW).toFixed(6)}, p.z - 0.0022));
  return sum / 9.0;
}
/** What the wet skin mirrors: a big soft window up on the left, a strip on the right, a dim room. */
vec3 room(vec3 r) {
  float window = smoothstep(0.42, 0.62, dot(r, normalize(vec3(-0.55, 0.72, 0.42)))) , strip = smoothstep(0.1, 0.02, abs(r.x - 0.72)) * smoothstep(-0.5, 0.2, r.y);
  return mix(vec3(0.05, 0.045, 0.05), vec3(0.22, 0.26, 0.33), smoothstep(-0.4, 0.8, r.y)) + window * vec3(1.6, 1.55, 1.48) + strip * vec3(0.5, 0.65, 0.9);
}
float gloss(vec3 n, vec3 h, vec3 v, vec3 l, float rough) {
  float a = rough * rough, a2 = a * a, nh = max(dot(n, h), 0.0), d = nh * nh * (a2 - 1.0) + 1.0;
  float nv = max(dot(n, v), 0.05), nl = max(dot(n, l), 0.0), k = a * 0.5;
  return a2 / (3.1416 * d * d) / (4.0 * mix(nv, 1.0, k) * mix(nl, 1.0, k)) * nl;
}

void main() {
  if (fromSun) { color = vec4(1.0); return; }
  vec3 view = normalize(vec3(0.0, 0.0, ${CAMERA.toFixed(1)}) - vPlace), n = normalize(vNormal);
  if (dot(n, view) < 0.0) n = -n;
  bool body = vPart < 0.5, arm = vPart > 0.5 && vPart < 1.5, web = vPart > 1.5 && vPart < 2.5, eye = vPart > 2.5 && vPart < 3.5, lid = vPart > 3.5 && vPart < 4.5;
  float lit = sunlit();
  vec3 l = toSun, h = normalize(l + view);

  if (eye) {
    // Turned toward what it stares at, but the pupil stays level.
    vec2 e = vSkin.xy - vec2(gaze.x, gaze.y); float r = length(e) * 1.0, a = atan(e.y, e.x);
    float narrow = mix(0.15, 0.085, anger);
    vec2 q = vec2(max(abs(e.x) - 0.36, 0.0), e.y - 0.05 * cos(e.x * 5.0)); float slit = smoothstep(narrow + 0.03, narrow - 0.02, length(q));
    float fibre = noise(vec3(a * 9.0, r * 5.0, vLocal.x)) * 0.6 + 0.4 * noise(vec3(a * 26.0, r * 9.0, 2.0));
    vec3 iris = mix(vec3(0.5, 0.2, 0.035), vec3(0.98, 0.68, 0.2), fibre) * mix(1.15, 0.45, smoothstep(0.3, 0.8, r));
    iris = mix(iris, vec3(0.9, 0.22, 0.04) * (0.5 + 0.8 * fibre), flush * 0.55);
    vec3 c = mix(iris, vec3(0.05, 0.02, 0.018), smoothstep(0.84, 0.95, r));
    c = mix(c, vec3(0.004), slit * step(vSkin.z, 2.0));
    // The lids throw a shadow on it, and it is wet.
    float day = max(dot(n, l), 0.0) * lit;
    c *= 0.24 + 1.15 * day;
    vec3 mirror = room(reflect(-view, n));
    c += mirror * (0.05 + 0.6 * pow(1.0 - max(dot(n, view), 0.0), 4.0)) * mix(0.35, 1.0, lit) + gloss(n, h, view, l, 0.12) * lit * 0.55;
    c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14);
    color = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0); return;
  }

  // A place on the skin that moves with it.
  vec3 q = skinPlace(vSkin, vAlong, arm);
  float under = arm ? smoothstep(-0.25, -0.6, vSkin.x) : web ? 0.25 : 0.0;
  float slim = arm ? 1.0 - vAlong : 1.0;
  vec2 spot = cells(q * 17.0 + 5.0);
  float patches = fbm(q * 1.9 + 2.0), mottle = fbm(q * 5.5 + 9.0), fine = noise(q * 34.0), wart = wartOn(q) * (1.0 - under);
  float cup = 0.0, rim = 0.0;
  if (arm) { float d = suckerAt(vSkin, vAlong); rim = under * rimOf(d); cup = under * cupOf(d); }
  float white = body && snow > 0.0 ? whiteOn(vLocal) : 0.0;
  float relief = reliefAt(vSkin, vAlong, vLocal, arm, body, under);
  n = raise(n, reliefAt(vSkin + dFdx(vSkin), vAlong + dFdx(vAlong), vLocal + dFdx(vLocal), arm, body, under) - relief,
    reliefAt(vSkin + dFdy(vSkin), vAlong + dFdy(vAlong), vLocal + dFdy(vLocal), arm, body, under) - relief);

  // Pigment: pale skin under blotches and fine dots, all of which open up as the rage runs over it from the eyes.
  vec3 natural = mix(vec3(0.42, 0.17, 0.1), tint * 0.62, 0.45), pale = mix(vec3(0.72, 0.5, 0.4), tint, 0.12);
  float wave = clamp(flush * 1.9 - 0.45 * length(vPlace - vec3(0.0)) * 0.12 - 0.5 * patches * (1.0 - flush), 0.0, 1.0);
  // Old blood in the hollows, the bare colour only here and there on what stands out.
  vec3 furious = mix(tint * vec3(0.82, 0.7, 0.7) + vec3(0.03, 0.006, 0.006), tint * 0.17 + vec3(0.012, 0.0, 0.004), smoothstep(0.34, 0.66, 0.55 * patches + 0.45 * mottle));
  vec3 skin = mix(mix(pale, natural, smoothstep(0.28, 0.62, patches)), furious, wave);
  skin *= 0.72 + 0.56 * mottle;
  float dots = smoothstep(mix(0.34, 0.5, wave), 0.12, spot.x) * step(0.25, spot.y);
  skin *= mix(vec3(1.0), vec3(0.5, 0.36, 0.34), dots * 0.75);
  skin = mix(skin, pale * vec3(1.12, 1.0, 0.95), wart * mix(0.32, 0.12, wave));
  skin = mix(skin, mix(vec3(0.8, 0.55, 0.47), tint, 0.25), under * 0.72);
  skin = mix(skin, vec3(0.93, 0.74, 0.66), rim * 0.75); skin *= 1.0 - 0.6 * cup;
  if (lid) skin = mix(skin * 0.82, vec3(0.16, 0.05, 0.04), smoothstep(0.92, 1.0, vAlong));
  if (vPart > 4.5) skin *= gl_FrontFacing ? 1.0 : 1.0 - 0.75 * smoothstep(1.0, 0.4, vAlong);

  // Less light reaches where the arms meet, and the hollow around the eyes.
  float open = 1.0;
  if (body) open *= smoothstep(-0.85, 0.05, vLocal.y) * 0.75 + 0.25;
  if (arm) open *= 0.35 + 0.65 * smoothstep(0.0, 0.16, vAlong);
  if (web) open *= 0.35 + 0.5 * vAlong;

  float nl = dot(n, l), nv = max(dot(n, view), 0.0);
  // Light goes into flesh a little and comes out redder around the edge of the shade.
  vec3 wrap = vec3(0.38, 0.16, 0.12), day = clamp((nl + wrap) / (1.0 + wrap), 0.0, 1.0) * mix(vec3(0.1, 0.03, 0.025), vec3(1.0), lit);
  vec3 sky = mix(vec3(0.16, 0.1, 0.1), vec3(0.42, 0.47, 0.58), n.y * 0.5 + 0.5) * open;
  vec3 behind = normalize(vec3(0.75, 0.3, -0.6));
  float edge = pow(1.0 - nv, 3.0), glow = max(dot(n, behind) + 0.25, 0.0);
  vec3 c = skin * (day * vec3(1.75, 1.62, 1.46) * mix(open, 1.0, 0.4) + sky * 0.62);
  // Thin skin lets the light behind it through.
  c += skin * tint * (web ? 0.5 : 0.25 * smoothstep(0.6, 1.0, vAlong)) * max(0.0, 0.4 - nl) * lit;
  float wet = mix(0.62, 1.0, fine) * (1.0 - 0.3 * cup) * open;
  float fresnel = 0.035 + 0.6 * pow(1.0 - nv, 5.0);
  c += room(reflect(-view, n)) * fresnel * wet * mix(0.55, 1.0, lit);
  c += (gloss(n, h, view, l, 0.3) * 0.055 + gloss(n, h, view, l, 0.46) * 0.05) * lit * vec3(2.6, 2.5, 2.35) * wet;
  c += edge * glow * mix(vec3(0.5, 0.62, 0.85), tint, 0.35) * 0.9 * open;

  if (white > 0.0) {
    vec3 s = vec3(0.9, 0.94, 1.0) * (clamp(nl * 0.8 + 0.2, 0.0, 1.0) * mix(0.4, 1.0, lit) * 1.25 + sky * 0.5);
    s += step(0.992, hash(floor(vLocal * 70.0))) * lit;
    c = mix(c, s, white);
  }
  c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14);
  color = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

const TO_SUN = unit([-0.46, 0.72, 0.62]);

/** Column-major: looking down -z from CAMERA away. */
const CAMERA_MATRIX = (() => {
  const [near, far, k] = [2, 26, CAMERA / HALF];
  const deep = (far + near) / (far - near);
  return new Float32Array([k, 0, 0, 0, 0, k, 0, 0, 0, 0, -deep, -1, 0, 0, deep * CAMERA - (2 * far * near) / (far - near), CAMERA]);
})();
/** Column-major: from the sun, everything within 5.5 of the middle. */
const SUN_MATRIX = (() => {
  const z = TO_SUN;
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  const s = 1 / 5.5;
  return new Float32Array([x[0] * s, y[0] * s, -z[0] * s * 0.8, 0, x[1] * s, y[1] * s, -z[1] * s * 0.8, 0, x[2] * s, y[2] * s, -z[2] * s * 0.8, 0, 0, 0, 0, 1]);
})();

export class AngryOctopusScene {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly mesh: WebGLVertexArrayObject;
  private readonly count: number;
  private readonly armTexture: WebGLTexture;
  private readonly shadow: WebGLTexture;
  private readonly shadowTarget: WebGLFramebuffer;
  private readonly places = new Map<string, WebGLUniformLocation | null>();
  private readonly parallel: { COMPLETION_STATUS_KHR: number } | null;
  private state: 'waiting' | 'ready' | 'failed' = 'waiting';
  private readonly arms = new Float32Array(ARMS * NODES * NODE_SIZE);
  private last?: { t: number; pose: Pose };
  /** Hit again, it goes back to an earlier moment: from this pose, `since` seconds ago. */
  private jolt?: { pose: Pose; since: number };

  /** Null where WebGL 2 isn't available. */
  static create(canvas: HTMLCanvasElement): AngryOctopusScene | null {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    return gl && new AngryOctopusScene(canvas, gl);
  }

  private constructor(private readonly canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');

    const { vertices, indices } = buildMesh();
    this.count = indices.length;
    this.mesh = gl.createVertexArray()!;
    gl.bindVertexArray(this.mesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, STRIDE, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.armTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.armTexture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB32F, NODES * 3, ARMS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    this.shadow = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.shadow);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.shadowTarget = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private place(name: string) {
    if (!this.places.has(name)) this.places.set(name, this.gl.getUniformLocation(this.program, name));
    return this.places.get(name)!;
  }

  /** Whether it can be drawn. The shaders compile on the side: asking for more before they are done would hold up the app. */
  get status() {
    const { gl } = this;
    if (this.state !== 'waiting') return this.state;
    if (this.parallel && !gl.isContextLost() && !gl.getProgramParameter(this.program, this.parallel.COMPLETION_STATUS_KHR)) return 'waiting';
    this.state = gl.getProgramParameter(this.program, gl.LINK_STATUS) ? 'ready' : 'failed';
    if (this.state === 'failed' && !gl.isContextLost()) {
      console.error('angry octopus shader:', gl.getProgramInfoLog(this.program), ...gl.getAttachedShaders(this.program)!.map((s) => gl.getShaderInfoLog(s)));
    }
    return this.state;
  }

  /** Side of the square it is drawn in, in CSS px. */
  resize(side: number, dpr: number) {
    this.canvas.width = this.canvas.height = Math.max(1, Math.round(side * dpr));
  }

  /** Draws the moment `t`, in `color` (#rrggbb), and returns where its throwing hand and its head are, 0..1 across and down the square. */
  draw(t: number, { corner, look, rage, color }: { corner: Corner; look: [number, number]; rage: number; color: string }): { hand: [number, number]; head: [number, number]; anger: number } {
    const { gl } = this;
    const { last } = this;
    if (last && t < last.t && last.t < END) this.jolt = { pose: { ...last.pose, arms: last.pose.arms.slice() }, since: 0 };
    else if (this.jolt && last) this.jolt.since += t - last.t;
    let pose = poseAt(t, corner, look, rage, this.arms);
    if (this.jolt) {
      const k = smooth(0, 0.3, this.jolt.since);
      if (k < 1) pose = between(this.jolt.pose, pose, k);
      else this.jolt = undefined;
    }
    this.last = { t, pose };
    if (this.status === 'ready' && !gl.isContextLost()) {
      gl.useProgram(this.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.armTexture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NODES * 3, ARMS, gl.RGB, gl.FLOAT, this.arms);
      gl.uniform1i(this.place('arms'), 0);
      gl.uniform1i(this.place('shade'), 1);
      gl.uniformMatrix4fv(this.place('camera'), false, CAMERA_MATRIX);
      gl.uniformMatrix4fv(this.place('sun'), false, SUN_MATRIX);
      gl.uniform3fv(this.place('toSun'), TO_SUN);
      gl.uniform3fv(this.place('at'), pose.at);
      gl.uniformMatrix3fv(this.place('turn'), false, pose.axes.flat());
      // As light, not as the numbers of the screen.
      gl.uniform3fv(this.place('tint'), [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2));
      gl.uniform2fv(this.place('gaze'), pose.gaze);
      gl.uniform1f(this.place('wall'), corner.x);
      for (const name of ['anger', 'flush', 'snow', 'blink', 'breath', 'huff'] as const) gl.uniform1f(this.place(name), pose[name]);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(this.mesh);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
      gl.viewport(0, 0, SHADOW, SHADOW);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(this.place('fromSun'), 1);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, this.shadow);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(this.place('fromSun'), 0);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
      gl.bindVertexArray(null);
    }
    const seen = (p: Vec): [number, number] => {
      const k = CAMERA / HALF / (CAMERA - p[2]);
      return [(p[0] * k + 1) / 2, (1 - p[1] * k) / 2];
    };
    return { hand: seen(pose.hand), head: seen(add(pose.at, pose.axes[1], 0.4)), anger: pose.anger };
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
