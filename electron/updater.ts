import { app, ipcMain, shell, type BrowserWindow } from 'electron';
import electronUpdater from 'electron-updater';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseHighlights } from '../src/engine/releaseNotes.js';

const { autoUpdater } = electronUpdater;

const OWNER = 'vulgr-labs';
const REPO = 'vulgr-release';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases`;
/** A long-running app looks for a new version this often, not only at start. */
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/**
 * Vulgr's own version. A packaged app knows it; started with `electron dist/...`
 * app.getVersion() is Electron's, so read package.json instead.
 */
function vulgrVersion(): string {
  if (app.isPackaged) return app.getVersion();
  try {
    const pkg = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json');
    return JSON.parse(readFileSync(pkg, 'utf-8')).version || app.getVersion();
  } catch {
    return app.getVersion();
  }
}

/** What the renderer is told about a new version. */
export type UpdateNotice =
  | { kind: 'available'; version: string; url: string }
  | { kind: 'downloaded'; version: string };

/** Where updating stands, for Settings > Updates. */
export interface UpdateStatus {
  state: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'downloaded' | 'error' | 'unsupported';
  currentVersion: string;
  version?: string;
  /** Download progress, 0-100. */
  percent?: number;
  error?: string;
  /** When the last check finished (ms). */
  checkedAt?: number;
  /** A few lines from the new version's release notes. */
  notes?: string[];
}

/**
 * Checks GitHub Releases (the `publish` setting in package.json) for a newer
 * version, at start and every few hours, and downloads it in the background;
 * "Update Vulgr" then restarts into it. Everything goes through electron-updater:
 * NSIS on Windows (installed silently, then relaunched), the AppImage on Linux, and
 * Squirrel.Mac on macOS, which needs the release's .zip and an app signed by the same
 * team (true since 0.3.8). A release without a Mac zip, or a copy that can't update
 * (run from the DMG, a read-only folder), falls back to the release page.
 *
 * (Earlier builds swapped the .app from the DMG themselves, for the unsigned app. They
 * first asked "can I write my own bundle?" with access(2), which macOS's protection of
 * signed apps answers with EPERM, so every Mac copy was sent to the release page.)
 */
export function setupAutoUpdates(getWindow: () => BrowserWindow | null): void {
  let pending: UpdateNotice | null = null;
  // Development runs and the npm-installed app have nothing to update through
  // electron-updater; on Linux only the AppImage can replace itself.
  const supported = app.isPackaged && !(process.platform === 'linux' && !process.env.APPIMAGE);
  const isMac = process.platform === 'darwin';
  let status: UpdateStatus = { state: supported ? 'idle' : 'unsupported', currentVersion: vulgrVersion() };

  const setStatus = (patch: Partial<UpdateStatus>) => {
    status = { ...status, ...patch };
    getWindow()?.webContents.send('update:status', status);
  };
  const notify = (notice: UpdateNotice) => {
    pending = notice;
    getWindow()?.webContents.send('update:notice', notice);
  };

  const check = async (): Promise<UpdateStatus> => {
    if (!supported || status.state === 'checking' || status.state === 'downloading' || status.state === 'downloaded') return status;
    setStatus({ state: 'checking', error: undefined });
    try {
      await autoUpdater.checkForUpdates();
    } catch (err: any) {
      setStatus({ state: 'error', error: err?.message ?? String(err), checkedAt: Date.now() });
    }
    return status;
  };

  ipcMain.handle('update:get-notice', () => pending);
  ipcMain.handle('update:get-status', () => status);
  ipcMain.handle('update:check', () => check());
  ipcMain.handle('update:open-release', () => shell.openExternal(pending?.kind === 'available' ? pending.url : RELEASES_URL));
  ipcMain.handle('update:install', () => {
    if (pending?.kind !== 'downloaded') return;
    // Silent install, then open the new version (Windows would otherwise show the installer's pages).
    autoUpdater.quitAndInstall(true, true);
  });
  // The notes GitHub has for a version, shown after updating when the app has none of its own.
  ipcMain.handle('update:release-notes', async (_, version: unknown) => {
    if (typeof version !== 'string' || !/^[\w.-]{1,40}$/.test(version)) return null;
    try {
      const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/v${version}`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return null;
      const body = (await res.json())?.body;
      return typeof body === 'string' ? releaseHighlights(body, 12, 400) : null;
    } catch {
      return null;
    }
  });

  const offerReleasePage = (version: string, error?: string) => {
    setStatus({ state: 'available', version, error });
    notify({ kind: 'available', version, url: `${RELEASES_URL}/tag/v${version}` });
  };

  if (!supported) return;

  autoUpdater.allowPrerelease = true;
  // macOS downloads only once it knows the release has a zip (older releases shipped DMGs only).
  autoUpdater.autoDownload = !isMac;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => {
    // macOS installs through Squirrel.Mac, which needs the release's zip.
    const macZip = isMac && (info.files ?? []).some((f) => f.url.endsWith('.zip'));
    const downloading = !isMac || macZip;
    setStatus({
      state: downloading ? 'downloading' : 'available',
      version: info.version,
      percent: 0,
      checkedAt: Date.now(),
      notes: releaseHighlights(info.releaseNotes),
      error: undefined,
    });
    if (isMac && macZip) void autoUpdater.downloadUpdate().catch(() => {});
    else if (isMac) offerReleasePage(info.version);
  });
  autoUpdater.on('update-not-available', () => setStatus({ state: 'up-to-date', checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => setStatus({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => {
    setStatus({ state: 'downloaded', version: info.version, percent: 100 });
    notify({ kind: 'downloaded', version: info.version });
  });
  autoUpdater.on('error', (err) => {
    console.warn('[Updater]', err?.message ?? err);
    const message = err?.message ?? String(err);
    // A download or install that fails still leaves a way to update: the release page, with the reason.
    if (status.version && (status.state === 'downloading' || status.state === 'downloaded')) offerReleasePage(status.version, message);
    else setStatus({ state: 'error', error: message, checkedAt: Date.now() });
  });

  void check();
  setInterval(() => void check(), CHECK_EVERY_MS).unref?.();
}
