import React from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button.js';

/*
 * The pieces full-window pages are made of, matching Settings: a titled group of rows split by
 * hairlines, and rows with the name on the left and the control on the right.
 */

export const PageGroup: React.FC<{ title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }> = ({ title, hint, action, children }) => (
  <section className="mb-7">
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">{title}</h3>
        {hint && <p className="mt-1 text-[12px] leading-relaxed text-zinc-600">{hint}</p>}
      </div>
      {action}
    </div>
    <div className="mt-1.5 divide-y divide-line border-t border-line">{children}</div>
  </section>
);

export const PageRow: React.FC<{
  label: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  stacked?: boolean;
  wide?: boolean;
  children?: React.ReactNode;
}> = ({ label, hint, icon, stacked, wide, children }) => (
  <div className={`py-3 ${stacked ? '' : 'flex items-center gap-6'}`}>
    <div className="flex min-w-0 flex-1 items-start gap-2.5">
      {icon && <span className="mt-[3px] flex w-4 shrink-0 justify-center text-zinc-500">{icon}</span>}
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-zinc-100">{label}</div>
        {hint && <div className="mt-1 text-[12px] leading-relaxed text-zinc-500">{hint}</div>}
      </div>
    </div>
    {children && <div className={stacked ? 'mt-2.5' : `flex flex-shrink-0 items-center justify-end gap-1.5 ${wide ? 'w-[240px]' : ''}`}>{children}</div>}
  </div>
);

/** A quiet line for an empty list. */
export const PageEmpty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="py-3 text-[12.5px] text-zinc-500">{children}</p>
);

/** A value to copy, such as a URL or a secret shown once. */
export const CopyField: React.FC<{ value: string; label: string }> = ({ value, label }) => (
  <div className="flex items-center gap-1">
    <code className="h-8 min-w-0 flex-1 truncate rounded-[8px] border border-zinc-800 bg-base-app px-2.5 font-mono text-[12px] leading-8 text-zinc-300">{value}</code>
    <Button type="button" size="icon-sm" variant="ghost" title={label} aria-label={label} onClick={() => void navigator.clipboard.writeText(value)}>
      <Copy size={13} />
    </Button>
  </div>
);

/** A one-line field in the app's own typeface; FlowInput is the monospace one, for paths, URLs and keys. */
export const inputClass =
  'h-8 w-full rounded-[8px] border border-zinc-800 bg-base-app px-2.5 text-[13px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-zinc-600';

export const textareaClass =
  'w-full rounded-[8px] border border-zinc-800 bg-base-app px-2.5 py-2 text-[12px] leading-relaxed text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-zinc-600';
