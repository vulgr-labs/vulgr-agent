/**
 * Octopuses drawn as a field of small dashes. The 3D animals are lit into a small off-screen picture, a few
 * pixels per cell, and every cell of the grid then becomes one dash: a speck in the dark, longer and thicker
 * with more light, leaning along the body under it. On a light theme it is the other way round, as in a
 * drawing on paper: the shade is what gets drawn, and the light is left white.
 *
 * One mesh serves them all. Mantle, head and eyes are fixed shapes; the vertices of arms and the skin between
 * them only say where on an arm they sit, and find that place in a texture octopusMotion fills every frame.
 */
import { ARMS, NODES, NODE_SIZE, Shoal, type Lead, type Vec } from './octopusMotion.js';

/** Grid cell in CSS px, and how many pixels of the off-screen picture stand for one side of it. */
const CELL = 6;
const DETAIL = 4;
/** Half the height of the view in model units, and the camera's distance. */
const HALF_HEIGHT = 3.4;
const CAMERA = 10;
/** The most octopuses at once, and how much of the view, in square px, each has to itself. */
const MOST = 7;
const ROOM = 185_000;
/** The most areas with words over them that are kept calm. */
const CALM_AREAS = 3;

const ARM_RING = 9;
const BODY_RINGS = 28;
const BODY_SEG = 28;
const WEB_ROWS = 7;
const WEB_COLS = 6;
/** How far down the arms the skin between them reaches. */
const WEB_REACH = 0.3;
const EYE_RINGS = 6;
const EYE_SEG = 10;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec): Vec => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Outline of mantle and head: [height, radius], from the tip down to where the arms start. */
const OUTLINE: Array<[number, number]> = [
  [1.6, 0], [1.57, 0.2], [1.47, 0.41], [1.28, 0.6], [1.02, 0.73], [0.74, 0.76], [0.48, 0.69],
  [0.25, 0.57], [0.06, 0.51], [-0.12, 0.53], [-0.3, 0.55], [-0.46, 0.51], [-0.6, 0.41], [-0.72, 0.24],
];
/** The outline between its points, as a smooth curve. */
const outlineAt = (u: number): [number, number] => {
  const p = u * (OUTLINE.length - 1);
  const i = Math.min(OUTLINE.length - 2, Math.floor(p));
  const t = p - i;
  const at = (k: number) => OUTLINE[clamp(k, 0, OUTLINE.length - 1)];
  const curve = (c: 0 | 1) => {
    const [a, b, d, e] = [at(i - 1)[c], at(i)[c], at(i + 1)[c], at(i + 2)[c]];
    return b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
  };
  return [curve(0), Math.max(0, curve(1))];
};
/** Mantle and head at rest, leaning back a little, with a brow over each eye. */
const bodyAt = (u: number, a: number): Vec => {
  const [y, r] = outlineAt(u);
  const brow = Math.exp(-(((y + 0.06) / 0.2) ** 2)) * (Math.exp(-(((a - 0.62) / 0.34) ** 2)) + Math.exp(-(((a - Math.PI + 0.62) / 0.34) ** 2)));
  const radius = r + 0.13 * brow;
  return [radius * Math.cos(a) * 1.04, y, radius * Math.sin(a) * 0.92 - 0.2 * smooth(0.1, 0.7, y) * y * y];
};

/** Per vertex: part (0 body, 1 arm, 2 skin between arms, 3 eye), a place and a normal; what those mean depends on the part. */
const STRIDE = 7;

function buildMesh(): { vertices: Float32Array; indices: Uint16Array } {
  const vertices: number[] = [];
  const indices: number[] = [];
  /** A sheet of vertices, `rows` by `cols`, joined into triangles. */
  const sheet = (rows: number, cols: number, part: number, vertex: (r: number, c: number) => [Vec, Vec]) => {
    const base = vertices.length / STRIDE;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const [place, normal] = vertex(r, c);
        vertices.push(part, ...place, ...normal);
        if (r === rows - 1 || c === cols - 1) continue;
        const i = base + r * cols + c;
        indices.push(i, i + 1, i + cols, i + 1, i + cols + 1, i + cols);
      }
    }
  };
  sheet(BODY_RINGS, BODY_SEG + 1, 0, (r, c) => {
    const u = r / (BODY_RINGS - 1);
    const a = (c / BODY_SEG) * Math.PI * 2;
    const between = (p: Vec, q: Vec): Vec => [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const down = between(bodyAt(Math.max(0.001, u - 0.012), a), bodyAt(Math.min(0.999, u + 0.012), a));
    const round = between(bodyAt(clamp(u, 0.004, 0.996), a - 0.03), bodyAt(clamp(u, 0.004, 0.996), a + 0.03));
    return [bodyAt(u, a), unit(cross(round, down))];
  });
  // Arms: around the arm, and [point along it, which arm].
  for (let arm = 0; arm < ARMS; arm++) {
    sheet(NODES, ARM_RING + 1, 1, (r, c) => {
      const a = (c / ARM_RING) * Math.PI * 2;
      return [[Math.cos(a), Math.sin(a), 0], [r, arm, 0]];
    });
  }
  // Skin: across from one arm to the next and how far along them, reaching less far halfway between.
  for (let arm = 0; arm < ARMS; arm++) {
    sheet(WEB_ROWS, WEB_COLS, 2, (r, c) => {
      const w = c / (WEB_COLS - 1);
      return [[w, (r / (WEB_ROWS - 1)) * WEB_REACH * (1 - 0.5 * Math.sin(Math.PI * w)), 0], [0, arm, (arm + 1) % ARMS]];
    });
  }
  for (const sign of [1, -1]) {
    const facing = unit([sign * 0.62, 0.1, 0.78]);
    const right = unit(cross([0, 1, 0], facing));
    const up = cross(facing, right);
    sheet(EYE_RINGS, EYE_SEG + 1, 3 + sign * 0.1, (r, c) => {
      const polar = (r / (EYE_RINGS - 1)) * Math.PI * 0.62;
      const a = (c / EYE_SEG) * Math.PI * 2;
      const [h, v, f] = [Math.sin(polar) * Math.cos(a), Math.sin(polar) * Math.sin(a), Math.cos(polar)];
      const n = [0, 1, 2].map((k) => right[k] * h + up[k] * v + facing[k] * f) as Vec;
      return [[h, v, f], n];
    });
  }
  return { vertices: Float32Array.from(vertices), indices: Uint16Array.from(indices) };
}

const MODEL_VS = `#version 300 es
precision highp float; precision highp sampler2D;
layout(location=0) in float part; layout(location=1) in vec3 place; layout(location=2) in vec3 normal;
uniform float aspect;
uniform sampler2D arms;
/** Per octopus: where it is and its size, its axes, and how full the mantle is. */
uniform vec4 body[${MOST}]; uniform mat3 axes[${MOST}]; uniform float squeeze[${MOST}];
out vec3 vNormal; out vec3 vWorld; out vec3 vSkin; out vec2 vLean; flat out float vPart; flat out float vOwn;
const float D = ${CAMERA.toFixed(1)}, H = ${HALF_HEIGHT.toFixed(1)}, N = 2.0, F = 24.0;
/** 0 the place, 1 the way the arm runs, 2 the way its back faces. */
vec3 node(float i, float arm, int what) { return texelFetch(arms, ivec2(int(i) * 3 + what, gl_InstanceID * ${ARMS} + int(arm)), 0).xyz; }
vec3 along(float i, float arm, int what) { float f = floor(i); return mix(node(f, arm, what), node(f + 1.0, arm, what), i - f); }
float thickness(float s) { return 0.27 * pow(max(0.0, 1.0 - s), 1.1) + 0.018; }
void main() {
  vec4 at = body[gl_InstanceID]; mat3 turn = axes[gl_InstanceID]; float full = squeeze[gl_InstanceID];
  vec3 p, n, d;
  vSkin = place;
  if (part < 0.5) {
    float mantle = smoothstep(0.1, 0.7, place.y);
    p = place * vec3(mix(1.0, full, mantle), 1.0 + 0.45 * (1.0 - full) * mantle, mix(1.0, full, mantle));
    p = at.xyz + turn * p * at.w; n = turn * normal; d = -turn[1];
  } else if (part < 1.5) {
    float s = normal.x / float(${NODES - 1});
    vec3 back = node(normal.x, normal.y, 2);
    d = node(normal.x, normal.y, 1);
    n = back * place.x + cross(d, back) * place.y;
    // The sucker side is flatter than the back.
    p = node(normal.x, normal.y, 0) + n * thickness(s) * at.w * (place.x < 0.0 ? 1.0 + 0.22 * place.x : 1.0);
    vSkin = vec3(place.xy, s);
  } else if (part < 2.5) {
    float i = place.y * float(${NODES - 1});
    n = normalize(mix(along(i, normal.y, 2), along(i, normal.z, 2), place.x));
    d = normalize(mix(along(i, normal.y, 1), along(i, normal.z, 1), place.x));
    p = mix(along(i, normal.y, 0), along(i, normal.z, 0), place.x) + n * thickness(place.y) * 0.45 * at.w;
    vSkin.z = normal.y;
  } else {
    p = at.xyz + turn * (vec3(part > 3.0 ? 0.46 : -0.46, -0.05, 0.37) + normal * 0.17) * at.w;
    n = turn * normal; d = turn[0];
  }
  vNormal = n; vWorld = p; vPart = part < 1.5 && part > 0.5 ? 1.0 + normal.y * 0.01 : floor(part + 0.5); vOwn = float(gl_InstanceID);
  vLean = d.xy;
  float w = D - p.z;
  gl_Position = vec4(p.x * D / (H * aspect), p.y * D / H, (w * (F + N) - 2.0 * F * N) / (F - N), w);
}`;

/** Red: light. Green: how the body leans here, as sin(2 x angle), so opposite directions count as one. Blue: shade, for light themes. */
const MODEL_FS = `#version 300 es
precision highp float;
in vec3 vNormal; in vec3 vWorld; in vec3 vSkin; in vec2 vLean; flat in float vPart; flat in float vOwn;
out vec4 color;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  vec3 view = normalize(vec3(0.0, 0.0, ${CAMERA.toFixed(1)}) - vWorld);
  vec3 n = normalize(vNormal);
  if (dot(n, view) < 0.0) n = -n;
  bool arm = vPart >= 1.0 && vPart < 1.5, web = vPart == 2.0, eye = vPart == 3.0;

  vec3 at = arm ? vec3(vSkin.xy * 0.9, vSkin.z * 16.0 + vPart * 700.0) : web ? vec3(vSkin.x * 2.0, vSkin.y * 14.0, vSkin.z * 5.0) : vSkin * 4.2;
  at += vOwn * 31.0;
  float mottle = 0.62 * noise(at) + 0.38 * noise(at * 2.7 + 9.0);
  float tone = 0.35 + 1.15 * mottle;

  vec3 key = normalize(vec3(-0.5, 0.78, 0.5)), back = normalize(vec3(0.75, 0.25, -0.35));
  float light = max(0.0, dot(n, key) * 0.8 + 0.2);
  float edge = pow(1.0 - max(0.0, dot(n, view)), 2.4);
  float shine = pow(max(0.0, dot(n, normalize(key + view))), 14.0);
  float l = 0.1 + 0.05 * tone + 0.4 * light * tone + 0.42 * shine * (0.25 + 1.2 * mottle) + 0.6 * edge * max(0.0, dot(n, back) + 0.3);

  if (arm) {
    float under = smoothstep(-0.2, -0.6, vSkin.x);
    // Two rows of suckers, closer together toward the end of the arm.
    float along = 26.0 * (1.0 - pow(1.0 - vSkin.z, 1.45));
    vec2 cup = vec2(fract(along + (vSkin.y > 0.0 ? 0.5 : 0.0)) - 0.5, (abs(vSkin.y) - 0.42) * 1.5);
    float ring = length(cup);
    l += under * (0.42 * smoothstep(0.42, 0.3, ring) - 0.34 * smoothstep(0.17, 0.08, ring)) * (1.0 - 0.5 * vSkin.z);
    l *= 0.55 + 0.45 * smoothstep(0.02, 0.2, vSkin.z);
  }
  if (web) l *= 0.62 + 0.2 * smoothstep(0.0, 0.25, vSkin.y);
  if (eye) {
    float slit = smoothstep(0.2, 0.12, abs(vSkin.y + 0.02)) * smoothstep(0.66, 0.5, abs(vSkin.x));
    l = mix(0.92, 0.0, max(slit, smoothstep(0.72, 0.86, length(vSkin.xy))));
  }
  // Never quite bare, so the body stays whole, and with a line around its edge.
  float shade = eye ? 1.0 - l : mix(0.2, 0.95, smoothstep(0.62, 0.12, l)) + 0.3 * edge;
  // What is further away sinks into the background.
  float near = mix(0.38, 1.0, smoothstep(-2.8, 0.4, vWorld.z));
  l *= near; shade *= near;
  vec2 lean = normalize(vLean + vec2(1e-5, 0.0));
  color = vec4(clamp(l, 0.0, 1.0), lean.x * lean.y + 0.5, clamp(shade, 0.0, 1.0), 1.0);
}`;

const DASH_VS = `#version 300 es
layout(location=0) in vec2 corner;
uniform sampler2D picture; uniform vec2 view; uniform ivec2 grid; uniform float time, shown; uniform bool light; uniform vec3 tint;
uniform vec4 calm[${CALM_AREAS}];
out vec4 vColor;
float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
void main() {
  ivec2 cell = ivec2(gl_InstanceID % grid.x, gl_InstanceID / grid.x);
  vec2 at = (vec2(cell) + 0.5) * ${CELL.toFixed(1)};
  vec2 uv = (vec2(cell) + 0.5) / vec2(grid); uv.y = 1.0 - uv.y;
  vec4 here = textureLod(picture, uv, ${Math.log2(DETAIL).toFixed(1)});
  // A faint glow around the body, uneven from row to row.
  vec4 around = textureLod(picture, uv, ${(Math.log2(DETAIL) + 2.8).toFixed(1)});
  float glow = light ? around.b : around.r;
  float row = float(cell.y) * 1.7 + floor(time * 1.5);
  glow *= 0.5 + 0.45 * mix(hash(row), hash(row + 1.0), fract(time * 1.5));
  float k = max(light ? here.b : here.r, glow) * shown;
  // Behind words only specks are left.
  for (int i = 0; i < ${CALM_AREAS}; i++) {
    vec2 off = max(abs(at - calm[i].xy) - calm[i].zw, 0.0);
    k *= mix(0.3, 1.0, smoothstep(0.0, 28.0, length(off)));
  }
  float body = here.a > 0.0 ? (here.g / here.a - 0.5) * 2.0 : 0.0;
  float turn = -0.62 * clamp(body, -1.0, 1.0);

  bool bright = k > 0.5;
  float grow = smoothstep(0.03, 0.42, k);
  vec2 size = bright ? vec2(1.12, mix(0.44, 0.84, smoothstep(0.5, 0.8, k))) : vec2(mix(0.13, 0.78, grow), mix(0.1, 0.27, grow));
  // All from the one colour: specks almost gray, thin dashes a little softer, highlights the colour itself with a deeper rim.
  // On white the deeper colour is for the deepest shade.
  vec3 faint = mix(vec3(light ? 0.64 : 0.4), tint, 0.3);
  vec3 thin = light ? tint : mix(tint, vec3(1.0), 0.14);
  vec3 rim = light ? tint : tint * 0.68, full = light ? tint * 0.74 : mix(tint, vec3(1.0), 0.06);
  vec3 c = bright ? mix(rim, full, light ? smoothstep(0.6, 0.95, k) : smoothstep(0.55, 0.62, k)) : mix(faint, thin, smoothstep(0.06, 0.26, k));
  vColor = vec4(c, 1.0) * (bright ? 1.0 : smoothstep(0.025, 0.12, k));

  vec2 p = corner * size * ${(CELL / 2).toFixed(1)};
  p = vec2(p.x * cos(turn) - p.y * sin(turn), p.x * sin(turn) + p.y * cos(turn));
  gl_Position = k < 0.03 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((at + p) / view * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}`;

const DASH_FS = `#version 300 es
precision mediump float;
in vec4 vColor; out vec4 color;
void main() { color = vColor; }`;

/** An area with words over it, in CSS px from the canvas's top left: only specks are drawn there. */
export interface CalmArea { left: number; top: number; width: number; height: number }

export class OctopusScene {
  private readonly gl: WebGL2RenderingContext;
  private readonly shoal: Shoal;
  private readonly indexCount: number;
  private readonly nodes = new Float32Array(MOST * ARMS * NODES * NODE_SIZE);
  private readonly nodeTexture: WebGLTexture;
  private readonly modelProgram: WebGLProgram;
  private readonly dashProgram: WebGLProgram;
  private readonly modelArray: WebGLVertexArrayObject;
  private readonly dashArray: WebGLVertexArrayObject;
  private readonly picture: WebGLTexture;
  private readonly depth: WebGLRenderbuffer;
  private readonly target: WebGLFramebuffer;
  private width = 0;
  private height = 0;
  private cols = 0;
  private rows = 0;
  private time = 0;

  /** Null where WebGL 2 isn't available. */
  static create(canvas: HTMLCanvasElement, random?: () => number): OctopusScene | null {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    return gl && new OctopusScene(canvas, gl, new Shoal(random));
  }

  private constructor(private readonly canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, shoal: Shoal) {
    this.gl = gl;
    this.shoal = shoal;
    this.modelProgram = this.program(MODEL_VS, MODEL_FS);
    this.dashProgram = this.program(DASH_VS, DASH_FS);

    const { vertices, indices } = buildMesh();
    this.indexCount = indices.length;
    this.modelArray = gl.createVertexArray()!;
    gl.bindVertexArray(this.modelArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    [1, 3, 3].reduce((offset, size, location) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
      return offset + size;
    }, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    this.nodeTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.nodeTexture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB32F, NODES * 3, MOST * ARMS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    this.dashArray = gl.createVertexArray()!;
    gl.bindVertexArray(this.dashArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.picture = gl.createTexture()!;
    this.depth = gl.createRenderbuffer()!;
    this.target = gl.createFramebuffer()!;
  }

  private program(vertex: string, fragment: string): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      const logs = gl.getAttachedShaders(program)!.map((s) => gl.getShaderInfoLog(s)).join('\n');
      throw new Error(`octopus shader: ${gl.getProgramInfoLog(program)}\n${logs}`);
    }
    return program;
  }

  /** Size in CSS px. */
  resize(width: number, height: number, dpr: number) {
    const { gl } = this;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.cols = Math.max(1, Math.ceil(width / CELL));
    this.rows = Math.max(1, Math.ceil(height / CELL));
    const [w, h] = [this.cols * DETAIL, this.rows * DETAIL];
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.picture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
  }

  /** Swims `seconds` on and draws that in `color` (#rrggbb); `shown` 0..1 fades the whole picture in. With a `lead` there is only that one. */
  draw(seconds: number, { color, light, shown, calm, lead }: { color: string; light: boolean; shown: number; calm: CalmArea[]; lead?: Lead }) {
    const { gl, cols, rows, shoal, nodes } = this;
    if (!cols || gl.isContextLost()) return;
    this.time += seconds;
    const aspect = cols / rows;
    const count = lead ? 1 : clamp(Math.round((this.width * this.height) / ROOM), 3, MOST);
    // The words and the message box between them make one block the octopuses had better not stay behind.
    const x = (px: number) => ((2 * px) / this.width - 1) * HALF_HEIGHT * aspect;
    const y = (px: number) => (1 - (2 * px) / this.height) * HALF_HEIGHT;
    const hidden = calm.length
      ? {
          left: x(Math.min(...calm.map((a) => a.left))),
          right: x(Math.max(...calm.map((a) => a.left + a.width))),
          top: y(Math.min(...calm.map((a) => a.top))),
          bottom: y(Math.max(...calm.map((a) => a.top + a.height))),
        }
      : undefined;
    shoal.advance(seconds, { x: HALF_HEIGHT * aspect, y: HALF_HEIGHT, hidden }, count, lead);

    const armSize = ARMS * NODES * NODE_SIZE;
    shoal.octopuses.forEach((o, i) => o.arms(nodes.subarray(i * armSize, (i + 1) * armSize)));
    gl.bindTexture(gl.TEXTURE_2D, this.nodeTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NODES * 3, count * ARMS, gl.RGB, gl.FLOAT, nodes);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, cols * DETAIL, rows * DETAIL);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.modelProgram);
    const model = (name: string) => gl.getUniformLocation(this.modelProgram, name);
    gl.uniform1f(model('aspect'), aspect);
    gl.uniform4fv(model('body'), shoal.octopuses.flatMap((o) => [...o.at, o.size]));
    gl.uniformMatrix3fv(model('axes'), false, shoal.octopuses.flatMap(({ axes: { x, y, z } }) => [...x, ...y, ...z]));
    gl.uniform1fv(model('squeeze'), shoal.octopuses.map((o) => o.squeeze));
    gl.bindVertexArray(this.modelArray);
    gl.drawElementsInstanced(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0, count);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const program = this.dashProgram;
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    gl.useProgram(program);
    gl.uniform2f(uniform('view'), this.width, this.height);
    gl.uniform2i(uniform('grid'), cols, rows);
    gl.uniform1f(uniform('time'), this.time);
    gl.uniform1f(uniform('shown'), shown);
    gl.uniform1i(uniform('light'), light ? 1 : 0);
    gl.uniform3fv(uniform('tint'), [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255));
    // An area that isn't there sits far outside the view.
    gl.uniform4fv(uniform('calm'), Array.from({ length: CALM_AREAS }, (_, i) => calm[i]).flatMap((a) => {
      return a ? [a.left + a.width / 2, a.top + a.height / 2, a.width / 2, a.height / 2] : [-1e4, -1e4, 0, 0];
    }));
    gl.bindVertexArray(this.dashArray);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cols * rows);
    gl.bindVertexArray(null);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
