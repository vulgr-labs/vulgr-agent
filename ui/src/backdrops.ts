/*
 * Built-in pictures for the profile banner and the app backdrop, drawn with CSS
 * gradients so they cost nothing to ship and stay sharp at any size.
 */

export interface Backdrop {
  id: string;
  name: { en: string; tr: string };
  /** A CSS `background` value. */
  css: string;
}

export const BACKDROPS: Backdrop[] = [
  {
    id: 'ember',
    name: { en: 'Ember', tr: 'Kor' },
    css: 'radial-gradient(120% 90% at 85% 10%, #ff7a45 0%, transparent 55%), radial-gradient(90% 80% at 10% 100%, #b4232a 0%, transparent 60%), linear-gradient(135deg, #2a0f0a, #120806)',
  },
  {
    id: 'aurora',
    name: { en: 'Aurora', tr: 'Kutup ışığı' },
    css: 'radial-gradient(90% 70% at 20% 20%, #2dd4bf 0%, transparent 60%), radial-gradient(80% 80% at 90% 40%, #7c3aed 0%, transparent 60%), radial-gradient(70% 60% at 50% 110%, #0ea5e9 0%, transparent 60%), linear-gradient(160deg, #04121a, #0b0620)',
  },
  {
    id: 'dusk',
    name: { en: 'Dusk', tr: 'Alacakaranlık' },
    css: 'radial-gradient(100% 80% at 50% 120%, #f97316 0%, transparent 60%), radial-gradient(90% 70% at 80% 0%, #db2777 0%, transparent 55%), linear-gradient(180deg, #1e0b2e, #2a0c1c)',
  },
  {
    id: 'ocean',
    name: { en: 'Deep sea', tr: 'Derin deniz' },
    css: 'radial-gradient(110% 80% at 0% 0%, #1d4ed8 0%, transparent 55%), radial-gradient(90% 90% at 100% 100%, #06b6d4 0%, transparent 55%), linear-gradient(200deg, #020617, #071a2e)',
  },
  {
    id: 'forest',
    name: { en: 'Forest', tr: 'Orman' },
    css: 'radial-gradient(100% 80% at 80% 20%, #16a34a 0%, transparent 55%), radial-gradient(80% 80% at 10% 90%, #65a30d 0%, transparent 60%), linear-gradient(150deg, #04140a, #0b1a07)',
  },
  {
    id: 'grid',
    name: { en: 'Blueprint', tr: 'Plan' },
    css: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.14) 1px, transparent 0) 0 0 / 22px 22px, radial-gradient(90% 70% at 70% 0%, #3f3a36 0%, transparent 60%), linear-gradient(180deg, #16130f, #0e0c0b)',
  },
  {
    id: 'mono',
    name: { en: 'Graphite', tr: 'Grafit' },
    css: 'radial-gradient(120% 100% at 20% 0%, #4a4540 0%, transparent 55%), radial-gradient(100% 90% at 100% 100%, #2a2724 0%, transparent 60%), linear-gradient(135deg, #1a1816, #0d0c0b)',
  },
];

export const backdropCss = (id: string) => BACKDROPS.find((b) => b.id === id)?.css;

/** Accent colors offered in the profile editor. */
export const ACCENTS = ['#ff7a45', '#f43f5e', '#f59e0b', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'];
