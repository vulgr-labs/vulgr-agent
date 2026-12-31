import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Phone, PhoneKey } from '../types/phones.js';

/*
 * What the phone preview knows about iOS simulators and Android devices without starting
 * anything: where the tools are, what their lists say, how a screen recording splits into
 * frames, and what a drag of the mouse means on a phone. The processes are in electron/phoneManager.ts.
 */

const isDir = (dir: string) => { try { return statSync(dir).isDirectory(); } catch { return false; } };
const isFile = (file: string) => { try { return statSync(file).isFile(); } catch { return false; } };

export interface AndroidTools {
  adb: string;
  /** Missing where only platform-tools are installed: real phones work, nothing can be started. */
  emulator?: string;
}

/** The Android SDK's tools. An app started from the Dock or Start menu has no ANDROID_HOME, so the usual places count too. */
export function findAndroidTools(env: NodeJS.ProcessEnv = process.env, home = homedir(), platform: NodeJS.Platform = process.platform): AndroidTools | null {
  const exe = platform === 'win32' ? '.exe' : '';
  const roots = [
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
    platform === 'darwin' ? path.join(home, 'Library', 'Android', 'sdk')
      : platform === 'win32' ? path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Android', 'Sdk')
      : path.join(home, 'Android', 'Sdk'),
  ];
  for (const root of roots) {
    if (!root) continue;
    const adb = path.join(root, 'platform-tools', `adb${exe}`);
    if (!isFile(adb)) continue;
    const emulator = path.join(root, 'emulator', `emulator${exe}`);
    return { adb, emulator: isFile(emulator) ? emulator : undefined };
  }
  return null;
}

const readIni = (file: string): Record<string, string> => {
  const values: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at > 0) values[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return values;
};

/** The virtual devices made in Android Studio. One whose folder is gone can't start, so it is left out. */
export function listAvds(env: NodeJS.ProcessEnv = process.env, home = homedir()): Array<{ avd: string; name: string; detail: string }> {
  const folder = env.ANDROID_AVD_HOME
    || (env.ANDROID_USER_HOME && path.join(env.ANDROID_USER_HOME, 'avd'))
    || path.join(home, '.android', 'avd');
  let files: string[];
  try { files = readdirSync(folder); } catch { return []; }
  const found = [];
  for (const file of files.sort()) {
    if (!file.endsWith('.ini')) continue;
    const avd = file.slice(0, -4);
    try {
      const ini = readIni(path.join(folder, file));
      const dir = [ini.path, path.join(folder, `${avd}.avd`)].find((candidate) => candidate && isDir(candidate));
      if (!dir) continue;
      const config = readIni(path.join(dir, 'config.ini'));
      const api = /android-([\w.]+)/.exec(config['image.sysdir.1'] ?? '')?.[1] ?? /android-([\w.]+)/.exec(ini.target ?? '')?.[1];
      found.push({ avd, name: config['avd.ini.displayname'] || avd.replace(/_/g, ' '), detail: api ? `API ${api.replace(/\.0$/, '')}` : '' });
    } catch { /* half-made: not one that starts */ }
  }
  return found;
}

/** `adb devices -l`: what is connected, and whether it can be talked to yet. */
export function parseAdbDevices(output: string): Array<{ serial: string; state: string; model?: string }> {
  return output.split(/\r?\n/).flatMap((line) => {
    const match = /^(\S+)\s+(device|offline|unauthorized|authorizing|connecting|recovery|bootloader|no permissions)\b(.*)$/.exec(line);
    return match ? [{ serial: match[1], state: match[2], model: /\bmodel:(\S+)/.exec(match[3])?.[1]?.replace(/_/g, ' ') }] : [];
  });
}

interface SimctlDevice { udid: string; name: string; state: string; isAvailable?: boolean; deviceTypeIdentifier?: string }

const SIMULATOR_STATES: Record<string, Phone['state']> = { Booted: 'on', Booting: 'starting', 'Shutting Down': 'stopping' };

/** `simctl list -j devices`: the iPhones and iPads that can start, newest iOS first. */
export function parseSimulators(json: string): Array<Phone & { udid: string; type?: string }> {
  const { devices } = JSON.parse(json) as { devices?: Record<string, SimctlDevice[]> };
  const runtimes = Object.entries(devices ?? {})
    .flatMap(([key, list]) => {
      const version = /\.iOS-(\d+(?:-\d+)*)$/.exec(key)?.[1].replace(/-/g, '.');
      return version ? [{ version, list }] : [];
    })
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  return runtimes.flatMap(({ version, list }) => list.filter((device) => device.isAvailable !== false).map((device) => ({
    id: `ios:${device.udid}`,
    udid: device.udid,
    type: device.deviceTypeIdentifier,
    platform: 'ios' as const,
    kind: 'virtual' as const,
    name: device.name,
    detail: `iOS ${version}`,
    state: SIMULATOR_STATES[device.state] ?? 'off',
  })));
}

/** `wm size`: the screen in pixels; a size set by hand comes after the real one and counts. */
export function parseWmSize(output: string): { width: number; height: number } | null {
  const sizes = [...output.matchAll(/size:\s*(\d+)x(\d+)/g)];
  const last = sizes[sizes.length - 1];
  return last ? { width: Number(last[1]), height: Number(last[2]) } : null;
}

/** `dumpsys window displays`: quarter turns from upright. */
export function parseRotation(output: string): 0 | 1 | 2 | 3 {
  const match = /\bmRotation=(?:ROTATION_)?(\d+)/.exec(output);
  const value = match ? Number(match[1]) : 0;
  return ((value >= 90 ? value / 90 : value) % 4) as 0 | 1 | 2 | 3;
}

/** The size to record at: sharp enough for a panel, small enough for a phone to encode. Encoders want multiples of 8. */
export function recordingSize(width: number, height: number, shortSide = 720): { width: number; height: number } {
  const scale = Math.min(1, shortSide / Math.min(width, height));
  const fit = (value: number) => Math.max(8, Math.round((value * scale) / 8) * 8);
  return { width: fit(width), height: fit(height) };
}

export interface VideoFrame {
  data: Buffer;
  /** Can be shown without the frames before it. */
  key: boolean;
  /** For the decoder, from the stream's own settings; comes with key frames. */
  codec?: string;
}

/**
 * Cuts the H.264 that `screenrecord` writes into whole frames. A frame ends where the next one
 * starts, but a still screen sends no next one: the caller calls flush() once the pipe is quiet.
 */
export class FrameSplitter {
  private rest: Buffer = Buffer.alloc(0);
  /** Where the search for the next start code goes on, so no byte is looked at twice. */
  private from = 0;
  private units: number[] = [];

  push(chunk: Buffer): VideoFrame[] {
    this.rest = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
    const frames: VideoFrame[] = [];
    for (;;) {
      const mark = this.rest.indexOf('000001', this.from, 'hex');
      // The byte after the start code and the one after that say what the unit is.
      if (mark < 0 || mark + 4 >= this.rest.length) {
        this.from = mark < 0 ? Math.max(0, this.rest.length - 2) : mark;
        return frames;
      }
      const start = mark > 0 && this.rest[mark - 1] === 0 ? mark - 1 : mark;
      const type = this.rest[mark + 3] & 31;
      const isSlice = type === 1 || type === 5;
      // A picture's later slices go on from the first; first_mb_in_slice = 0 is written as a single 1 bit.
      const opensFrame = !isSlice || (this.rest[mark + 4] & 0x80) !== 0;
      if (opensFrame && this.hasPicture()) {
        frames.push(this.cut(start));
        this.from = 0;
        continue;
      }
      this.units.push(mark + 3);
      this.from = mark + 3;
    }
  }

  flush(): VideoFrame[] {
    return this.hasPicture() ? [this.cut(this.rest.length)] : [];
  }

  private typeAt(at: number) { return this.rest[at] & 31; }
  private hasPicture() { return this.units.some((at) => this.typeAt(at) === 1 || this.typeAt(at) === 5); }

  private cut(end: number): VideoFrame {
    const sps = this.units.find((at) => this.typeAt(at) === 7);
    const frame: VideoFrame = {
      data: Buffer.from(this.rest.subarray(0, end)),
      key: this.units.some((at) => this.typeAt(at) === 5),
      codec: sps === undefined ? undefined : `avc1.${this.rest.subarray(sps + 1, sps + 4).toString('hex')}`,
    };
    this.rest = this.rest.subarray(end);
    this.from = 0;
    this.units = [];
    return frame;
  }
}

export interface TouchPoint { x: number; y: number; at: number }
export type Gesture =
  | { kind: 'tap'; x: number; y: number }
  | { kind: 'hold'; x: number; y: number; ms: number }
  | { kind: 'swipe'; x: number; y: number; toX: number; toY: number; ms: number };

/** What a press, a drag and a release amount to, for phones that only take whole gestures. Points are shares of the screen. */
export function gestureOf(points: TouchPoint[]): Gesture | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first) return null;
  const ms = Math.max(0, last.at - first.at);
  const moved = Math.max(...points.map((p) => Math.hypot(p.x - first.x, p.y - first.y)));
  if (moved >= 0.015) return { kind: 'swipe', x: first.x, y: first.y, toX: last.x, toY: last.y, ms: Math.min(2000, Math.max(80, ms)) };
  return ms >= 450 ? { kind: 'hold', x: first.x, y: first.y, ms: Math.min(3000, ms) } : { kind: 'tap', x: first.x, y: first.y };
}

/** `input text` types only what an English keyboard has, takes %s for a space, and goes through the phone's shell. */
export function androidTextCommand(text: string): string | null {
  const typed = text.replace(/[^\x20-\x7e]/g, '');
  if (!typed) return null;
  // A literal "%s" would come out as a space; sent in two pieces it doesn't.
  return typed.split(/(?<=%)(?=s)/).map((part) => `input text '${part.replace(/ /g, '%s').replace(/'/g, `'\\''`)}'`).join('; ');
}

export const ANDROID_KEYS: Record<PhoneKey, string> = {
  home: 'KEYCODE_HOME',
  back: 'KEYCODE_BACK',
  recents: 'KEYCODE_APP_SWITCH',
  enter: 'KEYCODE_ENTER',
  backspace: 'KEYCODE_DEL',
};

/** The line of an emulator's output that says why it stopped. */
export function emulatorError(output: string): string {
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const said = lines.filter((line) => /^(?:FATAL|ERROR|PANIC)\b/i.test(line));
  return (said[said.length - 1] ?? lines[lines.length - 1] ?? '').replace(/^(?:FATAL|ERROR|PANIC)\s*[|:]\s*/i, '').slice(0, 300);
}
