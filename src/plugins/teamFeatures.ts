/**
 * The seam the optional Vulgr Team package plugs into. Core defines only this interface and
 * the locked state; plans, licenses, the sync server and every paid feature live in the
 * package (`packages/team`, private). Without it the app runs on the free entitlements.
 *
 * Keep this small and stable: bump TEAM_FEATURES_API when a change would break a published
 * package, and have the loader refuse packages built for another version.
 */
import type { Entitlements } from '../engine/entitlements.js';
import type { ConfigManager } from '../engine/configManager.js';

export const TEAM_FEATURES_API = 1;

/** IPC channels the package may use. Prefixed so it can never answer a core channel. */
export const TEAM_CHANNEL_PREFIX = 'team:';

/** Access to Vulgr's own AI endpoint, for features billed to Vulgr. */
export type HostedAiAccess = () => Promise<{ baseUrl: string; token: string } | null>;

/** What core hands the package when it starts. */
export interface TeamFeaturesContext {
  apiVersion: typeof TEAM_FEATURES_API;
  /** ~/.vulgr: where the package keeps its files. */
  dataDir: string;
  /** False in development; the package may trust test keys only then. */
  isPackaged: boolean;
  appVersion: string;
  platform: NodeJS.Platform;
  configManager: ConfigManager;
  /** The signed-in GitHub access token, or null. */
  githubToken: () => Promise<string | null>;
  /** Answers a renderer `teamInvoke(channel, ...args)`; channel must start with TEAM_CHANNEL_PREFIX. */
  handle: (channel: string, handler: (...args: any[]) => unknown) => void;
  /** Pushes to the renderer's `onTeamEvent(channel, cb)`; same prefix rule. */
  send: (channel: string, payload: unknown) => void;
  /** Raises the free entitlements. The package calls it again whenever its license changes. */
  setEntitlements: (source: (() => Partial<Entitlements> | null) | null) => void;
  /** Lets the hosted AI endpoint ("Vulgr AI credits") reach Vulgr's server. */
  setHostedAiAccess: (access: HostedAiAccess | null) => void;
  /** Opens a URL in the browser; the package checks the host itself. */
  openExternal: (url: string) => Promise<void>;
}

/** What the package returns, so core can tell it about changes it does not watch itself. */
export interface TeamFeaturesHandle {
  onAuthChanged?(signedIn: boolean): void;
  dispose?(): void;
}

/** The package's main-process entry module. */
export interface TeamFeaturesModule {
  apiVersion: number;
  activate(context: TeamFeaturesContext): TeamFeaturesHandle | Promise<TeamFeaturesHandle>;
}

export function isTeamChannel(channel: unknown): channel is string {
  return typeof channel === 'string' && channel.startsWith(TEAM_CHANNEL_PREFIX) && channel.length > TEAM_CHANNEL_PREFIX.length;
}

/** Whether a loaded module is a Team package this core can run. */
export function isCompatibleTeamModule(mod: unknown): mod is TeamFeaturesModule {
  const m = mod as Partial<TeamFeaturesModule> | null;
  return !!m && m.apiVersion === TEAM_FEATURES_API && typeof m.activate === 'function';
}
