export function appendTail(previous: string, chunk: string, limit: number): string {
  const combined = previous + chunk;
  return combined.length > limit ? combined.slice(-Math.max(1, Math.floor(limit * 0.75))) : combined;
}

/** Discard an oversized protocol line while still reading the next event. */
export class StreamLines {
  private pending = '';
  private dropping = false;

  constructor(private readonly limit = 4 * 1024 * 1024) {}

  push(chunk: string, onLine: (line: string) => void): void {
    let start = 0;
    for (;;) {
      const newline = chunk.indexOf('\n', start);
      const part = chunk.slice(start, newline === -1 ? undefined : newline);
      if (!this.dropping) {
        if (this.pending.length + part.length > this.limit) {
          this.pending = '';
          this.dropping = true;
        } else {
          this.pending += part;
        }
      }
      if (newline === -1) return;
      if (!this.dropping) onLine(this.pending);
      this.pending = '';
      this.dropping = false;
      start = newline + 1;
    }
  }

  finish(): string {
    const line = this.pending;
    this.pending = '';
    this.dropping = false;
    return line;
  }
}
