import React from 'react';

/** The three triangles of the logo, fitted to logo-mark.png. Their rounded corners come from the round-joined stroke. */
const TRIANGLES = [
  { d: 'M70 95H203L137 211Z', corner: 88 },
  { d: 'M310 95H443L375 210Z', corner: 88 },
  { d: 'M200 312H314L257 411Z', corner: 100 },
];

/** The logo as a vector, in `currentColor` unless a class says otherwise. */
export const VulgrMark: React.FC<{ size?: number; className?: string; style?: React.CSSProperties }> = ({ size = 24, className = '', style }) => (
  <svg
    viewBox="0 0 512 512"
    width={size}
    height={size}
    className={`vulgr-mark ${className}`}
    style={style}
    fill="currentColor"
    stroke="currentColor"
    strokeLinejoin="round"
    aria-hidden
  >
    {TRIANGLES.map(({ d, corner }) => (
      <path key={d} d={d} strokeWidth={corner} />
    ))}
  </svg>
);

/** "VULGR" set in Gremlin, as outlines so the font file itself isn't shipped. */
const WORDMARK = {
  width: 473.6,
  height: 73.8,
  d: 'M51.2 55.3L18.3 1.2L0 1.2L44.3 72.6L57.8 72.6L102.2 1.2L83.9 1.2ZM152.7 73.8C177.6 73.8 198.6 63 198.6 39.4L198.6 1.2L182.6 1.2L182.6 39.4C182.6 54.1 171.3 61.3 152.7 61.3C134 61.3 122.8 54.1 122.8 39.4L122.8 1.2L106.8 1.2L106.8 39.4C106.8 63 127.7 73.8 152.7 73.8ZM225.2 60.1L225.2 1.2L209.2 1.2L209.2 72.6L282.5 72.6L282.5 60.1ZM335.5 13C350.1 13 365.2 15.9 371.5 18.1L371.5 4.4C363.6 2.2 349.5 0 335.8 0C298.6 0 282 18.3 282 36.8C282 55.1 298.1 73.8 335.5 73.8C350.2 73.8 364.5 72 372.8 69.6L372.8 34.3L336.4 34.3L336.4 45.7L357 45.8L357 59.6C351 60.4 342.3 60.8 335.4 60.8C310 60.8 298.5 48.4 298.5 36.8C298.5 24.5 309.2 13 335.5 13ZM384 72.6L400 72.6L400 45.9L431.8 45.9L453.8 72.6L473.6 72.6L450.3 45.4C464.6 43.3 471.8 35.4 471.8 23.5C471.8 9.3 461.2 1.2 440.7 1.2L384 1.2ZM400 13.7L438.6 13.7C450.2 13.7 455.3 16.6 455.3 23.5C455.3 30.4 450 33.4 438.6 33.4L400 33.4Z',
};

/** The opening of an empty workspace: mark and wordmark, flat and quiet, in one muted color. */
export const VulgrBrand: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`vulgr-brand inline-flex max-w-full items-center gap-2.5 text-zinc-700 select-none ${className}`} aria-label="Vulgr" role="img">
    <VulgrMark size={26} className="flex-shrink-0" />
    <svg viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`} height={20} className="min-w-0" preserveAspectRatio="xMinYMid" fill="currentColor" aria-hidden>
      <path d={WORDMARK.d} />
    </svg>
  </div>
);
