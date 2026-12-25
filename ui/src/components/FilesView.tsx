import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  ChevronsDownUp,
  Eye,
  File,
  FileCode2,
  FileImage,
  FileJson,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  RotateCcw,
  Search,
  WrapText,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Spinner } from '@/components/ui/spinner.js';
import { CodeEditor, type CodeEditorHandle } from './CodeEditor.js';
import { parseGitDiff, type DiffFile } from './DiffViewer.js';
import { Markdown } from '../zeron/Markdown.js';
import { useI18n } from '../i18n/index.js';

/*
 * The project's files on the left, open files as tabs on the right. Like the
 * review, it covers the area under a column's header, and its list looks the
 * same: names 13px, side notes 12px, only the code itself monospaced. Edits are
 * kept per file until saved.
 */

interface Entry {
  name: string;
  path: string;
  isDirectory: boolean;
}

interface Buffer {
  /** Text on disk when last read or saved. */
  saved: string;
  text: string;
  mtime?: number;
}

type Load = { kind: 'loading' } | { kind: 'error'; reason: string } | { kind: 'ready' };

interface FilesViewProps {
  cwd?: string;
  /** A project-relative file to open first. */
  initialPath?: string | null;
  onClose: () => void;
  /** After a save, so git state can refresh. */
  onSaved?: () => void;
}

const STATUS: Record<DiffFile['status'], { tone: string; tr: string; en: string }> = {
  M: { tone: 'text-amber-400/80 light:text-amber-700', tr: 'Değişti', en: 'Modified' },
  A: { tone: 'text-emerald-400/80 light:text-emerald-700', tr: 'Eklendi', en: 'Added' },
  D: { tone: 'text-red-400/80 light:text-red-600', tr: 'Silindi', en: 'Deleted' },
  R: { tone: 'text-sky-400/80 light:text-sky-700', tr: 'Yeniden adlandırıldı', en: 'Renamed' },
};

const splitPath = (p: string) => {
  const i = p.lastIndexOf('/');
  return i < 0 ? { dir: '', name: p } : { dir: p.slice(0, i), name: p.slice(i + 1) };
};

const ancestors = (p: string) => {
  const parts = p.split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
};

const isMarkdown = (p: string) => /\.(md|mdx|markdown)$/i.test(p);

/** One muted glyph per kind of file; the name carries the rest. */
const FileGlyph: React.FC<{ name: string; className?: string }> = ({ name, className = '' }) => {
  const cls = `flex-shrink-0 text-zinc-500 ${className}`;
  if (/\.(json|jsonc|lock)$/i.test(name)) return <FileJson size={14} className={cls} />;
  if (/\.(md|mdx|markdown|txt|rst)$/i.test(name)) return <FileText size={14} className={cls} />;
  if (/\.(png|jpe?g|gif|svg|webp|ico|icns)$/i.test(name)) return <FileImage size={14} className={cls} />;
  if (/\.(tsx?|jsx?|mjs|cjs|css|scss|html?|vue|svelte|py|rs|go|rb|java|kt|swift|c|h|cpp|cs|php|sh|zsh|ya?ml|toml|sql)$/i.test(name))
    return <FileCode2 size={14} className={cls} />;
  return <File size={14} className={cls} />;
};

const iconBtn =
  'w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.06] transition-colors disabled:opacity-30 disabled:hover:bg-transparent';

export const FilesView: React.FC<FilesViewProps> = ({ cwd, initialPath, onClose, onSaved }) => {
  const { lang } = useI18n();
  const isTr = lang === 'tr';
  const api = window.warpApi;
  const mod = /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+';

  const [children, setChildren] = useState<Record<string, Entry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['']));
  const [tabs, setTabs] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [buffers, setBuffers] = useState<Record<string, Buffer>>({});
  const [loads, setLoads] = useState<Record<string, Load>>({});
  const [conflict, setConflict] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [preview, setPreview] = useState(false);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [filter, setFilter] = useState('');
  const [found, setFound] = useState<string[]>([]);
  const [creating, setCreating] = useState<string | null>(null);
  const [git, setGit] = useState<Record<string, DiffFile['status']>>({});
  const editor = useRef<CodeEditorHandle>(null);
  const search = useRef<HTMLInputElement>(null);
  const tabStrip = useRef<HTMLDivElement>(null);
  const buffersRef = useRef(buffers);
  // The shared session's revision each file was read at; unset outside a session.
  const revisions = useRef<Record<string, number | undefined>>({});
  buffersRef.current = buffers;

  const projectName = (cwd ?? '').split(/[\\/]/).filter(Boolean).pop() ?? (isTr ? 'Proje' : 'Project');
  const isDirty = (p: string) => !!buffers[p] && buffers[p].text !== buffers[p].saved;
  const dirtyCount = tabs.filter(isDirty).length;
  const buffer = selected ? buffers[selected] : undefined;
  const load: Load | undefined = selected ? loads[selected] : undefined;
  const langName = useMemo(() => (selected ? LanguageDescription.matchFilename(languages, splitPath(selected).name)?.name : undefined), [selected]);
  const showPreview = preview && !!selected && isMarkdown(selected);

  // The editor stays on the last loaded file while the next one loads, so it
  // never unmounts and every file keeps its undo history.
  const shownRef = useRef<string | null>(null);
  if (selected && buffer) shownRef.current = selected;
  const shown = shownRef.current && buffers[shownRef.current] ? shownRef.current : null;

  // Folders with a changed file somewhere below get a dot.
  const changedDirs = useMemo(() => {
    const set = new Set<string>();
    Object.keys(git).forEach((p) => ancestors(p).forEach((d) => set.add(d)));
    return set;
  }, [git]);

  const listDir = useCallback(
    async (dir: string) => {
      const res = await api?.listEditorDir?.(cwd, dir);
      if (res?.entries) setChildren((prev) => ({ ...prev, [dir]: res.entries }));
    },
    [api, cwd]
  );

  const refreshGit = useCallback(async () => {
    try {
      const res = await api?.getGitDiff?.(cwd);
      const map: Record<string, DiffFile['status']> = {};
      for (const f of parseGitDiff(res?.diff || '')) map[f.filename] = f.status ?? 'M';
      setGit(map);
    } catch {}
  }, [api, cwd]);

  useEffect(() => {
    void listDir('');
    void refreshGit();
  }, [listDir, refreshGit]);

  // Reads a file unless it has unsaved edits; a clean buffer picks up changes made on disk.
  const open = useCallback(
    async (path: string) => {
      setTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
      setSelected(path);
      const existing = buffersRef.current[path];
      if (existing && existing.text !== existing.saved) return;
      if (!existing) setLoads((prev) => ({ ...prev, [path]: { kind: 'loading' } }));
      const res = await api?.readEditorFile?.(cwd, path);
      if (res?.content == null) {
        setLoads((prev) => ({ ...prev, [path]: { kind: 'error', reason: res?.error ?? 'unknown' } }));
        return;
      }
      revisions.current[path] = res.sessionRevision;
      if (!existing || existing.saved !== res.content) {
        setBuffers((prev) => ({ ...prev, [path]: { saved: res.content!, text: res.content!, mtime: res.mtime } }));
        if (existing) editor.current?.reset(path, res.content);
      } else {
        setBuffers((prev) => ({ ...prev, [path]: { ...existing, mtime: res.mtime } }));
      }
      setLoads((prev) => ({ ...prev, [path]: { kind: 'ready' } }));
    },
    [api, cwd]
  );

  // Open the requested file and unfold the folders above it.
  useEffect(() => {
    if (!initialPath) return;
    const dirs = ancestors(initialPath);
    setExpanded((prev) => new Set([...prev, ...dirs]));
    dirs.forEach((d) => void listDir(d));
    void open(initialPath);
  }, [initialPath, listDir, open]);

  useEffect(() => {
    const q = filter.trim();
    if (!q) return setFound([]);
    const id = setTimeout(() => {
      api?.findEditorFiles?.(cwd, q).then((r: { paths: string[] }) => setFound(r?.paths ?? []));
    }, 120);
    return () => clearTimeout(id);
  }, [filter, api, cwd]);

  // Keep the active tab in view.
  useEffect(() => {
    tabStrip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);

  const toggleDir = (dir: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else {
        next.add(dir);
        if (!children[dir]) void listDir(dir);
      }
      return next;
    });
  };

  const closeTab = (path: string) => {
    if (isDirty(path) && !window.confirm(isTr ? `${splitPath(path).name} kaydedilmedi. Değişiklikler atılsın mı?` : `${splitPath(path).name} isn't saved. Discard the changes?`)) return;
    const i = tabs.indexOf(path);
    const rest = tabs.filter((t) => t !== path);
    setTabs(rest);
    setBuffers(({ [path]: _, ...keep }) => keep);
    setLoads(({ [path]: _, ...keep }) => keep);
    editor.current?.forget(path);
    if (conflict === path) setConflict(null);
    if (selected === path) setSelected(rest[Math.min(i, rest.length - 1)] ?? null);
  };

  const save = async (force = false) => {
    if (!selected || !buffer || saving) return;
    if (buffer.text === buffer.saved && !force) return;
    const path = selected;
    const text = buffer.text;
    setSaving(true);
    try {
      const expectedRevision = revisions.current[path];
      const res = await api?.writeEditorFile?.({ cwd, path, content: text, expectedMtime: buffer.mtime, force, expectedRevision });
      if (res?.error === 'conflict') return setConflict(path);
      // Our own save moved the session on by one, so our other files are still current.
      if (expectedRevision != null && res?.sessionRevision === expectedRevision + 1) {
        for (const p of Object.keys(revisions.current)) if (revisions.current[p] === expectedRevision) revisions.current[p] = res.sessionRevision;
      }
      revisions.current[path] = res?.sessionRevision;
      if (res?.error || res?.mtime == null) return void toast.error(isTr ? `Kaydedilemedi: ${res?.error ?? ''}` : `Couldn't save: ${res?.error ?? ''}`);
      setBuffers((prev) => ({ ...prev, [path]: { saved: text, text: prev[path]?.text ?? text, mtime: res.mtime } }));
      setConflict(null);
      void refreshGit();
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const reloadFromDisk = async () => {
    if (!selected) return;
    const path = selected;
    const res = await api?.readEditorFile?.(cwd, path);
    if (res?.content == null) return;
    revisions.current[path] = res.sessionRevision;
    setBuffers((prev) => ({ ...prev, [path]: { saved: res.content!, text: res.content!, mtime: res.mtime } }));
    editor.current?.reset(path, res.content);
    setConflict(null);
  };

  const createFile = async (raw: string) => {
    const path = raw.trim().replace(/^\/+/, '');
    setCreating(null);
    if (!path || path.endsWith('/')) return;
    const res = await api?.writeEditorFile?.({ cwd, path, content: '' });
    if (res?.error) return void toast.error(isTr ? `Oluşturulamadı: ${res.error}` : `Couldn't create: ${res.error}`);
    revisions.current[path] = res.sessionRevision;
    const dirs = ancestors(path);
    setExpanded((prev) => new Set([...prev, ...dirs]));
    await Promise.all(['', ...dirs].map(listDir));
    setBuffers((prev) => ({ ...prev, [path]: { saved: '', text: '', mtime: res.mtime } }));
    setLoads((prev) => ({ ...prev, [path]: { kind: 'ready' } }));
    editor.current?.forget(path);
    setTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setSelected(path);
    void refreshGit();
    onSaved?.();
    requestAnimationFrame(() => editor.current?.focus());
  };

  const close = () => {
    if (dirtyCount && !window.confirm(isTr ? `${dirtyCount} dosyada kaydedilmemiş değişiklik var. Yine de kapatılsın mı?` : `${dirtyCount} file(s) have unsaved changes. Close anyway?`)) return;
    onClose();
  };

  // ⌘P finds a file (⌘W stays the window's); ⌘S saves and Esc closes when the editor
  // doesn't have focus (it handles those itself).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const cmd = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (cmd && key === 'p') {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
        return;
      }
      if (el?.closest('.cm-editor')) return;
      if (cmd && key === 's') {
        e.preventDefault();
        void save();
        return;
      }
      if (e.key !== 'Escape' || cmd || e.altKey) return;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
        if (filter) setFilter('');
        else if (creating != null) setCreating(null);
        else el.blur();
        return;
      }
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onEditorChange = useCallback((path: string, text: string) => {
    setBuffers((prev) => (prev[path] ? { ...prev, [path]: { ...prev[path], text } } : prev));
  }, []);
  const onCursor = useCallback((line: number, col: number) => setCursor({ line, col }), []);
  const otherTexts = useCallback(
    () => Object.entries(buffersRef.current).filter(([p]) => p !== shownRef.current).map(([, b]) => b.text),
    []
  );
  const listDirForCompletion = useCallback(
    async (dir: string) => ((await api?.listEditorDir?.(cwd, dir))?.entries ?? []) as Entry[],
    [api, cwd]
  );

  /** A tree row; one hairline per level above it, so nesting reads at a glance. */
  const row = (
    key: string,
    depth: number,
    content: React.ReactNode,
    props: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }
  ) => {
    const { active, ...rest } = props;
    return (
      <div key={key} className="relative">
        {Array.from({ length: depth }, (_, i) => (
          <span key={i} className="absolute top-0 bottom-0 w-px bg-line" style={{ left: 14 + i * 12 }} aria-hidden="true" />
        ))}
        <button
          type="button"
          {...rest}
          style={{ paddingLeft: 8 + depth * 12 }}
          className={`relative w-full h-7 flex items-center gap-1.5 pr-1.5 rounded-[8px] text-left text-[13px] transition-colors ${
            active ? 'bg-fg/[0.09] text-zinc-50' : 'text-zinc-300 hover:bg-fg/[0.04] hover:text-zinc-200'
          }`}
        >
          {content}
        </button>
      </div>
    );
  };

  const fileRow = (path: string, depth: number, label: React.ReactNode) => {
    const st = git[path];
    return row(
      path,
      depth,
      <>
        {!filter.trim() && <span className="w-[13px] flex-shrink-0" />}
        <FileGlyph name={splitPath(path).name} />
        <span className="truncate flex-1">{label}</span>
        {isDirty(path) ? (
          <span className="size-1.5 flex-shrink-0 rounded-full bg-zinc-300" title={isTr ? 'Kaydedilmedi' : 'Unsaved'} />
        ) : (
          st && (
            <span className={`flex-shrink-0 text-[12px] ${STATUS[st].tone}`} title={isTr ? STATUS[st].tr : STATUS[st].en}>
              {st}
            </span>
          )
        )}
      </>,
      { active: path === selected, onClick: () => void open(path), title: path, role: 'treeitem', 'aria-selected': path === selected }
    );
  };

  const tree = (dir: string, depth: number): React.ReactNode[] =>
    (children[dir] ?? []).flatMap((e) => {
      if (!e.isDirectory) return [fileRow(e.path, depth, e.name)];
      const isOpen = expanded.has(e.path);
      return [
        row(
          e.path,
          depth,
          <>
            <ChevronRight size={13} className={`flex-shrink-0 text-zinc-500 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
            {isOpen ? <FolderOpen size={14} className="flex-shrink-0 text-zinc-500" /> : <Folder size={14} className="flex-shrink-0 text-zinc-500" />}
            <span className="truncate flex-1">{e.name}</span>
            {!isOpen && changedDirs.has(e.path) && <span className="size-1 flex-shrink-0 rounded-full bg-amber-400/60" aria-hidden="true" />}
          </>,
          { onClick: () => toggleDir(e.path), title: e.path, 'aria-expanded': isOpen, role: 'treeitem' }
        ),
        ...(isOpen ? tree(e.path, depth + 1) : []),
      ];
    });

  const errorText = (() => {
    if (load?.kind !== 'error') return '';
    if (load.reason === 'binary') return isTr ? 'Bu bir ikili dosya, metin olarak açılamıyor.' : 'This is a binary file and can’t be opened as text.';
    if (load.reason === 'too-large') return isTr ? 'Dosya düzenlemek için çok büyük (2 MB üstü).' : 'The file is too large to edit (over 2 MB).';
    return isTr ? `Dosya açılamadı: ${load.reason}` : `Couldn’t open the file: ${load.reason}`;
  })();

  const crumbs = selected ? selected.split('/') : [];
  const kbd = (k: string, label: string) => (
    <span className="flex items-center gap-1.5">
      <kbd className="font-sans text-zinc-400">{k}</kbd>
      {label}
    </span>
  );

  return (
    // z-30: above the terminal's command dock (z-20), which comes later in the DOM.
    <div className="absolute inset-0 z-30 flex bg-base-app animate-in fade-in duration-150">
      {/* ── Files ── */}
      <aside className="@container w-[clamp(180px,42%,264px)] flex-shrink-0 flex flex-col border-r border-line">
        <div className="h-10 flex-shrink-0 flex items-center justify-between gap-2 pl-3.5 pr-1.5">
          <span className="min-w-0 flex items-baseline gap-2 text-[13px]">
            <span className="text-zinc-200">{isTr ? 'Dosyalar' : 'Files'}</span>
            <span className="truncate text-[12px] text-zinc-500" title={cwd}>
              {projectName}
            </span>
          </span>
          <span className="flex items-center flex-shrink-0">
            <button type="button" onClick={() => setCreating('')} className={iconBtn} title={isTr ? 'Yeni dosya' : 'New file'} aria-label={isTr ? 'Yeni dosya' : 'New file'}>
              <FilePlus size={15} />
            </button>
            <button
              type="button"
              onClick={() => setExpanded(new Set(['']))}
              className={iconBtn}
              title={isTr ? 'Tüm klasörleri kapat' : 'Collapse all folders'}
              aria-label={isTr ? 'Tüm klasörleri kapat' : 'Collapse all folders'}
            >
              <ChevronsDownUp size={15} />
            </button>
          </span>
        </div>
        <label className="mx-2 h-8 flex-shrink-0 flex items-center gap-2 px-1.5 rounded-lg cursor-text hover:bg-fg/[0.05] focus-within:bg-fg/[0.05] transition-colors">
          <Search size={14} className="text-zinc-500 flex-shrink-0" />
          <input
            ref={search}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && found[0]) {
                void open(found[0]);
                setFilter('');
              }
            }}
            placeholder={isTr ? 'Dosya ara…' : 'Find a file…'}
            aria-label={isTr ? 'Dosya ara' : 'Find a file'}
            className="flex-1 min-w-0 bg-transparent text-[13px] text-zinc-200 placeholder:text-zinc-500 outline-none"
          />
          {!filter && <kbd className="font-sans text-[12px] text-zinc-500">{mod}P</kbd>}
        </label>
        <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2" role="tree" aria-label={isTr ? 'Proje dosyaları' : 'Project files'}>
          {creating != null && (
            <form
              className="h-7 mb-1 flex items-center gap-1.5 px-2 rounded-[8px] border border-fg/[0.12] bg-fg/[0.03]"
              onSubmit={(e) => {
                e.preventDefault();
                void createFile(creating);
              }}
            >
              <FilePlus size={14} className="flex-shrink-0 text-zinc-500" />
              <input
                autoFocus
                value={creating}
                onChange={(e) => setCreating(e.target.value)}
                onBlur={() => !creating.trim() && setCreating(null)}
                placeholder={isTr ? 'klasor/dosya.ts' : 'folder/file.ts'}
                aria-label={isTr ? 'Yeni dosyanın yolu' : 'New file path'}
                className="flex-1 min-w-0 bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
              />
            </form>
          )}
          {filter.trim()
            ? found.map((p) => {
                const { dir, name } = splitPath(p);
                return fileRow(
                  p,
                  0,
                  <>
                    <span className="text-zinc-200">{name}</span>
                    {dir && <span className="ml-1.5 text-[12px] text-zinc-500">{dir}</span>}
                  </>
                );
              })
            : tree('', 0)}
          {filter.trim() && !found.length && <p className="px-1.5 py-4 text-[13px] text-zinc-500">{isTr ? 'Eşleşen dosya yok' : 'No matching files'}</p>}
        </div>
        <div className="h-8 flex-shrink-0 flex items-center gap-4 overflow-hidden whitespace-nowrap px-3.5 border-t border-line text-[12px] text-zinc-500">
          {kbd(`${mod}S`, isTr ? 'kaydet' : 'save')}
          <span className="hidden @min-[210px]:inline">{kbd(`${mod}F`, isTr ? 'dosyada bul' : 'find in file')}</span>
        </div>
      </aside>

      {/* ── Editor ── */}
      <section className="@container flex-1 min-w-0 flex flex-col">
        {/* Tabs */}
        <div className="h-10 flex-shrink-0 flex items-stretch border-b border-line">
          <div ref={tabStrip} className="flex-1 min-w-0 flex items-stretch overflow-x-auto [scrollbar-width:none]" role="tablist">
            {tabs.map((p) => {
              const active = p === selected;
              const dirty = isDirty(p);
              return (
                <div
                  key={p}
                  role="tab"
                  aria-selected={active}
                  title={p}
                  onClick={() => void open(p)}
                  onAuxClick={(e) => e.button === 1 && closeTab(p)}
                  className={`group relative flex-shrink-0 max-w-[200px] flex items-center gap-2 pl-3 pr-1.5 border-r border-line cursor-default text-[13px] transition-colors ${
                    active ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-200 hover:bg-fg/[0.03]'
                  }`}
                >
                  {/* The active tab opens into the editor: its share of the row's rule is covered */}
                  {active && <span className="absolute inset-x-0 -bottom-px h-px bg-base-app" aria-hidden="true" />}
                  {active && <span className="absolute inset-x-0 top-0 h-px bg-zinc-400" aria-hidden="true" />}
                  <FileGlyph name={splitPath(p).name} className={active ? 'text-zinc-400' : ''} />
                  <span className="truncate">{splitPath(p).name}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(p);
                    }}
                    className="relative size-5 flex-shrink-0 flex items-center justify-center rounded text-zinc-500 hover:text-zinc-100 hover:bg-fg/[0.08]"
                    title={isTr ? 'Kapat' : 'Close'}
                    aria-label={isTr ? `${splitPath(p).name} sekmesini kapat` : `Close ${splitPath(p).name}`}
                  >
                    {dirty && <span className="absolute size-1.5 rounded-full bg-zinc-300 group-hover:opacity-0" aria-hidden="true" />}
                    <X size={12} className={dirty ? 'opacity-0 group-hover:opacity-100' : active ? '' : 'opacity-0 group-hover:opacity-100'} />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="flex items-center flex-shrink-0 px-3 border-l border-line">
            <button type="button" onClick={close} className={iconBtn} title={isTr ? 'Kapat (Esc)' : 'Close (Esc)'} aria-label={isTr ? 'Dosyaları kapat' : 'Close files'}>
              <X size={15} />
            </button>
          </div>
        </div>

        {selected ? (
          <>
            {/* Path and file actions, level with the search row */}
            <div className="h-10 flex-shrink-0 flex items-center justify-between gap-3 px-3 border-b border-line">
              <nav className="min-w-0 flex items-center gap-1 text-[13px] overflow-hidden" title={selected} aria-label={isTr ? 'Dosya yolu' : 'File path'}>
                {crumbs.map((c, i) => {
                  const last = i === crumbs.length - 1;
                  return (
                    <React.Fragment key={i}>
                      {i > 0 && <ChevronRight size={12} className="hidden flex-shrink-0 text-zinc-600 @xs:block" />}
                      {/* A narrow pane has room for the name only */}
                      <span className={last ? 'truncate text-zinc-100' : 'hidden min-w-0 truncate text-zinc-500 @xs:inline'}>{c}</span>
                    </React.Fragment>
                  );
                })}
              </nav>
              <div className="flex items-center gap-1 flex-shrink-0">
                {isMarkdown(selected) && (
                  <button
                    type="button"
                    onClick={() => setPreview((v) => !v)}
                    aria-pressed={preview}
                    className={`${iconBtn} ${preview ? 'text-zinc-100 bg-fg/[0.08]' : ''}`}
                    title={isTr ? 'Önizleme' : 'Preview'}
                    aria-label={isTr ? 'Önizleme' : 'Preview'}
                  >
                    <Eye size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setWrap((v) => !v)}
                  aria-pressed={wrap}
                  className={`${iconBtn} ${wrap ? 'text-zinc-100 bg-fg/[0.08]' : ''}`}
                  title={isTr ? 'Satırları kaydır' : 'Wrap lines'}
                  aria-label={isTr ? 'Satırları kaydır' : 'Wrap lines'}
                >
                  <WrapText size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => void reloadFromDisk()}
                  disabled={!isDirty(selected)}
                  className={iconBtn}
                  title={isTr ? 'Değişiklikleri at' : 'Discard changes'}
                  aria-label={isTr ? 'Değişiklikleri at' : 'Discard changes'}
                >
                  <RotateCcw size={15} />
                </button>
                <div className="w-px h-4 bg-line mx-2" />
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={!isDirty(selected) || saving}
                  title={`${mod}S`}
                  className="h-7 flex items-center gap-1.5 px-2.5 rounded-[8px] border border-fg/[0.12] text-[13px] text-zinc-200 hover:text-zinc-100 hover:bg-fg/[0.05] transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  {saving && <Spinner />}
                  {isTr ? 'Kaydet' : 'Save'}
                </button>
              </div>
            </div>

            {conflict === selected && (
              <div className="h-10 flex-shrink-0 flex items-center justify-between gap-3 px-3 border-b border-line bg-amber-500/[0.06] text-[13px]">
                <span className="text-amber-200/90 light:text-amber-800 truncate">
                  {isTr ? 'Dosya sen açtıktan sonra diskte değişti (bir ajan düzenlemiş olabilir).' : 'The file changed on disk since you opened it (an agent may have edited it).'}
                </span>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button type="button" onClick={() => void reloadFromDisk()} className="h-7 px-2.5 rounded-md text-zinc-300 hover:text-zinc-100 hover:bg-fg/[0.06]">
                    {isTr ? 'Diskteki hali yükle' : 'Load disk version'}
                  </button>
                  <button type="button" onClick={() => void save(true)} className="h-7 px-2.5 rounded-md text-amber-200 light:text-amber-800 hover:bg-amber-500/10">
                    {isTr ? 'Benimkini kaydet' : 'Keep mine'}
                  </button>
                </div>
              </div>
            )}

            <div className="relative flex-1 min-h-0">
              {shown && (
                <div className={`absolute inset-0 ${load?.kind === 'ready' && shown === selected && !showPreview ? '' : 'invisible'}`}>
                  <CodeEditor
                    ref={editor}
                    fileKey={shown}
                    initialText={buffers[shown].text}
                    filename={splitPath(shown).name}
                    wrap={wrap}
                    onChange={onEditorChange}
                    onSave={() => void save()}
                    onCursor={onCursor}
                    otherTexts={otherTexts}
                    listDir={listDirForCompletion}
                  />
                </div>
              )}
              {showPreview && buffer && (
                <div className="absolute inset-0 overflow-y-auto select-text">
                  <div className="max-w-[760px] mx-auto px-8 py-8">
                    <Markdown>{buffer.text}</Markdown>
                  </div>
                </div>
              )}
              {load?.kind === 'loading' && (
                <div className="absolute inset-0 flex items-center justify-center text-zinc-500">
                  <Spinner />
                </div>
              )}
              {load?.kind === 'error' && (
                <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-[13px] text-zinc-500">{errorText}</div>
              )}
            </div>

            {/* Status, level with the files footer; the window's corner button stands over its end */}
            <div className="h-8 flex-shrink-0 flex items-center justify-between gap-3 pl-3 pr-12 whitespace-nowrap border-t border-line text-[12px] text-zinc-500 tabular-nums">
              <span className="flex items-center gap-3 min-w-0">
                {git[selected] && <span className={STATUS[git[selected]].tone}>{isTr ? STATUS[git[selected]].tr : STATUS[git[selected]].en}</span>}
                {isDirty(selected) && <span className="text-zinc-400">{isTr ? 'Kaydedilmedi' : 'Unsaved'}</span>}
              </span>
              {load?.kind === 'ready' && (
                <span className="flex items-center gap-4 flex-shrink-0">
                  <span>{isTr ? `Sa ${cursor.line}, Sü ${cursor.col}` : `Ln ${cursor.line}, Col ${cursor.col}`}</span>
                  {buffer && <span className="hidden @md:inline">{buffer.text.includes('\r\n') ? 'CRLF' : 'LF'}</span>}
                  <span className="hidden @md:inline">UTF-8</span>
                  <span className="hidden text-zinc-400 @xs:inline">{langName ?? (isTr ? 'Düz metin' : 'Plain text')}</span>
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 px-6">
            <p className="text-[13px] text-zinc-300">{isTr ? 'Soldan bir dosya aç' : 'Open a file from the left'}</p>
            <div className="grid grid-cols-[auto_auto] gap-x-6 gap-y-2 text-[13px] text-zinc-500">
              <kbd className="font-sans text-right text-zinc-400">{mod}P</kbd>
              <span>{isTr ? 'Dosya ara' : 'Find a file'}</span>
              <kbd className="font-sans text-right text-zinc-400">{mod}S</kbd>
              <span>{isTr ? 'Kaydet' : 'Save'}</span>
              <kbd className="font-sans text-right text-zinc-400">{mod}F</kbd>
              <span>{isTr ? 'Dosyada bul' : 'Find in file'}</span>
              <kbd className="font-sans text-right text-zinc-400">Esc</kbd>
              <span>{isTr ? 'Kapat' : 'Close'}</span>
            </div>
          </div>
        )}
        {!selected && <div className="h-8 flex-shrink-0 border-t border-line" />}
      </section>
    </div>
  );
};
