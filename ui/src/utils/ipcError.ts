/** An error from the main process without Electron's "Error invoking remote method" in front. */
export const ipcErrorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '');
