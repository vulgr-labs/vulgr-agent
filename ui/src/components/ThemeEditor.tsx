import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Segmented } from './FlowParts.js';
import { OptionSelect } from './OptionSelect.js';
import { ThemeMiniature } from './ThemeMiniature.js';
import { useTheme } from '../theme.js';
import { ANSI_COLOR_KEYS, THEMES, contrast, getThemeDef, toUserThemeFile, type AnsiKey, type Syntax, type ThemeDef, type ThemeId } from '../themes.js';

/*
 * Makes or edits a theme. Every change redraws the whole app in the draft, so
 * the app itself is the preview; leaving without saving puts the chosen theme back.
 * Saving writes ~/.vulgr/themes/<name>.json.
 */

const HEX = /^#[0-9a-f]{6}$/i;

/** A swatch that opens the system color picker, with the hex next to it for typing. */
const ColorField: React.FC<{ label: string; value: string; onChange: (v: string) => void; compact?: boolean }> = ({ label, value, onChange, compact }) => {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (v: string) => {
    const s = v.trim().startsWith('#') ? v.trim() : `#${v.trim()}`;
    if (HEX.test(s)) onChange(s.toLowerCase());
    else setText(value);
  };
  const swatch = (
    <label
      className="relative size-7 flex-shrink-0 rounded-md border border-zinc-700 cursor-pointer overflow-hidden"
      style={{ background: value }}
      title={`${label} · ${value}`}
    >
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="absolute inset-0 opacity-0 cursor-pointer"
      />
    </label>
  );
  if (compact) return swatch;
  return (
    <div className="flex items-center gap-3 h-10">
      {swatch}
      <span className="flex-1 min-w-0 truncate text-[12.5px] text-zinc-300">{label}</span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        spellCheck={false}
        aria-label={`${label} hex`}
        className="w-[84px] h-7 px-2 rounded-md border border-zinc-800 bg-base-app font-mono text-[11.5px] text-zinc-200 outline-none focus:border-zinc-600"
      />
    </div>
  );
};

const Section: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => (
  <section className="mt-8">
    <h4 className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">{title}</h4>
    {hint && <p className="mt-1 text-[12px] text-zinc-600">{hint}</p>}
    <div className="mt-2 border-t border-zinc-900 pt-2">{children}</div>
  </section>
);

export const ThemeEditor: React.FC<{
  /** The theme to start from: a user theme to edit, or a copy of any theme for a new one. */
  initial: ThemeDef;
  isNew: boolean;
  isTr: boolean;
  onDone: (saved?: { id: ThemeId }) => void;
}> = ({ initial, isNew, isTr, onDone }) => {
  const { setPreview, refreshUserThemes, setPreference, preference } = useTheme();
  const [draft, setDraft] = useState<ThemeDef>(initial);
  const [saving, setSaving] = useState(false);
  const api = (window as any).warpApi;

  // The app is drawn in the draft while the editor is open.
  useEffect(() => setPreview(draft), [draft, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  const set = (patch: Partial<ThemeDef>) => setDraft((d) => ({ ...d, ...patch }));
  const setSyntax = (k: keyof Syntax, v: string) => setDraft((d) => ({ ...d, syntax: { ...d.syntax, [k]: v } }));
  const setAnsi = (k: AnsiKey, v: string) => setDraft((d) => ({ ...d, terminal: { ...d.terminal, [k]: v } }));

  const ratio = useMemo(() => contrast(draft.bg, draft.fg), [draft.bg, draft.fg]);
  const name = draft.name.trim();

  const startFrom = (id: string) => {
    const base = getThemeDef(id as ThemeId);
    setDraft((d) => ({ ...d, kind: base.kind, bg: base.bg, fg: base.fg, syntax: { ...base.syntax }, terminal: { ...toUserThemeFile(base).terminal } }));
  };

  const save = async () => {
    if (!name || saving) return;
    setSaving(true);
    try {
      const saved = await api?.saveTheme?.(toUserThemeFile({ ...draft, name }, isNew ? '' : draft.id));
      if (!saved?.id) return void toast.error(isTr ? 'Tema kaydedilemedi' : "Couldn't save the theme");
      await refreshUserThemes();
      setPreference(saved.id);
      toast.success(isTr ? `${name} kaydedildi` : `${name} saved`);
      onDone({ id: saved.id });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(isTr ? `${initial.name} silinsin mi?` : `Delete ${initial.name}?`)) return;
    await api?.deleteTheme?.(initial.id);
    await refreshUserThemes();
    if (preference === initial.id) setPreference('vulgr-dark');
    onDone();
  };

  const exportTheme = async () => {
    const res = await api?.exportTheme?.(toUserThemeFile({ ...draft, name: name || draft.name }));
    if (res?.path) toast.success(isTr ? 'Tema dışa aktarıldı' : 'Theme exported');
  };

  const kindItems = [
    { value: 'dark', label: isTr ? 'Koyu' : 'Dark' },
    { value: 'light', label: isTr ? 'Açık' : 'Light' },
  ];
  const baseItems = [{ value: '', label: isTr ? 'Bir tema seç…' : 'Pick a theme…' }, ...THEMES.map((t) => ({ value: t.id, label: t.name }))];

  const syntaxLabels: Array<[keyof Syntax, string]> = [
    ['keyword', isTr ? 'Anahtar sözcük' : 'Keyword'],
    ['fn', isTr ? 'Fonksiyon' : 'Function'],
    ['type', isTr ? 'Tür' : 'Type'],
    ['string', isTr ? 'Metin' : 'String'],
    ['number', isTr ? 'Sayı' : 'Number'],
    ['comment', isTr ? 'Yorum' : 'Comment'],
    ['tag', isTr ? 'Etiket' : 'Tag'],
  ];
  const s = draft.syntax;

  return (
    <div>
      {/* Header: back, title, save */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onDone()}
          className="flex items-center gap-2 h-8 px-2 -ml-2 rounded-md text-[12.5px] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]"
        >
          <ArrowLeft size={14} />
          {isTr ? 'Temalar' : 'Themes'}
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onDone()}
            className="h-8 px-3 rounded-md border border-zinc-800 text-[12px] text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.04]"
          >
            {isTr ? 'Vazgeç' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!name || saving}
            className="btn-accent h-8 px-3 text-[12px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isTr ? 'Kaydet' : 'Save'}
          </button>
        </div>
      </div>

      <h3 className="mt-4 text-[15px] font-medium text-zinc-100">{isNew ? (isTr ? 'Yeni tema' : 'New theme') : isTr ? 'Temayı düzenle' : 'Edit theme'}</h3>
      <p className="mt-1 text-[12px] text-zinc-500">
        {isTr ? 'Değiştirdikçe uygulamanın tamamı bu temayla çizilir. Kaydetmeden çıkarsan eski temana döner.' : 'The whole app redraws as you change colors. Leave without saving to go back to your theme.'}
      </p>

      {/* Name, kind, starting point, with the miniature beside them */}
      <div className="mt-5 flex gap-5">
        <div className="flex-1 min-w-0 flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] text-zinc-500">{isTr ? 'Ad' : 'Name'}</span>
            <input
              autoFocus={isNew}
              value={draft.name}
              maxLength={40}
              onChange={(e) => set({ name: e.target.value })}
              placeholder={isTr ? 'Temanın adı' : 'Theme name'}
              className="h-8 px-2.5 rounded-md border border-zinc-800 bg-base-app text-[13px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
            />
          </label>
          <div className="flex items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-zinc-500">{isTr ? 'Tür' : 'Kind'}</span>
              <Segmented value={draft.kind} items={kindItems} onChange={(v) => set({ kind: v === 'light' ? 'light' : 'dark' })} />
            </div>
            <div className="flex-1 min-w-0 flex flex-col gap-1.5">
              <span className="text-[11px] text-zinc-500">{isTr ? 'Renkleri şuradan al' : 'Copy colors from'}</span>
              <OptionSelect value="" items={baseItems} onValueChange={(id) => id && startFrom(id)} />
            </div>
          </div>
        </div>
        <div className="w-[220px] h-[120px] flex-shrink-0 overflow-hidden rounded-lg border border-zinc-800">
          <ThemeMiniature def={draft} />
        </div>
      </div>

      <Section title={isTr ? 'Arayüz' : 'Interface'} hint={isTr ? 'Diğer tüm tonlar bu ikisinden türetilir.' : 'Every other shade is derived from these two.'}>
        <ColorField label={isTr ? 'Zemin' : 'Background'} value={draft.bg} onChange={(v) => set({ bg: v })} />
        <ColorField label={isTr ? 'Yazı' : 'Text'} value={draft.fg} onChange={(v) => set({ fg: v })} />
        <p className={`mt-1 text-[11.5px] ${ratio < 4.5 ? 'text-amber-400/90' : 'text-zinc-500'}`}>
          {isTr ? 'Kontrast' : 'Contrast'} {ratio.toFixed(1)}:1
          {ratio < 4.5 && (isTr ? ' · yazılar zor okunabilir, en az 4.5:1 önerilir' : ' · text may be hard to read; 4.5:1 or more is recommended')}
        </p>
      </Section>

      <Section title={isTr ? 'Kod' : 'Code'}>
        <div className="flex gap-5">
          <div className="flex-1 min-w-0">
            {syntaxLabels.map(([k, label]) => (
              <ColorField key={k} label={label} value={s[k]} onChange={(v) => setSyntax(k, v)} />
            ))}
          </div>
          <pre
            className="w-[260px] flex-shrink-0 self-start mt-1 rounded-lg border border-zinc-800 p-3 font-mono text-[11.5px] leading-5 overflow-hidden"
            style={{ background: draft.bg, color: draft.fg }}
            aria-hidden="true"
          >
            <span style={{ color: s.comment, fontStyle: 'italic' }}>{'// greet someone'}</span>
            {'\n'}
            <span style={{ color: s.keyword }}>export function</span> <span style={{ color: s.fn }}>greet</span>(name: <span style={{ color: s.type }}>string</span>) {'{'}
            {'\n  '}
            <span style={{ color: s.keyword }}>const</span> n = <span style={{ color: s.number }}>3</span>;
            {'\n  '}
            <span style={{ color: s.keyword }}>return</span> <span style={{ color: s.string }}>{'`hi ${name}`'}</span>;
            {'\n}\n'}
            <span style={{ color: s.tag }}>{'<Button />'}</span>
          </pre>
        </div>
      </Section>

      <Section title={isTr ? 'Terminal' : 'Terminal'} hint={isTr ? 'Üst sıra normal, alt sıra parlak renkler.' : 'Top row normal, bottom row bright colors.'}>
        <div className="flex gap-5 items-start">
          <div className="grid grid-cols-8 gap-2 py-2">
            {ANSI_COLOR_KEYS.map((k) => (
              <ColorField key={k} label={k} value={(draft.terminal[k] as string) ?? '#000000'} onChange={(v) => setAnsi(k, v)} compact />
            ))}
          </div>
          <div
            className="flex-1 min-w-0 mt-2 rounded-lg border border-zinc-800 p-3 font-mono text-[11.5px] leading-5"
            style={{ background: draft.bg, color: draft.fg }}
            aria-hidden="true"
          >
            <span style={{ color: draft.terminal.green as string }}>➜</span> <span style={{ color: draft.terminal.cyan as string }}>vulgr</span>{' '}
            <span style={{ color: draft.terminal.blue as string }}>git:(</span>
            <span style={{ color: draft.terminal.red as string }}>main</span>
            <span style={{ color: draft.terminal.blue as string }}>)</span> <span style={{ color: draft.terminal.yellow as string }}>✗</span> npm test
            <br />
            <span style={{ color: draft.terminal.green as string }}>✓ 206 passed</span> <span style={{ color: draft.terminal.brightBlack as string }}>(4.2s)</span>
            <br />
            <span style={{ color: draft.terminal.magenta as string }}>warn</span> <span style={{ color: draft.terminal.brightBlack as string }}>1 deprecation</span>
          </div>
        </div>
      </Section>

      {!isNew && (
        <div className="mt-8 flex items-center gap-2 border-t border-zinc-900 pt-4">
          <button type="button" onClick={() => void exportTheme()} className="flex items-center gap-2 h-8 px-3 rounded-md text-[12px] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]">
            <Download size={13} />
            {isTr ? 'Dışa aktar' : 'Export'}
          </button>
          <button type="button" onClick={() => void remove()} className="flex items-center gap-2 h-8 px-3 rounded-md text-[12px] text-red-400/90 hover:text-red-300 hover:bg-red-500/10">
            <Trash2 size={13} />
            {isTr ? 'Sil' : 'Delete'}
          </button>
        </div>
      )}
    </div>
  );
};
