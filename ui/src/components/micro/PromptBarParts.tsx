/*
 * Adapted from React Bits: https://reactbits.dev/micro/prompt-bar
 * Copyright (c) 2026 David Haz
 * MIT + Commons Clause License Condition v1.0
 * Used as part of the Vulgr application. See THIRD_PARTY_NOTICES.md and LICENSES/REACT_BITS.md.
 */
/**
 * PromptBar micro-components (reactbits.dev/micro/prompt-bar adapted for Vulgr).
 *
 * Exported Components:
 * - `SendGlyph`: SVG button glyph that morphs between send arrow and stop square.
 * - `ListeningBars`: Equalizer audio bars indicating active voice dictation.
 *
 * Animation & Reduced-Motion Behavior:
 * - `SendGlyph`: Animates path interpolation between ARROW_UP and SQUARE with spring
 *   squash and tilt using `motion/react`. When `useReducedMotion()` is enabled,
 *   duration snaps to 0 and tilt/squash transformations are disabled.
 * - `ListeningBars`: CSS keyframe equalizer animation (@keyframes prompt-bar-eq).
 *   When reduced motion is preferred, `motion-reduce:[&>i]:[animation:none]` halts
 *   bar oscillations while keeping static indicators visible.
 *
 * ClaudeChatView Consumption:
 * - `SendGlyph`: Consumed in prompt composer send/stop button (triggers `sendPrompt` or `handleStop`).
 * - `ListeningBars`: Consumed in prompt composer dictation button when `listening === true`.
 */
import React, { useEffect, useRef } from 'react';
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from 'motion/react';

const ARROW_UP = [12, 4.5, 18.5, 11, 14.25, 11, 14.25, 19.5, 9.75, 19.5, 9.75, 11, 5.5, 11];
const SQUARE = [12, 6, 18, 6, 18, 12, 18, 18, 6, 18, 6, 12, 6, 6];
const EASE_IN_OUT: [number, number, number, number] = [0.77, 0, 0.175, 1];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const pathAt = (a: number[], b: number[], t: number) => {
  let d = '';
  for (let i = 0; i < a.length; i += 2) {
    d += `${i ? 'L' : 'M'}${mix(a[i], b[i], t).toFixed(2)} ${mix(a[i + 1], b[i + 1], t).toFixed(2)}`;
  }
  return `${d}Z`;
};

const STYLE = `
@keyframes prompt-bar-eq { 0%, 100% { transform: scaleY(0.35); } 50% { transform: scaleY(1); } }
`;

interface SendGlyphProps {
  busy: boolean;
  morphDuration?: number;
  squash?: number;
  tilt?: number;
  className?: string;
}

/** Arrow that morphs (with a little squash) into a stop square while a run is busy. */
export function SendGlyph({ busy, morphDuration = 240, squash = 0.12, tilt = 8, className = 'h-4 w-4' }: SendGlyphProps) {
  const reduce = useReducedMotion();
  const svgRef = useRef<SVGSVGElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const dir = useRef(busy ? 1 : -1);
  const t = useMotionValue(busy ? 1 : 0);

  useEffect(() => {
    const target = busy ? 1 : 0;
    dir.current = busy ? 1 : -1;
    if (t.get() === target) return undefined;
    const controls = animate(t, target, reduce ? { duration: 0 } : { duration: morphDuration / 1000, ease: EASE_IN_OUT });
    return () => controls.stop();
  }, [busy, morphDuration, reduce, t]);

  useMotionValueEvent(t, 'change', (v) => {
    pathRef.current?.setAttribute('d', pathAt(ARROW_UP, SQUARE, v));
    const goo = reduce ? 0 : Math.sin(v * Math.PI);
    const sx = 1 - squash * goo;
    if (svgRef.current) {
      svgRef.current.style.transform = goo ? `rotate(${dir.current * tilt * goo}deg) scale(${sx}, ${1 / sx})` : '';
    }
  });

  return (
    <svg
      ref={svgRef}
      className={`block origin-center ${className}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path ref={pathRef} d={pathAt(ARROW_UP, SQUARE, t.get())} />
    </svg>
  );
}

/** Three bouncing bars shown on the mic button while it listens. */
export const ListeningBars: React.FC = () => (
  <span
    className="flex h-3.5 items-center gap-[2.5px] [&>i]:block [&>i]:h-full [&>i]:w-[2.5px] [&>i]:origin-center [&>i]:rounded-full [&>i]:bg-current [&>i]:[animation:prompt-bar-eq_900ms_ease-in-out_infinite] [&>i:nth-child(2)]:[animation-delay:150ms] [&>i:nth-child(3)]:[animation-delay:300ms] motion-reduce:[&>i]:[animation:none]"
    aria-hidden="true"
  >
    <style>{STYLE}</style>
    <i />
    <i />
    <i />
  </span>
);
