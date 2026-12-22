import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';

export function ChatLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href || !/^(?:https?:\/\/|mailto:)/i.test(href)) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href}
      className="inline-flex max-w-full items-baseline gap-1 rounded-md border border-fg/15 bg-fg/[0.06] px-1.5 py-0.5 align-baseline text-sky-300 underline underline-offset-2 hover:bg-fg/[0.12] focus-visible:outline focus-visible:outline-sky-300">
      <span className="min-w-0 break-all">{children}</span><ExternalLink size={10} className="shrink-0 self-center" aria-hidden="true" />
    </a>
  );
}

export function ChatLinks({ text }: { text?: string }) {
  if (!text) return null;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  // Match common Markdown links as well as bare URLs in plain-text bubbles.
  const pattern = /\[([^\]\n]+)\]\((https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+)\)|\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
  for (const match of text.matchAll(pattern)) {
    let url = (match[2] ?? match[0]);
    if (!match[2]) {
      url = url.replace(/[.,!?;:}]+$/, '');
      while (url.endsWith(']') && (url.match(/\]/g)?.length ?? 0) > (url.match(/\[/g)?.length ?? 0)) url = url.slice(0, -1);
      while (url.endsWith(')') && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) url = url.slice(0, -1);
    }
    if (url.length <= (url.toLowerCase().startsWith('www.') ? 4 : url.toLowerCase().startsWith('https://') ? 8 : 7)) continue;
    const index = match.index!;
    nodes.push(text.slice(cursor, index));
    nodes.push(<ChatLink key={index} href={/^www\./i.test(url) ? `https://${url}` : url}>{match[1] ?? url}</ChatLink>);
    cursor = index + (match[2] ? match[0].length : url.length);
  }
  return <>{nodes}{text.slice(cursor)}</>;
}
