import { createContext, memo, useContext, useMemo, type ReactNode } from 'react';
import { FileCode, Terminal } from 'lucide-react';
import { toast } from 'sonner';
import {
  chatFilePath, chatReferenceAgent, splitChatReferences, type ChatReferenceKind,
} from '../../../src/types/chatReferences.js';
import type { ChatAttachment } from '../../../src/types/parallelSession.js';
import { Markdown } from '../zeron/Markdown.js';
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
    const style = 'inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-fg/[0.07] px-1.5 align-baseline font-mono text-xs';
    const body = <>
      {kind === 'file' ? <FileCode size={12} className="shrink-0" aria-hidden />
        : kind === 'command' ? <Terminal size={12} className="shrink-0" aria-hidden />
        : agent && <AgentLogo id={agent} name={agent} size={13} />}
      <span className="min-w-0 break-all">{content}</span>
    </>;
    if (!path || !scope) return <span className={style} title={value}>{body}</span>;
    return (
      <button type="button" title={value} aria-label={(scope.isTr ? 'Dosyayı aç' : 'Open file') + ' · ' + value}
        className={style + ' border-sky-400/25 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20 focus-visible:outline focus-visible:outline-sky-300'}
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
