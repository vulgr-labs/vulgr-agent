import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
  ANDROID_KEYS, androidTextCommand, emulatorError, findAndroidTools, FrameSplitter, gestureOf, listAvds, parseAdbDevices, parseRotation, parseSimulators, parseWmSize, recordingSize,
  type AndroidTools, type TouchPoint, type VideoFrame,
} from '../src/engine/phones.js';
import type { Phone, PhoneFrame, PhoneInput, PhonePlatform, PlatformPhones } from '../src/types/phones.js';
import { agentSearchPath } from '../src/utils/agentSearchPath.js';

const exec = promisify(execFile);
/** A tool that hangs must not hang the panel. */
const TIMEOUT = 10_000;
/** `screenrecord` stops by itself after this many seconds, the most it allows; the next one takes over. */
const RECORD_SECONDS = 180;
/** A pipe quiet for this long has sent its frame to the end. */
const FRAME_GAP_MS = 12;
const IOS_FRAME_MS = 120;

const run = async (file: string, args: string[], timeout = TIMEOUT) =>
  (await exec(file, args, { timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true })).stdout;
const runBytes = async (file: string, args: string[]): Promise<Buffer> =>
  (await exec(file, args, { timeout: TIMEOUT, maxBuffer: 64 * 1024 * 1024, windowsHide: true, encoding: 'buffer' })).stdout;

type Known = Phone & {
  udid?: string;
  type?: string;
  avd?: string;
  /** What adb calls it; there while it runs. */
  serial?: string;
};

interface Screen { width: number; height: number; rotation: number }

/** One phone being shown: its picture, and the way touches get to it. */
interface Watch {
  stop: AbortController;
  screen?: Screen;
  points: TouchPoint[];
  console?: net.Socket;
  /** An open shell on the phone, so a key doesn't wait for a new connection. */
  shell?: ChildProcess;
  /** iOS: gestures go one after the other. */
  queue: Promise<unknown>;
}

/**
 * Lists, starts and shows phones for app development: iOS simulators through simctl, Android
 * emulators and phones through adb. Emulators run without a window of their own; the panel beside
 * the chat is their screen. What was started here is turned off when the app quits, as an emulator
 * nobody sees would otherwise keep running.
 */
export class PhoneManager {
  private known = new Map<string, Known>();
  private watches = new Map<string, Watch>();
  private emulators = new Map<string, ChildProcess>();
  private started = new Set<string>();
  private stopping = new Set<string>();
  private errors = new Map<string, string>();
  /** Emulator names and finished starts by serial, which don't change while it runs. */
  private avdOf = new Map<string, string>();
  private booted = new Set<string>();
  private listing: Partial<Record<PhonePlatform, Promise<PlatformPhones>>> = {};

  constructor(private onFrame: (frame: PhoneFrame) => void) {}

  /** One platform at a time, so a slow start of Xcode's simulator service doesn't hold up the Android phones. */
  list(platform: PhonePlatform): Promise<PlatformPhones> {
    return (this.listing[platform] ??= this.readList(platform).finally(() => { this.listing[platform] = undefined; }));
  }

  private async readList(platform: PhonePlatform): Promise<PlatformPhones> {
    const side = await (platform === 'ios' ? this.listIos() : this.listAndroid());
    for (const [id, phone] of this.known) if (phone.platform === platform) this.known.delete(id);
    for (const phone of side.phones) this.known.set(phone.id, phone);
    return {
      ...side,
      phones: side.phones.map(({ id, kind, name, detail, state }) => ({ id, platform, kind, name, detail, state, error: this.errors.get(id) })),
    };
  }

  private async listIos(): Promise<PlatformPhones & { phones: Known[] }> {
    if (process.platform !== 'darwin') return { phones: [], missing: 'tools', touch: false };
    // Asked first: without any developer tools xcrun would open Apple's install window.
    const xcode = await run('/usr/bin/xcode-select', ['-p']).catch(() => '');
    if (!xcode.trim() || /CommandLineTools/.test(xcode)) return { phones: [], missing: 'tools', touch: false };
    try {
      const phones = parseSimulators(await run('/usr/bin/xcrun', ['simctl', 'list', '-j', 'devices', 'available'], 30_000));
      return { phones, missing: phones.length ? undefined : 'phones', touch: !!findAxe() };
    } catch {
      return { phones: [], missing: 'tools', touch: false };
    }
  }

  private async listAndroid(): Promise<PlatformPhones & { phones: Known[] }> {
    const tools = findAndroidTools();
    if (!tools) return { phones: [], missing: 'tools', touch: true };
    const connected = parseAdbDevices(await run(tools.adb, ['devices', '-l']).catch(() => ''));
    const serials = new Set(connected.map((device) => device.serial));
    for (const serial of this.avdOf.keys()) if (!serials.has(serial)) this.avdOf.delete(serial);
    for (const serial of this.booted) if (!serials.has(serial)) this.booted.delete(serial);

    const running = new Map<string, { serial: string; on: boolean }>();
    const real: Known[] = [];
    await Promise.all(connected.map(async ({ serial, state, model }) => {
      if (!serial.startsWith('emulator-')) {
        real.push({
          id: `usb:${serial}`, serial, platform: 'android', kind: 'real', name: model ?? serial,
          detail: serial.includes(':') ? 'Wi-Fi' : 'USB', state: state === 'device' ? 'on' : 'locked',
        });
        return;
      }
      if (!this.avdOf.has(serial)) {
        const name = (await run(tools.adb, ['-s', serial, 'emu', 'avd', 'name']).catch(() => '')).split(/\r?\n/)[0].trim();
        if (name) this.avdOf.set(serial, name);
      }
      if (state === 'device' && !this.booted.has(serial)) {
        const done = await run(tools.adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed']).catch(() => '');
        if (done.trim() === '1') this.booted.add(serial);
      }
      const avd = this.avdOf.get(serial);
      if (avd) running.set(avd, { serial, on: this.booted.has(serial) });
    }));

    const avds = tools.emulator ? listAvds() : [];
    // One started from a folder this app doesn't look in still shows while it runs.
    for (const avd of running.keys()) if (!avds.some((entry) => entry.avd === avd)) avds.push({ avd, name: avd.replace(/_/g, ' '), detail: '' });
    const virtual = avds.map(({ avd, name, detail }): Known => {
      const live = running.get(avd);
      return {
        id: `avd:${avd}`, avd, serial: live?.serial, platform: 'android', kind: 'virtual', name, detail,
        state: !live && !this.emulators.has(`avd:${avd}`) ? 'off' : this.stopping.has(`avd:${avd}`) ? 'stopping' : live?.on ? 'on' : 'starting',
      };
    });
    for (const phone of virtual) if (phone.state === 'off') this.stopping.delete(phone.id);
    const phones = [...real.sort((a, b) => a.name.localeCompare(b.name)), ...virtual];
    return { phones, missing: phones.length ? undefined : 'phones', touch: true };
  }

  private phone(id: string): Known {
    const phone = this.known.get(id);
    if (!phone) throw new Error('This phone is no longer there');
    return phone;
  }

  private android(): AndroidTools {
    const tools = findAndroidTools();
    if (!tools) throw new Error('Android SDK not found');
    return tools;
  }

  async start(id: string): Promise<void> {
    const phone = this.phone(id);
    if (phone.kind !== 'virtual' || phone.state !== 'off') return;
    this.errors.delete(id);
    if (phone.udid) {
      this.started.add(id);
      try {
        await run('/usr/bin/xcrun', ['simctl', 'boot', phone.udid], 120_000);
      } catch (err) {
        this.started.delete(id);
        this.errors.set(id, processError(err));
      }
      return;
    }
    const { emulator } = this.android();
    if (!emulator || !phone.avd || this.emulators.has(id)) return;
    // Left to choose, an emulator without a window draws on the CPU, which is many times slower.
    const gpu = process.platform === 'linux' ? 'auto' : 'host';
    const child = spawn(emulator, ['-avd', phone.avd, '-no-window', '-no-boot-anim', '-gpu', gpu], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.emulators.set(id, child);
    this.started.add(id);
    let said = '';
    const listen = (data: Buffer) => { said = (said + data.toString()).slice(-4000); };
    child.stdout.on('data', listen);
    child.stderr.on('data', listen);
    child.once('error', (err) => { said += `\nERROR | ${err.message}`; });
    child.once('close', (code) => {
      this.emulators.delete(id);
      // Turned off from here it is no longer among the started ones.
      if (this.started.delete(id) && code !== 0) this.errors.set(id, emulatorError(said) || `Emulator stopped (${code ?? 'killed'})`);
    });
  }

  async stop(id: string): Promise<void> {
    const phone = this.phone(id);
    if (phone.kind !== 'virtual') return;
    this.unwatch(id);
    this.started.delete(id);
    if (phone.udid) await run('/usr/bin/xcrun', ['simctl', 'shutdown', phone.udid], 60_000);
    else {
      this.stopping.add(id);
      try {
        if (phone.serial) await run(this.android().adb, ['-s', phone.serial, 'emu', 'kill']);
        else this.emulators.get(id)?.kill();
      } catch (err) {
        this.stopping.delete(id);
        throw err;
      }
    }
  }

  /** Starts sending the phone's picture; it goes on until unwatch(). */
  watch(id: string): void {
    if (this.watches.has(id)) return;
    const phone = this.phone(id);
    if (phone.state !== 'on') return;
    const watch: Watch = { stop: new AbortController(), points: [], queue: Promise.resolve() };
    this.watches.set(id, watch);
    void (phone.udid ? this.showIos(phone, watch) : this.showAndroid(phone, watch)).catch(() => {}).finally(() => {
      if (this.watches.get(id) === watch) this.unwatch(id);
    });
  }

  unwatch(id: string): void {
    const watch = this.watches.get(id);
    if (!watch) return;
    this.watches.delete(id);
    watch.stop.abort();
    watch.console?.destroy();
    watch.shell?.kill();
  }

  unwatchAll(): void {
    for (const id of [...this.watches.keys()]) this.unwatch(id);
  }

  private async showIos(phone: Known, watch: Watch): Promise<void> {
    if (findAxe()) void iosScreen(phone.type).then((screen) => { watch.screen = screen; }).catch(() => {});
    let last = Buffer.alloc(0);
    let failures = 0;
    while (!watch.stop.signal.aborted) {
      const began = Date.now();
      try {
        const image = await runBytes('/usr/bin/xcrun', ['simctl', 'io', phone.udid!, 'screenshot', '--type=jpeg', '-']);
        if (watch.stop.signal.aborted) return;
        failures = 0;
        if (!image.equals(last)) this.onFrame({ id: phone.id, kind: 'image', data: image });
        last = Buffer.from(image);
      } catch {
        // Turned off, from here or elsewhere: the list says so on its next reading.
        if (++failures >= 5) return;
        await delay(500);
      }
      await delay(Math.max(0, IOS_FRAME_MS - (Date.now() - began)));
    }
  }

  private async androidScreen(adb: string, serial: string): Promise<Screen> {
    const said = await run(adb, ['-s', serial, 'shell', 'wm size; dumpsys window displays | grep mRotation=']);
    const size = parseWmSize(said);
    if (!size) throw new Error('No screen');
    const rotation = parseRotation(said);
    return rotation % 2 ? { width: size.height, height: size.width, rotation } : { ...size, rotation };
  }

  private async showAndroid(phone: Known, watch: Watch): Promise<void> {
    const { adb } = this.android();
    const serial = phone.serial!;
    const { signal } = watch.stop;
    if (phone.kind === 'virtual') watch.console = openConsole(Number(serial.split('-')[1]));
    let failures = 0;
    while (!signal.aborted) {
      const began = Date.now();
      const screen = await this.androidScreen(adb, serial);
      watch.screen = screen;
      if (signal.aborted) return;
      const size = recordingSize(screen.width, screen.height);
      const sent = await this.record(adb, serial, size, signal, async () => {
        const now = await this.androidScreen(adb, serial).catch(() => screen);
        return now.width !== screen.width || now.rotation !== screen.rotation;
      }, (frame) => this.onFrame({ id: phone.id, kind: 'video', ...frame }));
      // Some phones have no recorder: they are shown one screenshot at a time.
      if (!sent && Date.now() - began < 5000 && ++failures >= 3) return this.showAndroidShots(phone, adb, signal);
      if (sent) failures = 0;
      else if (!signal.aborted) await delay(500);
    }
  }

  /** One run of the phone's screen recorder; resolves with the number of frames once it ends. A turned screen ends it too, as its size is fixed. */
  private record(adb: string, serial: string, size: { width: number; height: number }, signal: AbortSignal, turned: () => Promise<boolean>, send: (frame: VideoFrame) => void): Promise<number> {
    return new Promise((resolve) => {
      const child = spawn(adb, ['-s', serial, 'exec-out', 'screenrecord', '--output-format=h264', '--size', `${size.width}x${size.height}`,
        '--bit-rate', '8000000', '--time-limit', String(RECORD_SECONDS), '-'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      const splitter = new FrameSplitter();
      let count = 0;
      let quiet: NodeJS.Timeout | undefined;
      const pass = (frames: VideoFrame[]) => { for (const frame of frames) { count++; if (!signal.aborted) send(frame); } };
      const end = () => { child.kill(); };
      const turnCheck = setInterval(() => { void turned().then((yes) => { if (yes) end(); }); }, 3000);
      signal.addEventListener('abort', end, { once: true });
      child.stdout.on('data', (chunk: Buffer) => {
        clearTimeout(quiet);
        pass(splitter.push(chunk));
        quiet = setTimeout(() => pass(splitter.flush()), FRAME_GAP_MS);
      });
      child.once('error', () => {});
      child.once('close', () => {
        clearTimeout(quiet);
        clearInterval(turnCheck);
        signal.removeEventListener('abort', end);
        resolve(count);
      });
    });
  }

  private async showAndroidShots(phone: Known, adb: string, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const image = await runBytes(adb, ['-s', phone.serial!, 'exec-out', 'screencap', '-p']);
      if (signal.aborted) return;
      this.onFrame({ id: phone.id, kind: 'image', data: image });
      await delay(200);
    }
  }

  /** Passes a touch, a key or typed text on to a phone that is being shown. */
  input(id: string, input: PhoneInput): void {
    const phone = this.known.get(id);
    const watch = this.watches.get(id);
    if (!phone || !watch) return;
    if (input.type === 'key' || input.type === 'text') {
      if (phone.udid) this.axe(watch, phone.udid, input.type === 'text' ? ['type', '--', input.text] : IOS_KEYS[input.key]);
      else this.shell(phone, watch, input.type === 'text' ? androidTextCommand(input.text) : `input keyevent ${ANDROID_KEYS[input.key]}`);
      return;
    }
    // An emulator takes the finger as it moves; its console counts in pixels of the upright screen.
    if (watch.console?.writable && watch.screen?.rotation === 0) {
      const { width, height } = watch.screen;
      watch.console.write(`event mouse ${Math.round(input.x * (width - 1))} ${Math.round(input.y * (height - 1))} 0 ${input.type === 'up' ? 0 : 1}\n`);
      return;
    }
    if (input.type === 'down') watch.points = [];
    else if (!watch.points.length) return;
    watch.points.push({ x: input.x, y: input.y, at: Date.now() });
    if (input.type !== 'up') return;
    const gesture = gestureOf(watch.points);
    watch.points = [];
    if (!gesture) return;
    const { screen } = watch;
    if (!screen) return;
    const x = (share: number) => String(Math.round(share * (screen.width - 1)));
    const y = (share: number) => String(Math.round(share * (screen.height - 1)));
    if (phone.udid) {
      this.axe(watch, phone.udid, gesture.kind === 'swipe'
        ? ['swipe', '--start-x', x(gesture.x), '--start-y', y(gesture.y), '--end-x', x(gesture.toX), '--end-y', y(gesture.toY)]
        : gesture.kind === 'hold' ? ['touch', '-x', x(gesture.x), '-y', y(gesture.y), '--down', '--up', '--delay', (gesture.ms / 1000).toFixed(1)]
        : ['tap', '-x', x(gesture.x), '-y', y(gesture.y)]);
    } else {
      this.shell(phone, watch, gesture.kind === 'tap' ? `input tap ${x(gesture.x)} ${y(gesture.y)}`
        : gesture.kind === 'hold' ? `input swipe ${x(gesture.x)} ${y(gesture.y)} ${x(gesture.x)} ${y(gesture.y)} ${gesture.ms}`
        : `input swipe ${x(gesture.x)} ${y(gesture.y)} ${x(gesture.toX)} ${y(gesture.toY)} ${gesture.ms}`);
    }
  }

  private shell(phone: Known, watch: Watch, command: string | null): void {
    if (!command) return;
    if (!watch.shell?.stdin?.writable) {
      watch.shell = spawn(this.android().adb, ['-s', phone.serial!, 'shell'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
      watch.shell.once('error', () => {});
      watch.shell.stdin!.on('error', () => {});
    }
    watch.shell.stdin!.write(`${command}\n`);
  }

  private axe(watch: Watch, udid: string, args: string[] | undefined): void {
    const axe = findAxe();
    if (!axe || !args) return;
    const [command, ...rest] = args;
    watch.queue = watch.queue.then(() => (watch.stop.signal.aborted ? undefined : run(axe, [command, '--udid', udid, ...rest]))).catch(() => {});
  }

  /** On quitting: turns off what was started here and leaves the rest alone. Doesn't wait for it. */
  stopAll(): void {
    this.unwatchAll();
    for (const id of this.started) {
      const phone = this.known.get(id);
      const [file, args] = phone?.udid ? ['/usr/bin/xcrun', ['simctl', 'shutdown', phone.udid]] as const
        : phone?.serial ? [this.android().adb, ['-s', phone.serial, 'emu', 'kill']] as const : [null, []] as const;
      if (file) spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true }).once('error', () => {}).unref();
      else this.emulators.get(id)?.kill();
    }
    this.started.clear();
  }
}

const IOS_KEYS: Record<Extract<PhoneInput, { type: 'key' }>['key'], string[] | undefined> = {
  home: ['button', 'home'],
  // HID key codes: Return and Backspace.
  enter: ['key', '40'],
  backspace: ['key', '42'],
  back: undefined,
  recents: undefined,
};

/** AXe (github.com/cameroncooke/AXe) taps and types on a simulator; simctl itself can't. */
function findAxe(): string | null {
  if (process.platform !== 'darwin') return null;
  for (const dir of agentSearchPath().split(path.delimiter)) {
    const file = path.join(dir, 'axe');
    if (existsSync(file)) return file;
  }
  return null;
}

/** A simulator's screen in points, which AXe counts in, from Xcode's description of the model. */
async function iosScreen(type: string | undefined): Promise<Screen | undefined> {
  const { devicetypes } = JSON.parse(await run('/usr/bin/xcrun', ['simctl', 'list', '-j', 'devicetypes'], 30_000)) as { devicetypes: Array<{ identifier: string; bundlePath?: string }> };
  const bundle = devicetypes.find((entry) => entry.identifier === type)?.bundlePath;
  if (!bundle) return undefined;
  const plist = path.join(bundle, 'Contents', 'Resources', 'capabilities.plist');
  const screen = JSON.parse(await run('/usr/bin/plutil', ['-extract', 'capabilities.ScreenDimensionsCapability', 'json', '-o', '-', plist])) as Record<string, number>;
  const scale = screen['main-screen-scale'] || 1;
  return { width: screen['main-screen-width'] / scale, height: screen['main-screen-height'] / scale, rotation: 0 };
}

/** An emulator's own control port on this computer: touches reach it at once, without a trip through adb. */
function openConsole(port: number): net.Socket | undefined {
  let token: string;
  try { token = readFileSync(path.join(homedir(), '.emulator_console_auth_token'), 'utf8').trim(); } catch { return undefined; }
  const socket = net.connect(port, '127.0.0.1');
  socket.setNoDelay(true);
  socket.on('error', () => {});
  socket.resume();
  socket.write(`auth ${token}\n`);
  return socket;
}

const processError = (err: unknown): string => {
  const { stderr, message } = err as { stderr?: string; message?: string };
  const lines = String(stderr || message || err).split('\n').map((line) => line.trim()).filter(Boolean);
  return (lines[lines.length - 1] ?? '').slice(0, 300);
};
