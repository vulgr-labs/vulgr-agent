import { createContext, memo, useContext, useMemo, type ReactNode } from 'react';
import { FileCode, Terminal } from 'lucide-react';
import { toast } from 'sonner';
import {
  chatFilePath, chatReferenceAgent, splitChatReferences, type ChatReferenceKind,
} from '../../../src/types/chatReferences.js';
import type { ChatAttachment } from '../../../src/types/parallelSession.js';
import { INLINE_CODE, Markdown } from '../zeron/Markdown.js';
import { AgentLogo } from './AgentLogo.js';
import { ChatFileBadges, ChatImageGrid } from './ChatImages.js';
import { ChatLinks } from './ChatLinks.js';

type OpenFile = (reference: string) => Promise<unknown>;
const ChatFileContext = createContext<{ open: OpenFile; isTr: boolean } | null>(null);

export function ChatFileScope({ cwd, subchatId, openFile, isTr = false, children }: {
  cwd?: string; subchatId?: string; openFile?: OpenFile; isTr?: boolean; children: ReactNode;
}) {
  const scope = useMemo(() => {
    const open = openFile ?? (window.warpApi?.openChatFile && cwd
      ? (reference: string) => window.warpApi.openChatFile(cwd, reference, subchatId) : undefined);
    return open ? { open, isTr } : null;
  }, [cwd, subchatId, openFile, isTr]);
  return <ChatFileContext.Provider value={scope}>{children}</ChatFileContext.Provider>;
}

export const ChatText = memo(function ChatText({ text, markdown = false }: { text: string; markdown?: boolean }) {
  const scope = useContext(ChatFileContext);
  if (!text) return null;
  const renderReference = (kind: ChatReferenceKind, value: string, content: ReactNode) => {
    const agent = kind === 'agent' ? chatReferenceAgent(value) : undefined;
    const path = kind === 'file' ? chatFilePath(value.replace(/^@/, '')) : null;
    // Inline rather than a flex box, so it sits on the line like a word and long paths can wrap.
    const icon = 'inline-block shrink-0 align-[-0.12em] mr-[0.3em]';
    const body = <>
      {kind === 'file' ? <FileCode size="0.95em" className={`${icon} text-zinc-500`} aria-hidden />
        : kind === 'command' ? <Terminal size="0.95em" className={`${icon} text-zinc-500`} aria-hidden />
        : agent && <span className={icon}><AgentLogo id={agent} name={agent} size={13} /></span>}
      {content}
    </>;
    if (!path || !scope) return <span className={INLINE_CODE} title={value}>{body}</span>;
    return (
      <button type="button" title={value} aria-label={(scope.isTr ? 'Dosyayı aç' : 'Open file') + ' · ' + value}
        className={INLINE_CODE + ' inline text-left cursor-pointer transition-colors hover:bg-fg/[0.13] hover:text-zinc-50 focus-visible:outline focus-visible:outline-fg/40'}
        onClick={() => void scope.open(path).catch((error: unknown) =>
          toast.error(String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method '[^']+': Error: /, '')))}>
        {body}
      </button>
    );
  };
  if (markdown) return <Markdown renderReference={renderReference}>{text}</Markdown>;
  return <>{splitChatReferences(text).map(({ text: value, kind, label }, index) => kind
    ? <span key={index}>{renderReference(kind, value, label ?? value)}</span> : <ChatLinks key={index} text={value} />)}</>;
});

function ChatContentView({ text, markdown, images, files, isTr = false, className }: {
  text: string; markdown?: boolean; images?: ChatAttachment[] | string[]; files?: Array<{ name: string; data?: string }>; isTr?: boolean; className?: string;
}) {
  return <>
    {text && <div className={className ?? (markdown ? 'break-words' : 'whitespace-pre-wrap break-words')}>
      <ChatText text={text} markdown={markdown} />
    </div>}
    <ChatFileBadges files={files} />
    <ChatImageGrid images={images} alt={isTr ? 'Sohbet görseli' : 'Chat image'} />
  </>;
}

/** Parsing markdown is the costly part of a message; the same text renders once. */
export const ChatContent = memo(ChatContentView);
