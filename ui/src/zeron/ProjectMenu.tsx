import React, { useEffect, useState } from 'react';
import { Folder, ChevronDown, Check, FolderOpen, Lock } from 'lucide-react';

interface ProjectMenuProps {
  repo: string;
  cwd: string;
  recentProjects: string[];
  onOpenFolder: () => void;
  onSelectProject: (path: string) => void;
  /** In the row under the chat box: plain text that opens upward. */
  inComposer?: boolean;
  lockedLabel?: string;
}

function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}

export const ProjectMenu: React.FC<ProjectMenuProps> = ({
  repo,
  cwd,
  recentProjects,
  onOpenFolder,
  onSelectProject,
  inComposer = false,
  lockedLabel,
}) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (lockedLabel) setOpen(false);
  }, [lockedLabel]);

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        disabled={!!lockedLabel}
        onClick={() => setOpen((v) => !v)}
        className={`flex max-w-full items-center gap-1.5 disabled:cursor-default transition-colors ${
          inComposer ? 'text-[13px] text-[var(--chat-ink)] enabled:hover:opacity-80' : 'text-[12px] text-zinc-400 enabled:hover:text-zinc-200'}`}
        title={lockedLabel || cwd}
      >
        {!inComposer && <Folder size={13} className="text-zinc-500" />}
        <span className="truncate">{repo}</span>
        {lockedLabel ? <Lock size={11} className="text-zinc-500" aria-label={lockedLabel} /> : <ChevronDown size={12} className="text-zinc-600" />}
      </button>

      {open && !lockedLabel && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className={`absolute z-50 w-72 rounded-xl border border-fg/10 bg-base-elevated shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] p-1.5 ${
              inComposer ? 'left-0 bottom-full mb-2' : 'right-0 top-full mt-2'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onOpenFolder();
                setOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[12.5px] text-zinc-200 hover:bg-fg/[0.06] transition-colors"
            >
              <FolderOpen size={14} className="text-zinc-400" />
              Open folder…
            </button>

            {recentProjects.length > 0 && (
              <>
                <div className="h-px bg-fg/[0.06] my-1.5" />
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                  Recent
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {recentProjects.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        onSelectProject(p);
                        setOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-left hover:bg-fg/[0.06] transition-colors group"
                    >
                      <span className="min-w-0">
                        <span className="block text-[12.5px] text-zinc-200 truncate">
                          {baseName(p)}
                        </span>
                        <span className="block text-[10px] text-zinc-600 truncate">{p}</span>
                      </span>
                      {p === cwd && <Check size={13} className="text-emerald-400 flex-shrink-0" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
