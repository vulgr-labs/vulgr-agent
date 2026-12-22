import React from 'react';
import { useI18n } from '../i18n/index.js';
import type { TeamUiModule } from './types.js';

/*
 * The renderer side of a community build: Vulgr Team isn't here, so its places show one quiet
 * line instead. No dialogs, no links that nag.
 */

export const teamUiAvailable: TeamUiModule['teamUiAvailable'] = false;

export const TeamSettingsSection: TeamUiModule['TeamSettingsSection'] = () => {
  const { lang } = useI18n();
  return (
    <section className="mb-7">
      <p className="text-[13px] text-zinc-200">Vulgr Free</p>
      <p className="mt-1 text-[12px] leading-relaxed text-zinc-500">
        {lang === 'tr'
          ? 'Team mode bu sürümde 1 yazar + 1 inceleyiciyle çalışır. Sınırsız rol ve paralel ajan, ortak review kuralları, takım geçmişi ve cloud run Vulgr Team\'de.'
          : 'Team mode runs with 1 writer + 1 reviewer in this build. Unlimited roles and parallel agents, shared review rules, team history and cloud runs are part of Vulgr Team.'}
      </p>
    </section>
  );
};

export const TeamAccountBadge: TeamUiModule['TeamAccountBadge'] = () => null;
