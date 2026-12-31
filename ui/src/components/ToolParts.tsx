import React from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import { DialogClose, DialogDescription, DialogTitle } from '@/components/ui/dialog.js';
import { cn } from 'cn';

/*
 * What the windows under "More" (worktrees, repository, packages) are made of, so they read as one:
 * titles 15px, text 13px, side notes 12px, all in the interface font. Only code is monospaced.
 */

/** The size and frame of a window; its header brings the close button. */
export const TOOL_WINDOW = 'flex h-[min(44rem,84vh)] w-[calc(100%-2rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0 text-[13px] sm:max-w-4xl';

/** The scrolling part under the header and the tabs. */
export const TOOL_BODY = 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-4';

export const ToolHeader: React.FC<{
  icon: React.ReactNode;
  title: string;
  /** One quiet line under the title; cut at the end when long. */
  detail?: string;
  closeLabel: string;
  children?: React.ReactNode;
}> = ({ icon, title, detail, closeLabel, children }) => (
  <div className="flex flex-shrink-0 items-center gap-3 py-3 pl-4 pr-3">
    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[9px] bg-fg/[0.07] text-zinc-200 [&>svg]:h-4 [&>svg]:w-4" aria-hidden>{icon}</span>
    <div className="min-w-0 flex-1">
      <DialogTitle className="truncate text-[15px] leading-5">{title}</DialogTitle>
      {detail && <DialogDescription className="truncate text-[12px] leading-4 text-zinc-500" title={detail}>{detail}</DialogDescription>}
    </div>
    {children}
    <DialogClose render={<Button variant="ghost" size="icon-sm" title={closeLabel} aria-label={closeLabel} />}>
      <X size={15} />
    </DialogClose>
  </div>
);

export interface ToolTab<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  count?: number;
  title?: string;
}

/** Which part is shown, as a row of buttons; `small` for a filter inside a part. */
export function ToolTabs<T extends string>({ value, tabs, onChange, label, small }: {
  value: T | null;
  tabs: ToolTab<T>[];
  onChange: (id: T) => void;
  label: string;
  small?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={value === tab.id}
          title={tab.title}
          onClick={() => onChange(tab.id)}
          className={`flex max-w-[240px] items-center rounded-[8px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 [&>svg]:h-[15px] [&>svg]:w-[15px] [&>svg]:flex-shrink-0 ${
            small ? 'h-[26px] gap-1.5 px-2 text-[12px]' : 'h-[32px] gap-2 px-2.5 text-[13px]'
          } ${value === tab.id ? 'bg-fg/[0.09] text-zinc-50' : 'text-zinc-400 hover:bg-fg/[0.05] hover:text-zinc-200'}`}
        >
          {tab.icon}
          <span className="truncate">{tab.label}</span>
          {tab.count !== undefined && <span className="text-[12px] tabular-nums text-zinc-500">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** The row under the header: tabs on the left, a search field or a choice on the right. */
export const ToolBar: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex min-h-[41px] flex-shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-fg/[0.08] px-4 pb-2">{children}</div>
);

export const ToolButton: React.FC<React.ComponentProps<typeof Button>> = ({ className, variant = 'outline', ...props }) => (
  <Button type="button" variant={variant} className={cn('h-[30px] gap-1.5 rounded-[8px] px-2.5 text-[13px] font-medium [&_svg]:size-[14px]', className as string)} {...props} />
);

/** A small icon at the end of a row. */
export const ToolIconButton: React.FC<React.ComponentProps<typeof Button> & { label: string }> = ({ label, ...props }) => (
  <Button type="button" variant="ghost" size="icon-sm" title={label} aria-label={label} {...props} />
);

export const ToolList: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ul className="divide-y divide-fg/[0.07] overflow-hidden rounded-[10px] border border-fg/[0.08]">{children}</ul>
);

/** A row of a list: what it is, a side note under it, and its buttons on the right. */
export const ToolRow: React.FC<{ title: React.ReactNode; note?: React.ReactNode; hover?: string; children?: React.ReactNode }> = ({ title, note, hover, children }) => (
  <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
    <div className="min-w-40 flex-1" title={hover}>
      <div className="break-words text-zinc-100">{title}</div>
      {note && <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-zinc-500">{note}</div>}
    </div>
    {children && <div className="flex flex-shrink-0 items-center gap-1">{children}</div>}
  </div>
);

/** Nothing to list yet: what that means and, where there is one, the next step. */
export const ToolEmpty: React.FC<{ icon?: React.ReactNode; title: string; hint?: string; children?: React.ReactNode }> = ({ icon, title, hint, children }) => (
  <div className="mx-auto flex max-w-sm flex-col items-center px-4 py-14 text-center" role="status">
    {icon && <span className="mb-3 text-zinc-500 [&>svg]:h-5 [&>svg]:w-5" aria-hidden>{icon}</span>}
    <p className="text-zinc-200">{title}</p>
    {hint && <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">{hint}</p>}
    {children && <div className="mt-4">{children}</div>}
  </div>
);

export const ToolError: React.FC<{ children: React.ReactNode; action?: React.ReactNode }> = ({ children, action }) => (
  <div role="alert" className="flex items-center gap-2.5 rounded-[10px] bg-red-500/[0.09] px-3 py-2.5 text-zinc-200">
    <AlertCircle size={15} className="flex-shrink-0 text-red-400" aria-hidden />
    <span className="min-w-0 flex-1 break-words">{children}</span>
    {action}
  </div>
);

export const toolField = 'h-[32px] w-full rounded-[8px] border border-fg/[0.1] bg-fg/[0.03] px-2.5 text-[13px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-fg/[0.25]';
