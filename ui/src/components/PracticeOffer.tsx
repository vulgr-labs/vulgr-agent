import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Puzzle, X } from 'lucide-react';
import { useI18n } from '../i18n/index.js';

/** A short run is over before anyone could read a problem, so the offer waits this long. */
const OFFER_AFTER_MS = 8_000;
const OFFER_KEY = 'vulgr.practice.offer';

const listeners = new Set<() => void>();
const readOffer = () => {
  try {
    return localStorage.getItem(OFFER_KEY) !== '0';
  } catch {
    return true;
  }
};

/** Whether to suggest a problem while an agent works; the chat and the Practice panel share it. */
export function usePracticeOffer(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore((changed) => (listeners.add(changed), () => listeners.delete(changed)), readOffer);
  const set = (next: boolean) => {
    try {
      localStorage.setItem(OFFER_KEY, next ? '1' : '0');
    } catch {
      // Private mode: the choice can't be kept.
    }
    listeners.forEach((changed) => changed());
  };
  return [on, set];
}

/** One quiet line under a running agent's status. Mount it while the agent works. */
export const PracticeOffer: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { t } = useI18n();
  const [on, setOn] = usePracticeOffer();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), OFFER_AFTER_MS);
    return () => clearTimeout(id);
  }, []);
  if (!on || !ready) return null;
  return (
    <div className="group flex items-center gap-1 px-0.5 text-[12px] text-zinc-500 animate-in fade-in duration-300 motion-reduce:animate-none">
      <button type="button" onClick={onOpen} className="flex items-center gap-2 rounded-md py-0.5 hover:text-zinc-200 transition-colors">
        <Puzzle size={13} className="mx-px" />
        {t.practice.offer}
      </button>
      <button
        type="button"
        onClick={() => setOn(false)}
        title={t.practice.offerOff}
        aria-label={t.practice.offerOff}
        className="flex size-5 items-center justify-center rounded opacity-0 transition-opacity hover:text-zinc-200 focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X size={12} />
      </button>
    </div>
  );
};
