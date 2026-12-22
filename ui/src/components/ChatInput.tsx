import type { ComponentPropsWithRef } from 'react';

type ChatInputProps = ComponentPropsWithRef<'textarea'> & { onSend: () => void };

export function ChatInput({ onSend, onKeyDown, ...props }: ChatInputProps) {
  return <textarea {...props} onKeyDown={(event) => {
    if (event.nativeEvent.isComposing) return;
    onKeyDown?.(event);
    if (!event.defaultPrevented && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      onSend();
    }
  }} />;
}
