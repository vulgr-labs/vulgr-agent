/**
 * What this copy of Vulgr may use. The defaults live here, in open code; the optional
 * Vulgr Team package can turn on its server features through `setEntitlementsSource`.
 * Everything else asks `getEntitlements()` instead of checking a plan itself.
 *
 * Nothing that runs on this computer is held back: Team mode is as large here as anywhere.
 * What people pay for runs on Vulgr's server (shared sessions, sync, team plans).
 */

export interface Entitlements {
  /** Seats a Team mode chat may fill (writer, reviewer, more workers…). */
  maxTeamRoles: number;
  /** Team mode tasks that may run at the same time. */
  maxParallelAgents: number;
  /** Review rules shared across a team. */
  sharedRules: boolean;
  /** Run history kept on Vulgr's server (local history is always on). */
  runHistory: boolean;
  /** Runs on Vulgr's cloud runners. */
  cloudRuns: boolean;
}

/** Team mode at its full size; the server-side team features are off. */
export const FREE_ENTITLEMENTS: Readonly<Entitlements> = Object.freeze({
  maxTeamRoles: 12,
  maxParallelAgents: 3,
  sharedRules: false,
  runHistory: false,
  cloudRuns: false,
});

/** Upper bounds whatever a source says: more parallel writers than this only fight over the tree. */
const MAX_TEAM_ROLES = 12;
const MAX_PARALLEL_AGENTS = 6;

type Source = () => Partial<Entitlements> | null | undefined;
let source: Source | null = null;

/** Installs (or with null, removes) what raises the free defaults. Only the Team package calls this. */
export function setEntitlementsSource(next: Source | null): void {
  source = next;
}

const clampInt = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;

/** The free defaults merged with the installed source. A source that throws counts as absent. */
export function getEntitlements(): Entitlements {
  let raised: Partial<Entitlements> | null | undefined;
  try {
    raised = source?.();
  } catch {
    raised = null;
  }
  const free = FREE_ENTITLEMENTS;
  if (!raised) return { ...free };
  return {
    maxTeamRoles: clampInt(raised.maxTeamRoles, free.maxTeamRoles, MAX_TEAM_ROLES, free.maxTeamRoles),
    maxParallelAgents: clampInt(raised.maxParallelAgents, free.maxParallelAgents, MAX_PARALLEL_AGENTS, free.maxParallelAgents),
    sharedRules: raised.sharedRules === true,
    runHistory: raised.runHistory === true,
    cloudRuns: raised.cloudRuns === true,
  };
}
