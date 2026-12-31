import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ChevronDown, Circle, House, Pointer, Power, Smartphone, Square, Triangle, X } from 'lucide-react';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui/spinner.js';
import type { Phone, PhoneFrame, PhoneInput, PhoneKey, PhonePlatform, PlatformPhones } from '../../../src/types/phones.js';
import { useI18n } from '../i18n/index.js';
import { ipcErrorText } from '../utils/ipcError.js';
import { FloatingMenu, type MenuPlace } from './FloatingMenu.js';
import { iconBtn } from './WindowChrome.js';

/*
 * The phones beside the chat, for app development: an iOS simulator and an Android device, each
 * live in a drawn phone that takes clicks, scrolling and typing. It covers the terminals, which
 * stay mounted below. An app an agent starts with the platform's own tools shows up here, since
 * these are the same simulators and emulators.
 */

type Shown = PhonePlatform | 'both';
const SHOWN_KEY = 'vulgr.phones.shown';
const pickedKey = (platform: PhonePlatform) => `vulgr.phones.${platform}`;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: not kept */ } };

const NAMES: Record<PhonePlatform, string> = { ios: 'iOS', android: 'Android' };
/** A screen's width over its height until the first picture comes. */
const USUAL_SCREEN: Record<PhonePlatform, number> = { ios: 1206 / 2622, android: 1080 / 2400 };
/** The frame's thickness and its corners' radius, as shares of the phone's shorter side. */
const BEZEL = 0.03;
const CORNER: Record<PhonePlatform, number> = { ios: 0.165, android: 0.115 };

/** The drawn phone around a screen of these proportions, in percent of its own size. */
function phoneShape(screen: number, corner: number) {
  const upright = screen <= 1;
  // Width over height of the whole phone, whose frame is as thick on every side.
  const ratio = upright ? 1 / ((1 - 2 * BEZEL) / screen + 2 * BEZEL) : (1 - 2 * BEZEL) * screen + 2 * BEZEL;
  const [w, h] = upright ? [1, 1 / ratio] : [ratio, 1];
  const inner = corner - BEZEL;
  return {
    ratio,
    padding: `${(BEZEL / w) * 100}%`,
    radius: `${(corner / w) * 100}% / ${(corner / h) * 100}%`,
    screenRadius: `${(inner / (w - 2 * BEZEL)) * 100}% / ${(inner / (h - 2 * BEZEL)) * 100}%`,
  };
}

/** Draws a phone's frames on a canvas, whether they come as video or as pictures. */
function framePainter(canvas: HTMLCanvasElement, onSize: (width: number, height: number) => void, onBroken: () => void) {
  const context = canvas.getContext('2d');
  let decoder: VideoDecoder | null = null;
  let closed = false;
  let pictures = 0;
  const draw = (image: VideoFrame | ImageBitmap, width: number, height: number) => {
    if (closed || !context) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      onSize(width, height);
    }
    context.drawImage(image, 0, 0);
  };
  const newDecoder = () => new VideoDecoder({
    output: (frame) => {
      draw(frame, frame.displayWidth, frame.displayHeight);
      frame.close();
    },
    error: () => {
      decoder = null;
      if (!closed) onBroken();
    },
  });
  return {
    push(frame: PhoneFrame) {
      if (closed) return;
      if (frame.kind === 'image') {
        const mine = ++pictures;
        void createImageBitmap(new Blob([frame.data as BlobPart])).then((bitmap) => {
          if (mine === pictures) draw(bitmap, bitmap.width, bitmap.height);
          bitmap.close();
        }).catch(() => {});
        return;
      }
      // Each run of the recorder opens with its settings; a turned phone has a new size.
      if (frame.key && frame.codec) {
        decoder ??= newDecoder();
        decoder.configure({ codec: frame.codec, optimizeForLatency: true });
      }
      if (decoder?.state !== 'configured') return;
      decoder.decode(new EncodedVideoChunk({ type: frame.key ? 'key' : 'delta', timestamp: Math.round(performance.now() * 1000), data: frame.data }));
    },
    close() {
      closed = true;
      if (decoder && decoder.state !== 'closed') decoder.close();
    },
  };
}

const KEYS: Record<string, PhoneKey> = { Enter: 'enter', Backspace: 'backspace' };

/** A running phone's live screen. */
const PhoneScreen: React.FC<{
  phone: Phone;
  touch: boolean;
  canvas: React.RefObject<HTMLCanvasElement | null>;
  onSize: (width: number, height: number) => void;
}> = ({ phone, touch, canvas, onSize }) => {
  const { t } = useI18n();
  const [live, setLive] = useState(false);
  const api = window.warpApi;
  const { id, platform } = phone;
  const send = useCallback((input: PhoneInput) => api.sendPhoneInput(id, input), [api, id]);
  const latest = useRef({ onSize });
  latest.current = { onSize };

  useEffect(() => {
    if (!canvas.current) return;
    let restarts = 0;
    const painter = framePainter(canvas.current, (width, height) => {
      setLive(true);
      latest.current.onSize(width, height);
    }, () => {
      // Only the start of a recording can be picked up again, so a new one is asked for.
      if (++restarts > 3) return;
      api.unwatchPhone(id);
      void api.watchPhone(id);
    });
    const off = api.onPhoneFrame((frame: PhoneFrame) => { if (frame.id === id) painter.push(frame); });
    void api.watchPhone(id);
    return () => {
      off();
      painter.close();
      api.unwatchPhone(id);
    };
  }, [api, id, canvas]);

  const pressed = useRef(false);
  const waiting = useRef<{ move?: PhoneInput; frame: number }>({ frame: 0 });
  const scroll = useRef<{ x: number; y: number; end?: number } | null>(null);
  const typed = useRef<{ text: string; timer?: number }>({ text: '' });
  const warned = useRef(false);
  useEffect(() => () => {
    cancelAnimationFrame(waiting.current.frame);
    window.clearTimeout(scroll.current?.end);
    window.clearTimeout(typed.current.timer);
  }, []);

  const place = (e: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };
  const flushMove = () => {
    cancelAnimationFrame(waiting.current.frame);
    const { move } = waiting.current;
    waiting.current = { frame: 0 };
    if (move) send(move);
  };
  const endScroll = () => {
    if (!scroll.current) return;
    window.clearTimeout(scroll.current.end);
    send({ type: 'up', x: scroll.current.x, y: scroll.current.y });
    scroll.current = null;
  };
  const release = (e: React.PointerEvent) => {
    if (!pressed.current) return;
    pressed.current = false;
    flushMove();
    send({ type: 'up', ...place(e) });
  };

  // React listens to the wheel passively, and the page must not scroll with the phone.
  const onWheel = useRef<(e: WheelEvent) => void>(() => {});
  onWheel.current = (e) => {
    e.preventDefault();
    if (pressed.current) return;
    const box = canvas.current!.getBoundingClientRect();
    if (!scroll.current) {
      scroll.current = place(e);
      send({ type: 'down', x: scroll.current.x, y: scroll.current.y });
    }
    const at = scroll.current;
    window.clearTimeout(at.end);
    at.x -= e.deltaX / box.width;
    at.y -= e.deltaY / box.height;
    // A finger at the edge can't go on: it lifts, and the next turn of the wheel puts it down again.
    if (at.x < 0.02 || at.x > 0.98 || at.y < 0.06 || at.y > 0.94) return endScroll();
    send({ type: 'move', x: at.x, y: at.y });
    at.end = window.setTimeout(endScroll, 90);
  };
  useEffect(() => {
    const element = canvas.current;
    if (!element || !touch) return;
    const listen = (e: WheelEvent) => onWheel.current(e);
    element.addEventListener('wheel', listen, { passive: false });
    return () => element.removeEventListener('wheel', listen);
  }, [canvas, touch]);

  const sendTyped = () => {
    window.clearTimeout(typed.current.timer);
    const { text } = typed.current;
    typed.current = { text: '' };
    if (text) send({ type: 'text', text });
  };
  const type = (text: string) => {
    if (platform === 'android' && /[^\x20-\x7e]/.test(text) && !warned.current) {
      warned.current = true;
      toast.info(t.phones.englishKeys);
    }
    typed.current.text += text;
    window.clearTimeout(typed.current.timer);
    typed.current.timer = window.setTimeout(sendTyped, 60);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
    const key = KEYS[e.key] ?? (e.key === 'Escape' && platform === 'android' ? 'back' : undefined);
    if (!key && e.key.length !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    if (!key) return type(e.key);
    sendTyped();
    send({ type: 'key', key });
  };

  return (
    <>
      <canvas
        ref={canvas}
        tabIndex={touch ? 0 : -1}
        role="img"
        aria-label={`${phone.name}, ${phone.detail}`}
        className={`absolute inset-0 h-full w-full touch-none outline-none ${live ? '' : 'invisible'}`}
        {...(touch && {
          onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => {
            if (e.button !== 0) return;
            endScroll();
            e.currentTarget.setPointerCapture(e.pointerId);
            pressed.current = true;
            send({ type: 'down', ...place(e) });
          },
          onPointerMove: (e: React.PointerEvent) => {
            if (!pressed.current) return;
            waiting.current.move = { type: 'move', ...place(e) };
            waiting.current.frame ||= requestAnimationFrame(flushMove);
          },
          onPointerUp: release,
          onPointerCancel: release,
          onKeyDown,
          onPaste: (e: React.ClipboardEvent) => {
            const text = e.clipboardData.getData('text/plain').replace(/\s+/g, ' ').slice(0, 1000);
            if (text) type(text);
          },
        })}
      />
      {!live && <Waiting label={t.phones.connecting} />}
    </>
  );
};

const Waiting: React.FC<{ label?: string }> = ({ label }) => (
  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[13px] text-white/60" role="status">
    <Spinner />
    {label}
  </div>
);

/** What an empty screen says, and the one thing to do about it. The screen is black in every theme, so its colors are fixed ones. */
const Notice: React.FC<{ title?: string; text?: string; error?: string; action?: { label: string; hint?: string; run: () => void } }> = ({ title, text, error, action }) => (
  <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-[9%] text-center text-[13px]">
    {title && <p className="text-white/90">{title}</p>}
    {text && <p className="leading-relaxed text-white/55 text-pretty">{text}</p>}
    {error && <p className="mt-2 max-h-[30%] overflow-y-auto text-[12px] leading-relaxed text-[#fca5a5] select-text break-words">{error}</p>}
    {action && (
      <button type="button" onClick={action.run} title={action.hint} className="mt-4 h-8 rounded-[8px] bg-white/[0.12] px-3.5 text-white/90 transition-colors hover:bg-white/20">
        {action.label}
      </button>
    )}
  </div>
);

/** Room under the phone for its name and buttons, in pixels. */
const FOOT = 44;

/** One platform: its phone, and under it which one it is and its buttons. */
const PhoneColumn: React.FC<{
  platform: PhonePlatform;
  visible: boolean;
  onRunCommand: (command: string) => void;
  onAttach?: (file: File) => void;
}> = ({ platform, visible, onRunCommand, onAttach }) => {
  const { t } = useI18n();
  const api = window.warpApi;
  const [picked, setPicked] = useState(() => read(pickedKey(platform)));
  const [screen, setScreen] = useState<{ id: string; ratio: number } | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [listed, setListed] = useState<PlatformPhones | null>(null);
  const [failed, setFailed] = useState(false);
  const side: PlatformPhones = listed ?? { phones: [], touch: false };

  const refresh = useCallback(async (): Promise<PlatformPhones | null> => {
    try {
      const next: PlatformPhones = await api.listPhones(platform);
      setListed((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
      setFailed(false);
      return next;
    } catch {
      setFailed(true);
      return null;
    }
  }, [api, platform]);
  // Phones also start, stop and get plugged in outside the app, so the list is read again now and then.
  useEffect(() => {
    if (!visible) return;
    let timer: number | undefined;
    let over = false;
    const next = async () => {
      const now = await refresh();
      if (!over) timer = window.setTimeout(next, now?.phones.some((entry) => entry.state === 'starting' || entry.state === 'stopping') ? 1500 : 4000);
    };
    void next();
    return () => {
      over = true;
      window.clearTimeout(timer);
    };
  }, [visible, refresh]);

  // The one picked here before; else one that runs already, or the first.
  const phone = side.phones.find((entry) => entry.id === picked) ?? side.phones.find((entry) => entry.state === 'on') ?? side.phones[0];
  const on = phone?.state === 'on';
  const starting = phone?.state === 'starting' || (!!phone && asked === phone.id && phone.state === 'off' && !phone.error);
  const shape = phoneShape(screen && screen.id === phone?.id ? screen.ratio : USUAL_SCREEN[platform], CORNER[platform]);

  const act = async (work: Promise<void>) => {
    try { await work; } catch (err) { toast.error(ipcErrorText(err)); }
    await refresh();
  };
  const start = (id: string) => {
    setAsked(id);
    void act(api.startPhone(id)).finally(() => setAsked(null));
  };
  const press = (key: PhoneKey) => phone && api.sendPhoneInput(phone.id, { type: 'key', key });
  const attach = () => canvas.current?.toBlob((blob) => {
    if (blob) onAttach?.(new File([blob], `${platform}.png`, { type: 'image/png' }));
  }, 'image/png');

  const notice = () => {
    if (!listed) return failed ? <Notice text={t.phones.listFailed} /> : <Waiting />;
    const link = (label: string, url: string) => ({ label, run: () => window.open(url, '_blank') });
    if (side.missing === 'tools') {
      return platform === 'ios'
        ? <Notice text={t.phones.iosTools} action={link(t.phones.getXcode, 'https://apps.apple.com/app/xcode/id497799835')} />
        : <Notice text={t.phones.androidTools} action={link(t.phones.getAndroid, 'https://developer.android.com/studio')} />;
    }
    if (!phone) {
      return platform === 'ios'
        ? <Notice text={t.phones.iosPhones} action={{ label: t.phones.downloadIos, hint: t.phones.downloadIosHint, run: () => onRunCommand('xcodebuild -downloadPlatform iOS') }} />
        : <Notice text={t.phones.androidPhones} action={link(t.phones.makeAndroid, 'https://developer.android.com/studio/run/managing-avds')} />;
    }
    if (starting) return <Waiting label={t.phones.starting} />;
    if (phone.state === 'stopping') return <Waiting label={t.phones.stopping} />;
    if (phone.state === 'locked') return <Notice title={phone.name} text={t.phones.locked} />;
    return <Notice title={phone.name} text={phone.detail} error={phone.error} action={{ label: t.phones.start, run: () => start(phone.id) }} />;
  };

  const tool = `${iconBtn()} disabled:opacity-30 disabled:pointer-events-none`;
  return (
    <section className="min-w-0 flex-1 p-4" aria-label={NAMES[platform]}>
      <div className="flex h-full flex-col items-center justify-center" style={{ containerType: 'size' }}>
        <div
          className="relative flex-shrink-0 bg-[#161618] shadow-[0_24px_48px_-20px_rgba(0,0,0,0.7),inset_0_0_0_1px_rgba(255,255,255,0.14)]"
          style={{ width: `min(100cqw, (100cqh - ${FOOT}px) * ${shape.ratio})`, aspectRatio: String(shape.ratio), padding: shape.padding, borderRadius: shape.radius }}
        >
          <div className="relative h-full w-full overflow-hidden bg-[#000]" style={{ borderRadius: shape.screenRadius }}>
            {phone && on
              ? visible && <PhoneScreen key={phone.id} phone={phone} touch={side.touch} canvas={canvas} onSize={(width, height) => setScreen({ id: phone.id, ratio: width / height })} />
              : notice()}
          </div>
        </div>

        <div className="flex max-w-full flex-shrink-0 items-end justify-center gap-1" style={{ height: FOOT }}>
          {phone && (
            <button
              type="button"
              onClick={(e) => {
                const button = e.currentTarget;
                setMenu(menu ? null : { row: button.getBoundingClientRect(), align: 'start', button });
              }}
              className="flex h-7 min-w-0 items-center gap-1 rounded-md px-2 text-[13px] text-zinc-300 transition-colors hover:bg-fg/[0.06] hover:text-zinc-100"
              title={t.phones.choose}
              aria-haspopup="menu"
              aria-expanded={!!menu}
            >
              <span className="truncate">{phone.name}</span>
              <ChevronDown size={13} className="flex-shrink-0 text-zinc-500" />
            </button>
          )}
          {on && (
            <>
              {platform === 'android' && (
                <button type="button" onClick={() => press('back')} className={tool} title={t.phones.back} aria-label={t.phones.back}><Triangle size={13} className="-rotate-90" /></button>
              )}
              {side.touch && (
                <button type="button" onClick={() => press('home')} className={tool} title={t.phones.home} aria-label={t.phones.home}>
                  {platform === 'android' ? <Circle size={13} /> : <House size={14} />}
                </button>
              )}
              {platform === 'android' && (
                <button type="button" onClick={() => press('recents')} className={tool} title={t.phones.recents} aria-label={t.phones.recents}><Square size={12} /></button>
              )}
              {!side.touch && (
                <button
                  type="button"
                  onClick={() => onRunCommand('brew install cameroncooke/axe/axe')}
                  className="flex h-7 flex-shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-zinc-400 transition-colors hover:bg-fg/[0.06] hover:text-zinc-100"
                  title={t.phones.touchHint}
                >
                  <Pointer size={13} />
                  {t.phones.touch}
                </button>
              )}
              {onAttach && (
                <button type="button" onClick={attach} disabled={screen?.id !== phone.id} className={tool} title={t.phones.attach} aria-label={t.phones.attach}><Camera size={15} /></button>
              )}
            </>
          )}
        </div>
      </div>
      {menu && phone && (
        <FloatingMenu
          place={menu}
          onClose={() => setMenu(null)}
          groups={[
            side.phones.map((entry) => ({
              icon: <Smartphone />,
              label: entry.detail ? `${entry.name} · ${entry.detail}` : entry.name,
              on: entry.id === phone.id,
              run: () => {
                setPicked(entry.id);
                write(pickedKey(platform), entry.id);
              },
            })),
            phone.kind === 'virtual' && (on || starting) ? [{ icon: <Power />, label: t.phones.turnOff, run: () => void act(api.stopPhone(phone.id)) }] : [],
          ]}
        />
      )}
    </section>
  );
};

export interface PhonesViewProps {
  /** Off while the panel is hidden: the phones keep running, but nothing is drawn. */
  visible: boolean;
  onClose: () => void;
  /** Runs an install command in a terminal, where its progress and questions show. */
  onRunCommand: (command: string) => void;
  /** Adds a picture of the screen to the message being written; missing where there is no message box for it. */
  onAttach?: (file: File) => void;
}

export const PhonesView: React.FC<PhonesViewProps> = ({ visible, onClose, onRunCommand, onAttach }) => {
  const { t } = useI18n();
  const [shown, setShown] = useState<Shown>(() => {
    const saved = read(SHOWN_KEY);
    return saved === 'ios' || saved === 'android' ? saved : 'both';
  });
  const [inFront, setInFront] = useState(() => !document.hidden);
  useEffect(() => {
    const change = () => setInFront(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  const active = visible && inFront;

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Escape in the chat's message box or a menu is theirs.
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, [contenteditable="true"], [role="menu"], [role="dialog"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  // iOS simulators exist only on a Mac; elsewhere there is nothing to choose between.
  const hasIos = window.warpApi.platform === 'darwin';
  const platforms: PhonePlatform[] = !hasIos ? ['android'] : shown === 'both' ? ['ios', 'android'] : [shown];
  const choose = (next: Shown) => {
    setShown(next);
    write(SHOWN_KEY, next);
  };

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-base-app animate-overlay-in">
      <div className="flex h-10 flex-shrink-0 items-center justify-between border-b border-line px-3">
        {hasIos ? (
          <div className="flex items-center gap-0.5" role="group" aria-label={t.phones.title}>
            {(['ios', 'android', 'both'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => choose(option)}
                aria-pressed={shown === option}
                className={`h-7 rounded-md px-2.5 text-[13px] transition-colors ${shown === option ? 'bg-fg/[0.08] text-zinc-100' : 'text-zinc-500 hover:bg-fg/[0.05] hover:text-zinc-200'}`}
              >
                {option === 'both' ? t.phones.both : NAMES[option]}
              </button>
            ))}
          </div>
        ) : (
          <span className="text-[13px] text-zinc-200">{NAMES.android}</span>
        )}
        <button type="button" onClick={onClose} className={iconBtn()} title={`${t.common.close} (Esc)`} aria-label={t.common.close}>
          <X size={15} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        {platforms.map((platform) => <PhoneColumn key={platform} platform={platform} visible={active} onRunCommand={onRunCommand} onAttach={onAttach} />)}
      </div>
    </div>
  );
};
