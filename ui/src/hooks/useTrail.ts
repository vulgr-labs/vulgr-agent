import { useEffect, useRef, useState } from 'react';

const LONGEST = 50;

/**
 * Back and forward through the places on screen, as in a browser. `current` names the place shown now;
 * `open` brings an earlier one back, or returns false when it is gone, and the next one is tried.
 */
export function useTrail(current: string, open: (place: string) => boolean) {
  const [trail, setTrail] = useState({ places: [current], at: 0 });
  /** Where a click on an arrow leads; the trail moves there only once that place is on screen. */
  const target = useRef<number | null>(null);

  useEffect(() => {
    const wanted = target.current;
    target.current = null;
    setTrail((t) => {
      if (t.places[t.at] === current) return t;
      if (wanted !== null && t.places[wanted] === current) return { ...t, at: wanted };
      const places = [...t.places.slice(0, t.at + 1), current].slice(-LONGEST);
      return { places, at: places.length - 1 };
    });
  }, [current]);

  const step = (by: 1 | -1) => () => {
    for (let i = trail.at + by; i >= 0 && i < trail.places.length; i += by) {
      if (trail.places[i] === current) continue;
      target.current = i;
      if (open(trail.places[i])) return;
    }
    target.current = null;
  };

  return {
    back: trail.at > 0 ? step(-1) : undefined,
    forward: trail.at < trail.places.length - 1 ? step(1) : undefined,
  };
}
