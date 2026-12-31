import { useCallback, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type SetStateAction } from 'react';
import { File as FileIcon, Paperclip, X } from 'lucide-react';
import { CHAT_ATTACHMENT_BUDGET, CHAT_ATTACHMENT_LIMIT, CHAT_IMAGE_BUDGET, chatAttachmentName, chatImageUrl, type ChatAttachment, type ChatFile } from '../../../src/types/parallelSession.js';

export interface DraftAttachment { id: string; name: string; mediaType: string; data: string; previewUrl?: string }

export function toChatAttachments(draft: DraftAttachment[]): ChatAttachment[] {
  return draft.map(({ mediaType, data, name, previewUrl }) => previewUrl
    ? { mediaType, data } : { mediaType: 'application/octet-stream', data, name });
}

export function chatAttachmentPreviews(attachments: ChatAttachment[] = []) {
  const images: string[] = [];
  const files: ChatFile[] = [];
  for (const attachment of attachments) {
    if (attachment.name === undefined) images.push(chatImageUrl(attachment));
    else files.push(attachment);
  }
  return { images, files };
}

async function prepareImage(file: File): Promise<DraftAttachment> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Image too large');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare the image');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const previewUrl = canvas.toDataURL('image/jpeg', 0.77);
    const data = previewUrl.split(',')[1];
    if (!data || data.length > CHAT_IMAGE_BUDGET) throw new Error('Image too large');
    return { id: crypto.randomUUID(), name: chatAttachmentName(file.name), mediaType: 'image/jpeg', data, previewUrl };
  } finally { bitmap.close(); }
}

async function prepareAttachment(file: File): Promise<DraftAttachment> {
  if (/^image\/(?:png|jpeg|webp|gif|bmp|avif|x-icon)$/i.test(file.type)) {
    try { return await prepareImage(file); } catch { /* Keep unsupported encodings as files. */ }
  }
  if (Math.ceil(file.size / 3) * 4 > CHAT_ATTACHMENT_BUDGET) throw new Error('File too large');
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.readAsDataURL(file);
  });
  return { id: crypto.randomUUID(), name: chatAttachmentName(file.name), mediaType: 'application/octet-stream', data };
}

export function useChatAttachments(draft?: DraftAttachment[], onChange?: (images: DraftAttachment[]) => void) {
  const [attachments, updateAttachments] = useState<DraftAttachment[]>(() => draft ?? []);
  const [attachmentError, setAttachmentError] = useState(false);
  const [pending, setPending] = useState(0);
  const current = useRef(attachments);
  const notify = useRef(onChange);
  notify.current = onChange;
  const generation = useRef(0);
  useLayoutEffect(() => {
    if (draft && draft !== current.current) {
      generation.current++;
      current.current = draft;
      updateAttachments(draft);
    }
  }, [draft]);
  const setAttachments = useCallback((action: SetStateAction<DraftAttachment[]>) => {
    const next = typeof action === 'function' ? action(current.current) : action;
    if (!next.length && next !== current.current) {
      generation.current++;
      setAttachmentError(false);
    }
    current.current = next;
    updateAttachments(next);
    notify.current?.(next);
  }, []);
  const addFiles = useCallback((files: FileList | File[] | null) => {
    const all = Array.from(files ?? []);
    if (!all.length) return;
    const version = generation.current;
    setPending((count) => count + 1);
    void Promise.allSettled(all.slice(0, CHAT_ATTACHMENT_LIMIT).map(prepareAttachment)).then((results) => {
      if (version !== generation.current) return;
      const prepared = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      const previous = current.current;
      const next = [...previous];
      let budget = CHAT_ATTACHMENT_BUDGET - previous.reduce((sum, item) => sum + item.data.length, 0);
      let imageBudget = CHAT_IMAGE_BUDGET - previous.reduce((sum, item) => sum + (item.previewUrl ? item.data.length : 0), 0);
      for (const item of prepared) {
        if (next.length >= CHAT_ATTACHMENT_LIMIT) break;
        if (item.data.length > budget || (item.previewUrl && item.data.length > imageBudget)) continue;
        next.push(item);
        budget -= item.data.length;
        if (item.previewUrl) imageBudget -= item.data.length;
      }
      if (next.length > previous.length) setAttachments(next);
      setAttachmentError(next.length - previous.length !== all.length);
    }).finally(() => setPending((count) => count - 1));
  }, [setAttachments]);
  const onPaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData.items).filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile()).filter((file): file is File => !!file);
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    addFiles(files);
  };
  const onDragOver = (event: DragEvent) => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  };
  const onDrop = (event: DragEvent) => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    addFiles(event.dataTransfer.files);
  };
  return { attachments, setAttachments, addFiles, onPaste, onDragOver, onDrop, attachmentError, preparingAttachments: pending > 0 };
}

export function ChatFileBadges({ files }: { files?: Array<Pick<ChatFile, 'name'> & Partial<Pick<ChatFile, 'data'>>> }) {
  if (!files?.length) return null;
  const className = 'inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-fg/[0.07] px-2 py-1 text-xs';
  return <div className="my-2 flex flex-wrap gap-2">{files.map(({ name, data }, index) => {
    const label = <><FileIcon size={13} aria-hidden className="shrink-0" /><span className="truncate">{name}</span></>;
    return data !== undefined
      ? <a key={index} className={className + ' hover:bg-fg/15'} title={name} download={name} href={'data:application/octet-stream;base64,' + data}>{label}</a>
      : <span key={index} className={className} title={name}>{label}</span>;
  })}</div>;
}

export function ChatImageGrid({ images, alt }: { images?: ChatAttachment[] | string[]; alt: string }) {
  if (!images?.length) return null;
  const previews: string[] = [];
  const files: ChatFile[] = [];
  for (const image of images) {
    if (typeof image === 'string') previews.push(image);
    else if (image.name === undefined) previews.push(chatImageUrl(image));
    else files.push(image);
  }
  return <>
    {!!previews.length && <div className="my-2 flex flex-wrap gap-2">{previews.map((src, index) => (
      <img key={index} src={src} alt={alt} className="max-h-72 max-w-full rounded-lg border border-line object-contain" loading="lazy" />
    ))}</div>}
    <ChatFileBadges files={files} />
  </>;
}

export function DraftAttachments({ attachments, remove, isTr }: { attachments: DraftAttachment[]; remove: (id: string) => void; isTr: boolean }) {
  if (!attachments.length) return null;
  return <div className="flex flex-wrap gap-2 px-2 pb-2">{attachments.map((image) => (
    <div key={image.id} className="relative">
      {image.previewUrl
        ? <img src={image.previewUrl} alt={image.name} className="h-16 w-16 rounded-md border border-line object-cover" />
        : <span title={image.name} className="flex max-w-48 items-center gap-1 rounded-md border border-line px-2 py-1 pr-6 text-xs">
          <FileIcon size={13} aria-hidden className="shrink-0" /><span className="truncate">{image.name}</span>
        </span>}
      <button type="button" className="absolute right-0 top-0 rounded bg-black/75 p-0.5 text-white" onClick={() => remove(image.id)}
        aria-label={isTr ? 'Eki kaldır' : 'Remove attachment'}><X size={12} /></button>
    </div>
  ))}</div>;
}


export function ChatAttachmentStatus({ error, preparing, isTr }: { error?: boolean; preparing?: boolean; isTr: boolean }) {
  if (!error && !preparing) return null;
  return <p role="status" className={'px-2 pb-1 text-[11px] ' + (preparing ? 'text-zinc-400' : 'text-red-300')}>
    {preparing ? (isTr ? 'Ekler hazırlanıyor…' : 'Preparing attachments…')
      : isTr ? 'Bazı dosyalar eklenemedi. Mesaj başına en fazla 4 ek ve toplam 2 MB.'
        : 'Some files could not be attached. Up to 4 attachments and 2 MB total per message.'}
  </p>;
}

export function ChatAttachmentPicker({ addFiles, isTr, className, iconSize = 15 }: {
  addFiles: (files: FileList | null) => void; isTr: boolean; className?: string; iconSize?: number;
}) {
  const label = isTr ? 'Dosya ekle' : 'Attach files';
  return <label className={className} title={label}>
    <Paperclip size={iconSize} aria-hidden />
    <input className="sr-only" type="file" multiple aria-label={label}
      onChange={(event) => { addFiles(event.currentTarget.files); event.currentTarget.value = ''; }} />
  </label>;
}
