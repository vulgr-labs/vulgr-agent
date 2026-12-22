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

/**
 * Renders assistant markdown the way zeron does: real headings, bold, lists,
 * inline-code pills, fenced code blocks, links and tables — all themed to the
 * app's dark surface.
 */
export const Markdown: React.FC<MarkdownProps> = ({ children, renderReference }) => {
  return (
    <div className="md-body text-[13.5px] leading-relaxed text-zinc-200">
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
            <h1 className="text-[17px] font-semibold text-zinc-100 mt-3 mb-1.5 first:mt-0">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-[15px] font-semibold text-zinc-100 mt-3 mb-1.5 first:mt-0">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-[13.5px] font-semibold text-zinc-100 mt-2.5 mb-1 first:mt-0">{children}</h3>
          ),
          p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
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
            <ul className="list-disc pl-5 my-1.5 space-y-1 marker:text-zinc-600">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 my-1.5 space-y-1 marker:text-zinc-500 marker:font-medium">{children}</ol>
          ),
          li: ({ children }) => <li className="pl-1">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-fg/15 pl-3 my-2 text-zinc-400">{children}</blockquote>
          ),
          hr: () => <hr className="my-3 border-fg/10" />,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-lg border border-fg/10">
              <table className="w-full text-[12px] border-collapse">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="px-2.5 py-1.5 text-left font-semibold text-zinc-300 bg-fg/[0.04] border-b border-fg/10">{children}</th>
          ),
          td: ({ children }) => (
            <td className="px-2.5 py-1.5 text-zinc-300 border-b border-fg/[0.06]">{children}</td>
          ),
          pre: ({ children }) => (
            <pre className="my-2 rounded-lg bg-black/50 border border-fg/10 p-3 overflow-x-auto text-[12px] leading-5 font-mono text-zinc-200">
              {children}
            </pre>
          ),
          code: ({ className, children, node }) => {
            if (renderReference && node?.children.length === 1 && node.children[0].type === 'element' &&
              node.children[0].properties.dataChatReference) return <>{children}</>;
            const text = String(children ?? '');
            const isBlock = /language-/.test(className || '') || text.includes('\n');
            if (isBlock) {
              return <code className="font-mono text-[12px] text-zinc-200">{children}</code>;
            }
            return (
              <code className="font-mono text-[12px] rounded px-1 py-0.5 bg-rose-400/[0.12] text-rose-300">
                {children}
              </code>
            );
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
};
