/**
 * Toast stack container and queue hook for non-intrusive bottom-corner notifications.
 *
 * Exported Components & Hooks:
 * - `useToastStack(limit = 3)`: React hook managing an FIFO toast queue with push and remove handlers.
 * - `ToastStack`: Fixed viewport container rendering active notifications using `SwipeToast`.
 * - `StackToast`: Interface defining toast metadata (title, icon, action, fuse tone, timeout).
 *
 * Animation & Reduced-Motion Behavior:
 * - Individual toasts rendered via `SwipeToast` utilize CSS translate transitions and touch drag gestures.
 * - When `useReducedMotion()` is active, `SwipeToast` eliminates vertical entry translations
 *   (`[transform:none]!`), disables active button scaling, and enforces simple opacity fades.
 *
 * ClaudeChatView Consumption:
 * - `useToastStack` invoked at `ClaudeChatView` root; toasts pushed on completion of long background runs
 *   or file operations (`pushToast`), and rendered fixed at bottom right via `<ToastStack>`.
 */
import React, { useCallback, useRef, useState, type ReactNode } from 'react';
import SwipeToast from './SwipeToast.js';

export interface StackToast {
  id: number;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actionLabel?: ReactNode;
  onAction?: () => void;
  /** Fuse color; also hints the tone (green for done, red for failed). */
  tone?: string;
  duration?: number;
}

/** A tiny queue of SwipeToasts; keeps the last few and drops each once it is swiped or burns out. */
export function useToastStack(limit = 3) {
  const [toasts, setToasts] = useState<StackToast[]>([]);
  const seq = useRef(0);
  const push = useCallback(
    (t: Omit<StackToast, 'id'>) => {
      const id = ++seq.current;
      setToasts((prev) => [...prev, { ...t, id }].slice(-limit));
      return id;
    },
    [limit]
  );
  const remove = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);
  return { toasts, push, remove };
}

export const ToastStack: React.FC<{ toasts: StackToast[]; onRemove: (id: number) => void }> = ({ toasts, onRemove }) => (
  <div className="pointer-events-none fixed right-6 bottom-6 z-[60] flex w-[min(360px,calc(100vw-48px))] flex-col justify-end">
    {toasts.map((t) => (
      <div key={t.id} className="pointer-events-auto">
        <SwipeToast
          inline
          title={t.title}
          description={t.description}
          icon={t.icon}
          actionLabel={t.actionLabel}
          onAction={t.onAction}
          onClose={() => onRemove(t.id)}
          background="#1c1c1f"
          color="#f4f4f5"
          fuseColor={t.tone ?? '#a78bfa'}
          duration={t.duration ?? 5000}
          closeButton
          width={360}
        />
      </div>
    ))}
  </div>
);
