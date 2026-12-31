import React from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChatLink } from '../components/ChatLinks.js';
import { chatFilePath, chatReferenceKind, splitChatReferences, type ChatReferenceKind } from '../../../src/types/chatReferences.js';

interface MarkdownProps {
  children: string;
  renderReference?: (kind: ChatReferenceKind, value: string, children: React.ReactNode) => React.ReactNode;
}

interface MarkdownNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: MarkdownNode[];
}

function highlightChatReferences() {
  const mark = (kind: ChatReferenceKind, value: string): MarkdownNode => ({
    type: 'element', tagName: 'span', properties: { dataChatReference: kind, dataChatValue: value },
    children: [{ type: 'text', value }],
  });
  const visit = (node: MarkdownNode) => {
    if (!node.children || node.tagName === 'pre' || node.tagName === 'a') return;
    if (node.tagName === 'code') {
      const value = node.children.length === 1 ? node.children[0].value : undefined;
      const kind = value ? chatReferenceKind(value) : null;
      if (kind && value) node.children = [mark(kind, value)];
      return;
    }
    node.children = node.children.flatMap((child) => {
      if (child.type !== 'text' || !child.value) {
        visit(child);
        return [child];
      }
      return splitChatReferences(child.value).map(({ kind, text }) =>
        kind ? mark(kind, text) : { type: 'text', value: text });
    });
  };
  return visit;
}

function relativeMarkdownFile(href?: string): string | null {
  try { return href ? chatFilePath(decodeURIComponent(href)) : null; } catch { return null; }
}

/** Code inside a sentence: the text's own color on a faint tint, sized to sit level with the words around it. */
export const INLINE_CODE = 'font-code text-[0.88em] rounded-[5px] px-[0.35em] py-[0.12em] bg-fg/[0.07] text-zinc-100 box-decoration-clone break-words';

/** A paragraph that is only bold text ("**What changed:**") is a heading in all but name. */
const isBoldLine = (node?: { children: Array<{ type: string; tagName?: string }> }) =>
  node?.children.length === 1 && node.children[0].type === 'element' && node.children[0].tagName === 'strong';

/**
 * Renders assistant markdown as calm reading text: one size and one color for
 * the words, space instead of boxes to set parts apart, and code told apart by
 * its typeface rather than by color.
 */
export const Markdown: React.FC<MarkdownProps> = ({ children, renderReference }) => {
  return (
    <div className="md-body text-[14px] leading-[1.65] text-zinc-200">
      <ReactMarkdown
        urlTransform={(url) => renderReference && relativeMarkdownFile(url) ? url : defaultUrlTransform(url)}
        remarkPlugins={[remarkGfm]}
        rehypePlugins={renderReference ? [highlightChatReferences] : undefined}
        components={{
          img: ({ src, alt }) => typeof src === 'string' && /^https:\/\//i.test(src) ? (
            <img src={src} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" className="my-2 max-h-96 max-w-full rounded-lg border border-line object-contain" />
          ) : typeof src === 'string' && renderReference && relativeMarkdownFile(src)
            ? renderReference('file', src, alt || src) : null,
          h1: ({ children }) => (
            <h1 className="text-[19px] leading-snug font-semibold tracking-[-0.015em] text-zinc-50 mt-7 mb-2.5 first:mt-0">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-[16.5px] leading-snug font-semibold tracking-[-0.01em] text-zinc-50 mt-6 mb-2 first:mt-0">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-[14.5px] leading-snug font-semibold text-zinc-50 mt-5 mb-1.5 first:mt-0">{children}</h3>
          ),
          p: ({ children, node }) => (
            <p className={isBoldLine(node) ? 'mt-5 mb-1.5 first:mt-0 last:mb-0' : 'my-3 first:mt-0 last:mb-0'}>{children}</p>
          ),
          strong: ({ children }) => <strong className="font-semibold text-zinc-50">{children}</strong>,
          em: ({ children }) => <em className="italic text-zinc-200">{children}</em>,
          a: ({ children, href }) => {
            const file = renderReference && relativeMarkdownFile(href);
            return file && renderReference ? renderReference('file', file, children) : <ChatLink href={href}>{children}</ChatLink>;
          },
          span: ({ node, children, ...props }) => {
            const kind = node?.properties?.dataChatReference;
            const value = node?.properties?.dataChatValue;
            return renderReference && (kind === 'file' || kind === 'agent' || kind === 'command') && typeof value === 'string'
              ? renderReference(kind, value, children) : <span {...props}>{children}</span>;
          },
          ul: ({ children }) => (
            <ul className="list-disc pl-[1.35em] my-3 first:mt-0 last:mb-0 space-y-1.5 marker:text-zinc-600 [&_ul]:my-1.5 [&_ol]:my-1.5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-[1.6em] my-3 first:mt-0 last:mb-0 space-y-1.5 marker:text-zinc-500 marker:tabular-nums [&_ul]:my-1.5 [&_ol]:my-1.5">{children}</ol>
          ),
          li: ({ children }) => <li className="pl-[0.25em] [&>p]:my-1.5">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-fg/15 pl-4 my-3.5 text-zinc-400">{children}</blockquote>
          ),
          hr: () => <hr className="my-6 border-fg/[0.08]" />,
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto">
              <table className="w-full text-[13.5px] leading-[1.5] border-collapse tabular-nums [&_tbody_tr:last-child_td]:border-b-0">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="py-2 pr-6 last:pr-0 text-left align-bottom text-[12.5px] font-medium text-zinc-500 border-b border-fg/[0.14]">{children}</th>
          ),
          td: ({ children }) => (
            <td className="py-2.5 pr-6 last:pr-0 align-top text-zinc-300 first:text-zinc-100 border-b border-fg/[0.07]">{children}</td>
          ),
          pre: ({ children }) => (
            <pre className="my-3.5 rounded-xl bg-fg/[0.045] px-4 py-3 overflow-x-auto font-code text-[12.5px] leading-[1.6] text-zinc-200">
              {children}
            </pre>
          ),
          code: ({ className, children, node }) => {
            if (renderReference && node?.children.length === 1 && node.children[0].type === 'element' &&
              node.children[0].properties.dataChatReference) return <>{children}</>;
            const text = String(children ?? '');
            const isBlock = /language-/.test(className || '') || text.includes('\n');
            if (isBlock) {
              return <code>{children}</code>;
            }
            return <code className={INLINE_CODE}>{children}</code>;
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
};
