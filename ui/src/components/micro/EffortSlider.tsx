/**
 * The effort track. The filled part smoulders at the level below the top; at the top level it
 * burns, with a plume rising from the thumb and embers drifting off. Reaching the top sets off
 * a burst. The fire keeps animating across system motion preferences, as the composer's does.
 *
 * Consumed in the chat's model picker, when the selected model has effort levels.
 */
import React, { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { useTheme } from '../../theme.js';
import { effortRgba, mixEffortColor } from '../../utils/effortVisuals.js';
import { FireCanvas } from './FireCanvas.js';

/** Half the thumb: how far the ends of the scale sit inside the track. */
const EDGE = 7;
/** The line is thin; the area that takes the pointer is taller. */
const HIT_H = 20;
const TRACK_H = 4;
const TRACK_TOP = (HIT_H - TRACK_H) / 2;
const PLUME_H = 40;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export interface EffortSliderProps<T extends string> {
  levels: T[];
  value: T | undefined;
  onChange: (level: T) => void;
  labelOf: (level: T) => string;
  title: string;
  lowHint: string;
  highHint: string;
  accent?: string;
}

export function EffortSlider<T extends string>({ levels, value, onChange, labelOf, title, lowHint, highHint, accent = '#D72323' }: EffortSliderProps<T>) {
  const { theme } = useTheme();
  const light = theme === 'light';
  const n = levels.length;
  const index = Math.max(0, value ? levels.indexOf(value) : 0);
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackW, setTrackW] = useState(430);
  const [hold, setHold] = useState(false);
  const hot = n > 1 && index === n - 1;
  const warm = n > 2 && index === n - 2;

  // A burst only when effort actually climbs to the top, not on opening the picker there.
  const [burst, setBurst] = useState(0);
  const previous = useRef(index);
  useEffect(() => {
    if (hot && previous.current !== index) setBurst((b) => b + 1);
    previous.current = index;
  }, [hot, index]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setTrackW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const set = (i: number) => {
    const next = clamp(i, 0, n - 1);
    if (next !== index) onChange(levels[next]);
  };
  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const k = (e.clientX - rect.left - EDGE) / Math.max(1, rect.width - 2 * EDGE);
    set(Math.round(k * (n - 1)));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
    if (step) {
      e.preventDefault();
      set(index + step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      set(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      set(n - 1);
    }
  };

  const stepPx = (trackW - 2 * EDGE) / Math.max(1, n - 1);
  const thumbX = EDGE + index * stepPx;
  const fillW = thumbX;
  const thumbK = thumbX / Math.max(1, trackW);
  const fillK = fillW / Math.max(1, trackW);
  const glow = effortRgba(accent.toLowerCase() === '#d72323' ? '#ff6428' : mixEffortColor(accent, '#ffffff', 0.25), 0.8);

  // Heat along the fill, strongest at the thumb; the flames stand tallest right around it.
  const source = (x: number) => (x > fillK ? 0 : 0.4 + 0.75 * Math.pow(x / Math.max(fillK, 0.001), 1.5));
  const cooling = (x: number) => {
    const near = Math.exp(-Math.pow((x - thumbK) / 0.035, 2));
    return 0.3 - 0.21 * near;
  };

  return (
    <div
      className="relative px-3.5 py-2.5 select-none"
      style={{ '--effort-accent': accent } as CSSProperties}
    >
      <div className="relative z-10 flex items-baseline justify-between text-[12px]">
        <span className="text-zinc-500">{title}</span>
        <span className={hot ? 'effort-hot-label' : 'text-zinc-300'}>{value ? labelOf(levels[index]) : ''}</span>
      </div>

      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-zinc-500">
      <span className="relative z-10">{lowHint}</span>
      <div className="relative min-w-0 flex-1">
        <div
          ref={trackRef}
          className="relative rounded-md cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ height: HIT_H }}
          role="slider"
          tabIndex={0}
          aria-label={title}
          aria-valuemin={0}
          aria-valuemax={n - 1}
          aria-valuenow={index}
          aria-valuetext={value ? labelOf(levels[index]) : undefined}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {}
            e.currentTarget.focus({ preventScroll: true });
            setHold(true);
            fromPointer(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) fromPointer(e);
          }}
          onPointerUp={() => setHold(false)}
          onPointerCancel={() => setHold(false)}
          onKeyDown={onKey}
        >
          <div className="absolute inset-x-0 rounded-full bg-fg/[0.12]" style={{ top: TRACK_TOP, height: TRACK_H }} />
          <div
            className="absolute left-0 rounded-full transition-[width,background] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
            style={{
              top: TRACK_TOP,
              height: TRACK_H,
              width: fillW,
              background: hot
                ? `linear-gradient(90deg, ${mixEffortColor(accent, light ? '#ffffff' : '#120605', 0.8)}, ${mixEffortColor(accent, light ? '#ffffff' : '#120605', 0.3)})`
                : light
                  ? 'linear-gradient(90deg, #d4d4d8, #a1a1aa)'
                  : 'linear-gradient(90deg, #6b6c73, #b4b5bb)',
            }}
          />
          {levels.map((l, k) => (
            <span
              key={l}
              className="absolute w-1 h-1 rounded-full bg-fg/30"
              style={{ top: HIT_H / 2 - 2, left: EDGE + k * stepPx - 2 }}
            />
          ))}
        </div>

        {/* Over the track and above it; clicks pass through to the track. */}
        <FireCanvas
          intensity={hot ? 1 : warm ? 0.32 : 0}
          source={source}
          cooling={cooling}
          burst={burst}
          accent={accent}
          embers={16}
          className="absolute left-0 right-0"
          style={{ bottom: TRACK_TOP, width: '100%', height: TRACK_H + PLUME_H }}
        />

        <div
          className="absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white pointer-events-none transition-[left,box-shadow,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{
            left: thumbX - EDGE,
            boxShadow: `0 0 0 ${hold ? 5 : 0}px ${light ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.15)'}, 0 1px 4px ${light ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.5)'}${hot ? `, 0 0 16px ${glow}` : ''}`,
            transform: hold ? 'scale(1.1)' : undefined,
          }}
        />
      </div>

      <span className="relative z-10">{highHint}</span>
      </div>
    </div>
  );
}
