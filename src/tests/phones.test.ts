import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  androidTextCommand, emulatorError, findAndroidTools, FrameSplitter, gestureOf, listAvds, parseAdbDevices, parseRotation, parseSimulators, parseWmSize, recordingSize,
} from '../engine/phones.js';
import { readPhoneInput } from '../types/phones.js';

describe('finding phones', () => {
  let home: string;
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'vulgr-phones-')); });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  test('finds the Android SDK in its usual place without ANDROID_HOME', () => {
    assert.equal(findAndroidTools({}, home, 'darwin'), null);
    const sdk = join(home, 'Library', 'Android', 'sdk');
    mkdirSync(join(sdk, 'platform-tools'), { recursive: true });
    writeFileSync(join(sdk, 'platform-tools', 'adb'), '');
    assert.deepEqual(findAndroidTools({}, home, 'darwin'), { adb: join(sdk, 'platform-tools', 'adb'), emulator: undefined });
    mkdirSync(join(sdk, 'emulator'));
    writeFileSync(join(sdk, 'emulator', 'emulator'), '');
    assert.equal(findAndroidTools({ ANDROID_HOME: join(home, 'gone') }, home, 'darwin')?.emulator, join(sdk, 'emulator', 'emulator'));
  });

  test('lists virtual devices by their names, without the ones whose folder is gone', () => {
    const avds = join(home, '.android', 'avd');
    mkdirSync(join(avds, 'pixel_7.avd'), { recursive: true });
    writeFileSync(join(avds, 'pixel_7.ini'), `path=${join(avds, 'pixel_7.avd')}\ntarget=android-35\n`);
    writeFileSync(join(avds, 'pixel_7.avd', 'config.ini'), 'avd.ini.displayname=Pixel 7\nimage.sysdir.1=system-images/android-36.0/google_apis/arm64-v8a/\n');
    writeFileSync(join(avds, 'Pixel_9.ini'), `path=${join(avds, 'Pixel_9.avd')}\ntarget=android-37.0\n`);
    assert.deepEqual(listAvds({}, home), [{ avd: 'pixel_7', name: 'Pixel 7', detail: 'API 36' }]);
    assert.deepEqual(listAvds({ ANDROID_AVD_HOME: join(home, 'none') }, home), []);
  });

  test('reads adb devices, with the daemon messages before them', () => {
    const output = '* daemon started successfully\nList of devices attached\nemulator-5554          device product:sdk model:sdk_gphone64_arm64 device:emu64a transport_id:1\nR5CT10\tunauthorized usb:1-1 transport_id:2\n\n';
    assert.deepEqual(parseAdbDevices(output), [
      { serial: 'emulator-5554', state: 'device', model: 'sdk gphone64 arm64' },
      { serial: 'R5CT10', state: 'unauthorized', model: undefined },
    ]);
  });

  test('lists iOS simulators newest first, and no watches or broken ones', () => {
    const key = (name: string) => `com.apple.CoreSimulator.SimRuntime.${name}`;
    const list = parseSimulators(JSON.stringify({ devices: {
      [key('iOS-9-3')]: [{ udid: 'A', name: 'iPhone 6s', state: 'Shutdown', isAvailable: true }, { udid: 'D', name: 'iPhone 6', state: 'Shutting Down', isAvailable: true }],
      [key('watchOS-27-0')]: [{ udid: 'W', name: 'Watch', state: 'Booted', isAvailable: true }],
      [key('iOS-27-1')]: [
        { udid: 'B', name: 'iPhone 18 Pro', state: 'Booted', isAvailable: true, deviceTypeIdentifier: 'type' },
        { udid: 'C', name: 'iPhone 17', state: 'Shutdown', isAvailable: false },
      ],
    } }));
    assert.deepEqual(list.map((phone) => [phone.id, phone.detail, phone.state]), [['ios:B', 'iOS 27.1', 'on'], ['ios:A', 'iOS 9.3', 'off'], ['ios:D', 'iOS 9.3', 'stopping']]);
    assert.deepEqual(parseSimulators('{"devices":{}}'), []);
  });

  test('reads the screen size and which way it is turned', () => {
    assert.deepEqual(parseWmSize('Physical size: 1440x3120\nOverride size: 1080x2340\n'), { width: 1080, height: 2340 });
    assert.equal(parseWmSize('error'), null);
    assert.equal(parseRotation('mRotation=undefined}\n mDisplayRotation=ROTATION_270 mRotation=ROTATION_90}'), 1);
    assert.equal(parseRotation('    mRotation=3 mDeferredRotationPauseCount=0'), 3);
    assert.equal(parseRotation(''), 0);
    assert.deepEqual(recordingSize(1440, 3120), { width: 720, height: 1560 });
    assert.deepEqual(recordingSize(2400, 1080), { width: 1600, height: 720 });
  });

  test('says why an emulator stopped', () => {
    assert.equal(emulatorError('INFO | starting\nFATAL | Not enough space to create userdata partition.\nINFO | bye\n'), 'Not enough space to create userdata partition.');
    assert.equal(emulatorError(''), '');
  });
});

describe('FrameSplitter', () => {
  const unit = (type: number, ...rest: number[]) => Buffer.from([0, 0, 0, 1, 0x60 | type, ...rest]);
  const sps = unit(7, 0x42, 0xc0, 0x2a, 0x8d);
  const pps = unit(8, 0xce, 0x01);
  const key = unit(5, 0xb8, 1, 2, 3);
  const next = unit(1, 0x9a, 4, 5);
  const secondSlice = unit(1, 0x1a, 6, 7);
  const stream = Buffer.concat([sps, pps, key, next, secondSlice, next]);
  const expected = [Buffer.concat([sps, pps, key]), Buffer.concat([next, secondSlice]), next];

  test('cuts whole frames, wherever the pipe cut them', () => {
    for (const size of [1, 2, 3, 5, 7, 11, stream.length]) {
      const splitter = new FrameSplitter();
      const frames = [];
      for (let at = 0; at < stream.length; at += size) frames.push(...splitter.push(stream.subarray(at, at + size)));
      frames.push(...splitter.flush());
      assert.deepEqual(frames.map((frame) => frame.data.toString('hex')), expected.map((data) => data.toString('hex')), `pieces of ${size}`);
      assert.deepEqual(frames.map((frame) => [frame.key, frame.codec]), [[true, 'avc1.42c02a'], [false, undefined], [false, undefined]]);
    }
  });

  test('has nothing to flush before a picture came, or twice', () => {
    const splitter = new FrameSplitter();
    splitter.push(sps);
    assert.deepEqual(splitter.flush(), []);
    splitter.push(Buffer.concat([pps, key]));
    assert.equal(splitter.flush().length, 1);
    assert.deepEqual(splitter.flush(), []);
  });
});

describe('touching a phone', () => {
  test('tells a tap, a long press and a swipe apart', () => {
    const at = (x: number, y: number, ms: number) => ({ x, y, at: ms });
    assert.equal(gestureOf([]), null);
    assert.deepEqual(gestureOf([at(0.5, 0.5, 0), at(0.505, 0.5, 90)]), { kind: 'tap', x: 0.5, y: 0.5 });
    assert.deepEqual(gestureOf([at(0.5, 0.5, 0), at(0.5, 0.5, 800)]), { kind: 'hold', x: 0.5, y: 0.5, ms: 800 });
    assert.deepEqual(gestureOf([at(0.5, 0.8, 0), at(0.5, 0.2, 20)]), { kind: 'swipe', x: 0.5, y: 0.8, toX: 0.5, toY: 0.2, ms: 80 });
  });

  test('types text without letting the phone shell read it', () => {
    assert.equal(androidTextCommand('a b'), "input text 'a%sb'");
    assert.equal(androidTextCommand("it's; rm -rf /"), "input text 'it'\\''s;%srm%s-rf%s/'");
    assert.equal(androidTextCommand('100%sure'), "input text '100%'; input text 'sure'");
    assert.equal(androidTextCommand('ğş'), null);
    assert.equal(androidTextCommand('a\nreboot'), "input text 'areboot'");
  });

  test('takes only input it knows', () => {
    assert.deepEqual(readPhoneInput({ type: 'down', x: 1.4, y: -1 }), { type: 'down', x: 1, y: 0 });
    assert.equal(readPhoneInput({ type: 'down', x: NaN, y: 0 }), null);
    assert.equal(readPhoneInput({ type: 'key', key: 'reboot' }), null);
    assert.deepEqual(readPhoneInput({ type: 'key', key: 'home' }), { type: 'key', key: 'home' });
    assert.equal(readPhoneInput({ type: 'text', text: '' }), null);
    assert.equal(readPhoneInput('x'), null);
  });
});
