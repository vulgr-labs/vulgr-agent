import React from 'react';
import { useGitHubAuth } from '../hooks/useGitHubAuth.js';
import { useProfile } from '../profile.js';
import { VulgrMark } from './VulgrMark.js';

/** What to say at this moment: the new year around its turn, otherwise the time of day. */
function greetingFor(now: Date, tr: boolean): string {
  const [month, day, hour] = [now.getMonth(), now.getDate(), now.getHours()];
  if ((month === 11 && day >= 25) || (month === 0 && day <= 2)) return tr ? 'Mutlu yıllar' : 'Happy New Year';
  if (hour >= 5 && hour < 12) return tr ? 'Günaydın' : 'Good morning';
  if (hour >= 12 && hour < 18) return tr ? 'İyi günler' : 'Good afternoon';
  if (hour >= 18 && hour < 23) return tr ? 'İyi akşamlar' : 'Good evening';
  return tr ? 'İyi geceler' : 'Up late';
}

/** The opening of an empty chat: the mark and a greeting by first name, when there is one, in the same quiet gray as VulgrBrand. */
export const ChatGreeting: React.FC<{ isTr: boolean }> = ({ isTr }) => {
  const { profile } = useProfile();
  const { state } = useGitHubAuth();
  const user = state.status === 'signed-in' ? state.user : null;
  const name = (profile.displayName || user?.name || user?.login || '').trim().split(/\s+/)[0];
  const greeting = greetingFor(new Date(), isTr);
  return (
    <h2 data-calm className="chat-greeting mx-auto mb-7 flex w-fit max-w-full items-center gap-3 text-zinc-700 select-none">
      <VulgrMark size={34} className="shrink-0" />
      <span className="min-w-0 truncate pb-1 text-[32px] leading-tight tracking-[-0.01em]">{name ? `${greeting}, ${name}` : greeting}</span>
    </h2>
  );
};
