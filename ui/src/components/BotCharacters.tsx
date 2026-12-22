import type { ReactNode } from 'react';
import type { BotCharacter } from '../../../src/engine/bot.js';

const INK = '#2b2523';
/** A dark outline, so light characters still read on a light tile. */
const line = { stroke: INK, strokeWidth: 1.1, strokeLinejoin: 'round' as const };
const eye = (cx: number, cy: number, r = 1.6) => (
  <g>
    <circle cx={cx} cy={cy} r={r} fill={INK} />
    <circle cx={cx + r * 0.35} cy={cy - r * 0.4} r={r * 0.32} fill="#fff" />
  </g>
);
/** Shoulders at the bottom edge, so each face sits on the tile like a portrait. */
const shoulders = (fill: string) => <path d="M5 41c1-8 7-12 15-12s14 4 15 12z" fill={fill} {...line} />;

/** Each character drawn on a 40×40 grid, cropped at the shoulders. */
export const CHARACTERS: Record<BotCharacter, { label: [string, string]; art: ReactNode }> = {
  fox: {
    label: ['Tilki', 'Fox'],
    art: (
      <>
        {shoulders('#f08a3c')}
        <path d="M15 41c1-5 3-7.5 5-7.5s4 2.5 5 7.5z" fill="#fff4ea" />
        <path d="M8.5 6.5l3.5 12 7.5-6.5z" fill="#f08a3c" {...line} />
        <path d="M31.5 6.5l-3.5 12-7.5-6.5z" fill="#f08a3c" {...line} />
        <path d="M10.8 10l1.7 6 3.6-3.1z" fill="#ffd9b8" />
        <path d="M29.2 10l-1.7 6-3.6-3.1z" fill="#ffd9b8" />
        <path d="M8 19.5c0-6 5.4-9.5 12-9.5s12 3.5 12 9.5c0 5.2-4.4 10.3-12 10.5C12.4 29.8 8 24.7 8 19.5z" fill="#f08a3c" {...line} />
        <path d="M11.6 21.2c2.4 0 5.4 1 8.4 3.8 3-2.8 6-3.8 8.4-3.8-1 4.4-4.2 8.2-8.4 8.2s-7.4-3.8-8.4-8.2z" fill="#fff4ea" />
        {eye(15, 19)}
        {eye(25, 19)}
        <ellipse cx="20" cy="25" rx="1.7" ry="1.15" fill={INK} />
      </>
    ),
  },
  owl: {
    label: ['Baykuş', 'Owl'],
    art: (
      <>
        <path d="M10 15l1.5-8 5.5 5.5z" fill="#9b7653" {...line} />
        <path d="M30 15l-1.5-8-5.5 5.5z" fill="#9b7653" {...line} />
        <path d="M5 41c0-13 6-29 15-29s15 16 15 29z" fill="#9b7653" {...line} />
        <path d="M12 41c0-7 3.6-11 8-11s8 4 8 11z" fill="#ecd7b8" />
        <path d="M14 34.5q1.2 1 2.4 0M18.8 33.5q1.2 1 2.4 0M23.6 34.5q1.2 1 2.4 0" stroke="#b89670" strokeWidth="1" fill="none" strokeLinecap="round" />
        <circle cx="14.8" cy="20" r="5.2" fill="#fff" {...line} />
        <circle cx="25.2" cy="20" r="5.2" fill="#fff" {...line} />
        {eye(15.2, 20.2, 2.3)}
        {eye(24.8, 20.2, 2.3)}
        <path d="M18.4 23.6h3.2L20 27z" fill="#f2a33a" {...line} strokeWidth={0.9} />
      </>
    ),
  },
  frog: {
    label: ['Kurbağa', 'Frog'],
    art: (
      <>
        {shoulders('#5fae63')}
        <circle cx="12.8" cy="14.5" r="5.2" fill="#7cc97f" {...line} />
        <circle cx="27.2" cy="14.5" r="5.2" fill="#7cc97f" {...line} />
        <ellipse cx="20" cy="22.5" rx="14" ry="8.8" fill="#7cc97f" {...line} />
        <path d="M8 18.8c1.5-2.2 3-3 4.8-3s3.4.8 4.6 3M22.6 18.8c1.2-2.2 2.8-3 4.6-3s3.3.8 4.8 3" fill="#7cc97f" />
        <circle cx="12.8" cy="14.5" r="3.3" fill="#fff" />
        <circle cx="27.2" cy="14.5" r="3.3" fill="#fff" />
        {eye(13, 14.8, 1.7)}
        {eye(27, 14.8, 1.7)}
        <ellipse cx="10.5" cy="24.5" rx="2.1" ry="1.25" fill="#f59aa5" opacity="0.75" />
        <ellipse cx="29.5" cy="24.5" rx="2.1" ry="1.25" fill="#f59aa5" opacity="0.75" />
        <path d="M14.5 24.2c3 2.8 8 2.8 11 0" stroke={INK} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      </>
    ),
  },
  bear: {
    label: ['Ayı', 'Bear'],
    art: (
      <>
        {shoulders('#a8744f')}
        <circle cx="11" cy="11.5" r="4.6" fill="#a8744f" {...line} />
        <circle cx="29" cy="11.5" r="4.6" fill="#a8744f" {...line} />
        <circle cx="11" cy="11.5" r="2.3" fill="#d9a57f" />
        <circle cx="29" cy="11.5" r="2.3" fill="#d9a57f" />
        <circle cx="20" cy="20.5" r="11" fill="#a8744f" {...line} />
        <ellipse cx="20" cy="24.4" rx="5.2" ry="3.9" fill="#ecc9a7" />
        {eye(15.4, 18.8)}
        {eye(24.6, 18.8)}
        <ellipse cx="20" cy="22.9" rx="1.9" ry="1.25" fill={INK} />
        <path d="M18.3 25.6q1.7 1.3 3.4 0" stroke={INK} strokeWidth="1.1" fill="none" strokeLinecap="round" />
      </>
    ),
  },
  bunny: {
    label: ['Tavşan', 'Bunny'],
    art: (
      <>
        {shoulders('#f4f1ef')}
        <rect x="12" y="1.5" width="5.6" height="16" rx="2.8" fill="#f4f1ef" {...line} />
        <rect x="22.4" y="1.5" width="5.6" height="16" rx="2.8" fill="#f4f1ef" {...line} />
        <rect x="13.65" y="4" width="2.3" height="11" rx="1.15" fill="#f7b6c3" />
        <rect x="24.05" y="4" width="2.3" height="11" rx="1.15" fill="#f7b6c3" />
        <ellipse cx="20" cy="21.5" rx="10.6" ry="9.4" fill="#f4f1ef" {...line} />
        {eye(16, 20.4)}
        {eye(24, 20.4)}
        <ellipse cx="12.8" cy="24" rx="1.9" ry="1.15" fill="#f7b6c3" />
        <ellipse cx="27.2" cy="24" rx="1.9" ry="1.15" fill="#f7b6c3" />
        <path d="M18.7 23.3h2.6L20 24.8z" fill="#f08aa0" />
        <path d="M20 24.8v1.2M20 26q-1.2 1-2.2.3M20 26q1.2 1 2.2.3" stroke={INK} strokeWidth="0.9" fill="none" strokeLinecap="round" />
      </>
    ),
  },
  axolotl: {
    label: ['Aksolotl', 'Axolotl'],
    art: (
      <>
        <path d="M9.5 15.5L4.6 12.4M8.6 20H3.4M9.5 24.5l-4.9 3.1M30.5 15.5l4.9-3.1M31.4 20h5.2M30.5 24.5l4.9 3.1"
          stroke="#e46b92" strokeWidth="2.6" strokeLinecap="round" />
        {shoulders('#f6a8c2')}
        <ellipse cx="20" cy="20.5" rx="11.6" ry="9.8" fill="#f6a8c2" {...line} />
        {eye(15, 19.4)}
        {eye(25, 19.4)}
        <ellipse cx="11.8" cy="23.4" rx="2" ry="1.2" fill="#ec7aa0" opacity="0.8" />
        <ellipse cx="28.2" cy="23.4" rx="2" ry="1.2" fill="#ec7aa0" opacity="0.8" />
        <path d="M16.6 23.2c2 1.9 4.8 1.9 6.8 0" stroke={INK} strokeWidth="1.2" fill="none" strokeLinecap="round" />
      </>
    ),
  },
};

export const isCharacter = (avatar: string): avatar is BotCharacter => Object.prototype.hasOwnProperty.call(CHARACTERS, avatar);
