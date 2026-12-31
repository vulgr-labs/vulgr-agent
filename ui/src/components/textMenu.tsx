import { ClipboardPaste, Code2, Copy, ExternalLink, Link2, Scissors, TextSelect } from 'lucide-react';
import { toast } from 'sonner';
import type { FloatingMenuItem } from './FloatingMenu.js';

type Field = HTMLTextAreaElement | HTMLInputElement;

export const MAC = /Mac/i.test(navigator.platform);
export const shortcut = (key: string) => (MAC ? `⌘${key}` : `Ctrl+${key}`);

export function copyText(text: string, isTr: boolean) {
  void navigator.clipboard.writeText(text).then(() => toast.success(isTr ? 'Kopyalandı' : 'Copied', { duration: 1200 }));
}

/** Pastes as the keyboard would: the field's own paste handling (pictures, files) comes first, and undo keeps working. */
export async function pasteInto(field: Field) {
  const data = new DataTransfer();
  const found = await navigator.clipboard.read().catch(() => []);
  for (const item of found) {
    for (const type of item.types) {
      if (type.startsWith('image/')) data.items.add(new File([await item.getType(type)], `image.${type.slice(6)}`, { type }));
    }
  }
  const text = await navigator.clipboard.readText().catch(() => '');
  if (text) data.setData('text/plain', text);
  field.focus();
  const goesOn = field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  if (goesOn && text) document.execCommand('insertText', false, text);
}

/** What a right click offers for the text under it: a text field, selected text, a link, a block of code. */
export function textMenu(target: Element, isTr: boolean): FloatingMenuItem[][] {
  const field = target.closest<Field>('textarea, input:not([type]), input[type="text"], input[type="search"]');
  if (field) {
    const chosen = field.selectionStart !== field.selectionEnd;
    return [
      [
        { icon: <Scissors size={14} />, label: isTr ? 'Kes' : 'Cut', keys: shortcut('X'), disabled: !chosen || field.readOnly, run: () => { field.focus(); document.execCommand('cut'); } },
        { icon: <Copy size={14} />, label: isTr ? 'Kopyala' : 'Copy', keys: shortcut('C'), disabled: !chosen, run: () => { field.focus(); document.execCommand('copy'); } },
        { icon: <ClipboardPaste size={14} />, label: isTr ? 'Yapıştır' : 'Paste', keys: shortcut('V'), disabled: field.readOnly || field.disabled, run: () => void pasteInto(field) },
      ],
      [{ icon: <TextSelect size={14} />, label: isTr ? 'Tümünü seç' : 'Select all', keys: shortcut('A'), disabled: !field.value, run: () => { field.focus(); field.select(); } }],
    ];
  }
  const selection = window.getSelection();
  const text = selection && !selection.isCollapsed && selection.containsNode(target, true) ? selection.toString() : '';
  const link = target.closest<HTMLAnchorElement>('a[href]');
  const code = target.closest('pre');
  return [
    link ? [
      { icon: <ExternalLink size={14} />, label: isTr ? 'Bağlantıyı aç' : 'Open link', hint: link.href, run: () => link.click() },
      { icon: <Link2 size={14} />, label: isTr ? 'Bağlantıyı kopyala' : 'Copy link', run: () => copyText(link.href, isTr) },
    ] : [],
    [
      ...(text.trim() ? [{ icon: <Copy size={14} />, label: isTr ? 'Seçileni kopyala' : 'Copy selection', keys: shortcut('C'), run: () => copyText(text, isTr) }] : []),
      ...(code ? [{ icon: <Code2 size={14} />, label: isTr ? 'Kodu kopyala' : 'Copy code', run: () => copyText((code.textContent ?? '').replace(/\n$/, ''), isTr) }] : []),
    ],
  ];
}
