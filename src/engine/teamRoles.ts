import type { TeamRoleCategory } from './threads/types.js';

export function resolveRoleCategory(title: string): TeamRoleCategory {
  const role = title.toLowerCase();
  if (/lead|lider|mimar|architect/.test(role)) return 'lead';
  if (/review|\bqa\b|audit|denet/.test(role)) return 'reviewer';
  return 'worker';
}

/** Fill only seats that have no explicit role, in the selected team order. */
export function resolveTeamRoles(seats: Array<{ key: string; agent: string }>, roles?: Record<string, string>): string[] {
  const explicit = seats.map(({ key, agent }) => roles?.[key]?.trim() || roles?.[agent]?.trim());
  const lead = explicit.some((role) => role && resolveRoleCategory(role) === 'lead')
    ? -1 : explicit.findIndex((role) => !role);
  const reviewer = seats.length > 2 && !explicit.some((role) => role && resolveRoleCategory(role) === 'reviewer')
    ? explicit.reduce((last, role, index) => !role && index !== lead ? index : last, -1) : -1;
  return explicit.map((role, index) => role || (index === lead ? 'Project Lead' : index === reviewer ? 'Reviewer / QA' : 'Developer'));
}
