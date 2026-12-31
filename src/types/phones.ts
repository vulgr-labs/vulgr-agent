/** The phone preview beside the chat: iOS simulators, Android emulators and Android phones on a cable. */

export type PhonePlatform = 'ios' | 'android';

export interface Phone {
  id: string;
  platform: PhonePlatform;
  /** A real phone is only shown; it isn't Vulgr's to start or turn off. */
  kind: 'virtual' | 'real';
  name: string;
  /** The system's version, or how a real phone is connected. */
  detail: string;
  /** An emulator saves its memory as it turns off, which takes a while; a locked phone hasn't allowed USB debugging. */
  state: 'off' | 'starting' | 'on' | 'stopping' | 'locked';
  /** Why it last failed to start. */
  error?: string;
}

/** What has to be installed first: the platform's tools, or a phone to run on them. */
export type PhonesMissing = 'tools' | 'phones';

export interface PlatformPhones {
  phones: Phone[];
  missing?: PhonesMissing;
  /** Clicks and keys reach the phone. iOS needs AXe for it; Android always takes them. */
  touch: boolean;
}

export type PhoneKey = 'home' | 'back' | 'recents' | 'enter' | 'backspace';

/** Positions are shares of the screen, 0 to 1 from its top left corner. */
export type PhoneInput =
  | { type: 'down' | 'move' | 'up'; x: number; y: number }
  | { type: 'key'; key: PhoneKey }
  | { type: 'text'; text: string };

export type PhoneFrame =
  | { id: string; kind: 'video'; data: Uint8Array; key: boolean; codec?: string }
  | { id: string; kind: 'image'; data: Uint8Array };

const KEYS: PhoneKey[] = ['home', 'back', 'recents', 'enter', 'backspace'];

/** Checks what the window sent before it becomes a command on a phone. */
export function readPhoneInput(value: unknown): PhoneInput | null {
  const input = value as Partial<Record<'type' | 'x' | 'y' | 'key' | 'text', unknown>> | null;
  if (!input || typeof input !== 'object') return null;
  if (input.type === 'down' || input.type === 'move' || input.type === 'up') {
    const { x, y } = input;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const share = (n: number) => Math.min(1, Math.max(0, n));
    return { type: input.type, x: share(x), y: share(y) };
  }
  if (input.type === 'key') return KEYS.includes(input.key as PhoneKey) ? { type: 'key', key: input.key as PhoneKey } : null;
  if (input.type === 'text') return typeof input.text === 'string' && input.text.length > 0 && input.text.length <= 1000 ? { type: 'text', text: input.text } : null;
  return null;
}
