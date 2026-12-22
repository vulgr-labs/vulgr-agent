import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { acceptCompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentWithTab } from '@codemirror/commands';
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { tags } from '@lezer/highlight';

/*
 * A CodeMirror editor that holds one editor state per file, so switching files
 * keeps each file's edits, selection and undo history.
 */

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword, tags.modifier], color: 'var(--syn-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--syn-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--syn-number)' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--syn-type)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--syn-fn)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [tags.tagName, tags.heading], color: 'var(--syn-tag)' },
  { tag: [tags.attributeName, tags.propertyName], color: 'var(--color-zinc-300)' },
  { tag: tags.heading, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.link, textDecoration: 'underline' },
  { tag: tags.invalid, color: 'var(--color-red-400)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '12px', backgroundColor: 'transparent', color: 'var(--color-zinc-300)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '20px' },
  '.cm-content': { padding: '8px 0', caretColor: 'var(--color-zinc-100)' },
  '.cm-line': { padding: '0 24px 0 16px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-zinc-100)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'rgb(120 140 255 / 0.22)',
  },
  '.cm-activeLine': { backgroundColor: 'rgb(255 255 255 / 0.025)' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--color-zinc-600)',
    borderRight: '1px solid var(--line)',
  },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '48px', padding: '0 12px 0 8px' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--color-zinc-300)' },
  '.cm-foldGutter .cm-gutterElement': { width: '16px', color: 'var(--color-zinc-600)' },
  '.cm-foldPlaceholder': { backgroundColor: 'transparent', border: '1px solid var(--line)', color: 'var(--color-zinc-500)', padding: '0 4px' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'rgb(255 255 255 / 0.08)', outline: 'none' },
  '.cm-selectionMatch': { backgroundColor: 'rgb(255 255 255 / 0.06)' },
  '.cm-searchMatch': { backgroundColor: 'rgb(250 204 21 / 0.18)', outline: '1px solid rgb(250 204 21 / 0.3)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgb(250 204 21 / 0.35)' },
  '.cm-panels': { backgroundColor: 'var(--color-base-app, transparent)', color: 'var(--color-zinc-300)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
  '.cm-panel.cm-search': { padding: '8px 12px', fontFamily: 'inherit', fontSize: '12px' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': { fontSize: '12px', borderRadius: '6px' },
  '.cm-textfield': { backgroundColor: 'transparent', border: '1px solid var(--color-zinc-800)', color: 'var(--color-zinc-200)', padding: '2px 8px' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'transparent', border: '1px solid var(--color-zinc-800)', color: 'var(--color-zinc-300)', padding: '2px 8px' },
  '.cm-tooltip': {
    backgroundColor: 'var(--base-elevated)',
    border: '1px solid rgb(255 255 255 / 0.1)',
    borderRadius: '8px',
    boxShadow: '0 18px 40px -12px rgb(0 0 0 / 0.8)',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)', fontSize: '12px', maxHeight: '240px', minWidth: '220px', padding: '4px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    display: 'flex',
    alignItems: 'center',
    height: '24px',
    padding: '0 8px 0 4px',
    borderRadius: '4px',
    color: 'var(--color-zinc-400)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'rgb(255 255 255 / 0.08)', color: 'var(--color-zinc-100)' },
  '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--color-zinc-100)', fontWeight: '600' },
  '.cm-completionDetail': { marginLeft: 'auto', paddingLeft: '16px', fontStyle: 'normal', color: 'var(--color-zinc-600)' },
  '.cm-completionIcon': { width: '16px', padding: '0', marginRight: '6px', opacity: '0.5', fontSize: '11px', textAlign: 'center' },
  '.cm-completionIcon-function, .cm-completionIcon-method': { color: 'var(--syn-fn)' },
  '.cm-completionIcon-keyword': { color: 'var(--syn-keyword)' },
  '.cm-completionIcon-class, .cm-completionIcon-type, .cm-completionIcon-interface': { color: 'var(--syn-type)' },
  '.cm-tooltip.cm-completionInfo': { padding: '8px 12px', maxWidth: '360px', fontSize: '12px', color: 'var(--color-zinc-400)' },
});

/** Words of three or more characters, per text, so a long file is scanned once per change. */
const wordCache = new Map<string, string[]>();
const wordsOf = (text: string): string[] => {
  const hit = wordCache.get(text);
  if (hit) return hit;
  const set = new Set<string>();
  for (const m of text.matchAll(/[A-Za-z_$][\w$]{2,}/g)) {
    set.add(m[0]);
    if (set.size > 4000) break;
  }
  const words = [...set];
  if (wordCache.size > 32) wordCache.clear();
  wordCache.set(text, words);
  return words;
};

/**
 * Words from this file and the other open ones, for any language. Untyped and
 * unboosted, so a name the language already offers (with its icon) isn't listed twice.
 */
const wordSource =
  (others: () => string[]) =>
  (ctx: CompletionContext): CompletionResult | null => {
    const word = ctx.matchBefore(/[A-Za-z_$][\w$]*/);
    if (!word || (word.to - word.from < 2 && !ctx.explicit)) return null;
    // The word under the cursor (with whatever follows it) is in the document too; leave it out.
    const line = ctx.state.doc.lineAt(ctx.pos);
    const rest = /^[\w$]*/.exec(line.text.slice(ctx.pos - line.from))?.[0] ?? '';
    const typed = ctx.state.sliceDoc(word.from, word.to);
    const doc = ctx.state.doc.toString();
    const seen = new Set<string>([typed, typed + rest]);
    const options: Completion[] = [];
    for (const text of [doc, ...others()]) {
      for (const w of wordsOf(text)) {
        if (seen.has(w)) continue;
        seen.add(w);
        options.push({ label: w });
      }
    }
    return { from: word.from, options, validFor: /^[\w$]*$/ };
  };

/** Joins a folder and a relative path inside the project; null when it climbs out. */
const joinInside = (dir: string, rel: string): string | null => {
  const parts = dir ? dir.split('/') : [];
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
};

export interface DirEntry {
  name: string;
  isDirectory: boolean;
}

/**
 * Relative paths in imports, requires and CSS urls, listed from the project:
 * `from './comp|'` offers what's in ./ next to the file.
 */
const pathSource =
  (fileKey: () => string, listDir: (dir: string) => Promise<DirEntry[]>) =>
  async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const m = /(?:\bfrom\s+|\bimport\s*\(?\s*|\brequire\s*\(\s*|@import\s+|\burl\(\s*|\bsrc=|\bhref=)(['"])(\.{1,2}\/[^'"]*)$/.exec(before);
    if (!m) return null;
    const typed = m[2];
    const slash = typed.lastIndexOf('/');
    const fileDir = fileKey().includes('/') ? fileKey().slice(0, fileKey().lastIndexOf('/')) : '';
    const dir = joinInside(fileDir, typed.slice(0, slash));
    if (dir == null) return null;
    const entries = await listDir(dir);
    return {
      from: ctx.pos - (typed.length - slash - 1),
      options: entries.map((e) =>
        e.isDirectory
          ? {
              label: `${e.name}/`,
              type: 'namespace',
              // Inserting a folder lists its contents right away.
              apply: (view: EditorView, _c: Completion, from: number, to: number) => {
                view.dispatch({ changes: { from, to, insert: `${e.name}/` }, selection: { anchor: from + e.name.length + 1 } });
                startCompletion(view);
              },
            }
          : { label: e.name, type: 'text' }
      ),
      validFor: /^[^/'"]*$/,
    };
  };

export interface CodeEditorHandle {
  /** Replaces a file's text and history, e.g. after reloading it from disk. */
  reset: (fileKey: string, text: string) => void;
  /** Drops a file's state, so it's rebuilt from its text next time. */
  forget: (fileKey: string) => void;
  focus: () => void;
}

interface CodeEditorProps {
  fileKey: string;
  /** The file's text, used the first time it's shown. */
  initialText: string;
  filename: string;
  wrap: boolean;
  onChange: (fileKey: string, text: string) => void;
  onSave: () => void;
  onCursor?: (line: number, col: number) => void;
  /** The text of the other open files, for word completion. */
  otherTexts?: () => string[];
  /** Lists a project folder, for completing relative paths. */
  listDir?: (dir: string) => Promise<DirEntry[]>;
}

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(
  ({ fileKey, initialText, filename, wrap, onChange, onSave, onCursor, otherTexts, listDir }, ref) => {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const states = useRef(new Map<string, EditorState>());
    const current = useRef(fileKey);
    const wrapSlot = useRef(new Compartment());
    const langSlot = useRef(new Compartment());
    const sources = useRef([
      { autocomplete: wordSource(() => cb.current.otherTexts?.() ?? []) },
      { autocomplete: pathSource(() => current.current, (dir) => cb.current.listDir?.(dir) ?? Promise.resolve([])) },
    ]);
    // Latest callbacks, read from inside CodeMirror's listeners.
    const cb = useRef({ onChange, onSave, onCursor, wrap, otherTexts, listDir });
    cb.current = { onChange, onSave, onCursor, wrap, otherTexts, listDir };

    const make = (key: string, text: string): EditorState =>
      EditorState.create({
        doc: text,
        extensions: [
          basicSetup,
          keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (cb.current.onSave(), true) }]),
          // Tab takes the highlighted completion; otherwise it indents.
          Prec.high(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
          keymap.of([indentWithTab]),
          // The same source objects every time: completion drops results from a source it doesn't recognize.
          EditorState.languageData.of(() => sources.current),
          theme,
          syntaxHighlighting(highlight),
          wrapSlot.current.of(cb.current.wrap ? EditorView.lineWrapping : []),
          langSlot.current.of([]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) cb.current.onChange(key, u.state.doc.toString());
            if (u.docChanged || u.selectionSet) {
              const head = u.state.selection.main.head;
              const line = u.state.doc.lineAt(head);
              cb.current.onCursor?.(line.number, head - line.from + 1);
            }
          }),
        ] as Extension[],
      });

    const loadLanguage = (name: string) => {
      const desc = LanguageDescription.matchFilename(languages, name);
      if (!desc) return;
      const target = current.current;
      desc
        .load()
        .then((support) => {
          if (view.current && current.current === target) view.current.dispatch({ effects: langSlot.current.reconfigure(support) });
        })
        .catch(() => {});
    };

    const show = (key: string, text: string) => {
      const v = view.current;
      if (!v) return;
      const state = states.current.get(key) ?? make(key, text);
      current.current = key;
      v.setState(state);
      v.dispatch({ effects: wrapSlot.current.reconfigure(cb.current.wrap ? EditorView.lineWrapping : []) });
      loadLanguage(filename);
      const head = state.selection.main.head;
      const line = state.doc.lineAt(head);
      cb.current.onCursor?.(line.number, head - line.from + 1);
    };

    useEffect(() => {
      if (!host.current) return;
      view.current = new EditorView({ parent: host.current, state: make(fileKey, initialText) });
      loadLanguage(filename);
      return () => {
        view.current?.destroy();
        view.current = null;
      };
      // Mounted once; file switches go through show().
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const v = view.current;
      if (!v || current.current === fileKey) return;
      states.current.set(current.current, v.state);
      show(fileKey, initialText);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fileKey]);

    useEffect(() => {
      view.current?.dispatch({ effects: wrapSlot.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
    }, [wrap]);

    useImperativeHandle(ref, () => ({
      reset: (key, text) => {
        states.current.delete(key);
        if (key === current.current) show(key, text);
      },
      forget: (key) => {
        states.current.delete(key);
      },
      focus: () => view.current?.focus(),
    }));

    return <div ref={host} className="h-full min-h-0 select-text" />;
  }
);
CodeEditor.displayName = 'CodeEditor';
