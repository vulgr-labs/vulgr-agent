import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { ipcMain } from 'electron';
import {
  isCompatibleTeamModule,
  isTeamChannel,
  type TeamFeaturesContext,
  type TeamFeaturesHandle,
} from '../src/plugins/teamFeatures.js';

/*
 * Starts the Vulgr Team package if this build has it. Community builds don't: the entry file
 * is absent, nothing loads, and the app runs on the free entitlements. A package that fails to
 * load or start is logged and skipped the same way; it never stops the app.
 */

const here = dirname(fileURLToPath(import.meta.url));
/** dist/electron/ → dist/packages/team/src/main.js, where tsc puts the package in official builds. */
const ENTRY = join(here, '..', 'packages', 'team', 'src', 'main.js');

export type TeamFeaturesDeps = Omit<TeamFeaturesContext, 'apiVersion' | 'handle'>;

export async function loadTeamFeatures(deps: TeamFeaturesDeps, entry = ENTRY): Promise<TeamFeaturesHandle | null> {
  if (process.env.VULGR_DISABLE_TEAM === '1' || !existsSync(entry)) return null;
  try {
    const mod = await import(pathToFileURL(entry).href);
    if (!isCompatibleTeamModule(mod)) {
      console.warn('[team] package found but built for another API version; running as free');
      return null;
    }
    return await mod.activate({
      ...deps,
      apiVersion: 1,
      send: (channel, payload) => {
        if (isTeamChannel(channel)) deps.send(channel, payload);
      },
      handle: (channel, handler) => {
        if (!isTeamChannel(channel)) throw new Error(`Team channels must start with "team:": ${channel}`);
        ipcMain.handle(channel, (_event, ...args) => handler(...args));
      },
    });
  } catch (error) {
    console.error('[team] package failed to start; running as free:', error);
    return null;
  }
}
