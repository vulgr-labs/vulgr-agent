import type { BotFace } from '../../../src/engine/bot.js';

const PICTURES = import.meta.glob<string>('../assets/bots/*.webp', { eager: true, query: '?url', import: 'default' });

/** Each face: what it is called (also the name of a bot left unnamed) and the color of its background, for the light around it. */
const FACES: Record<BotFace, [tr: string, en: string, tint: string]> = {
  octo: ['Ahtapot', 'Octo', '#7fd28a'],
  cool: ['Havalı', 'Cool', '#4e8afc'],
  cap: ['Şapkalı', 'Cap', '#fcbd28'],
  scholar: ['Bilgin', 'Scholar', '#f4e9d8'],
  coder: ['Kodcu', 'Coder', '#d8a9f8'],
  peek: ['Meraklı', 'Peek', '#4b82f6'],
  sweet: ['Sevecen', 'Sweetie', '#fd99a3'],
  meh: ['Umursamaz', 'Meh', '#c5c8d6'],
  softie: ['Duygusal', 'Softie', '#89cefc'],
  wow: ['Şaşkın', 'Wow', '#fdc530'],
  grumpy: ['Kızgın', 'Grumpy', '#fa533c'],
  sleepy: ['Uykucu', 'Sleepy', '#3b75f1'],
  chef: ['Şef', 'Chef', '#99da66'],
  hoodie: ['Kapüşonlu', 'Hoodie', '#4874d8'],
  detective: ['Dedektif', 'Detective', '#fceac9'],
  pirate: ['Korsan', 'Pirate', '#4e8afc'],
  wizard: ['Büyücü', 'Wizard', '#ad84fb'],
  king: ['Kral', 'King', '#fdc530'],
  reader: ['Kitap Kurdu', 'Bookworm', '#57bc7c'],
  fish: ['Balıkçı', 'Fisher', '#fd93ba'],
  graduate: ['Mezun', 'Graduate', '#fdebcb'],
  thumbs: ['Tamamdır', 'Thumbs Up', '#619cfa'],
  boba: ['Çaycı', 'Boba', '#a0da69'],
  overtime: ['Fazla Mesai', 'Overtime', '#fdac91'],
  astronaut: ['Astronot', 'Astronaut', '#233057'],
  party: ['Partici', 'Party', '#c490fa'],
  shy: ['Utangaç', 'Shy', '#fdeac9'],
  lovestruck: ['Âşık', 'Lovestruck', '#fd93ba'],
  snapback: ['Kasketli', 'Snapback', '#fdc530'],
  queasy: ['Midesi Bulanık', 'Queasy', '#aada6e'],
  mystery: ['Gizemli', 'Mystery', '#4e8afc'],
  boss: ['Patron', 'Boss', '#4e8afc'],
  hodl: ['Hodl', 'Hodl', '#49c6c5'],
  skeptic: ['Şüpheci', 'Skeptic', '#a87cf9'],
  giggles: ['Neşeli', 'Giggles', '#fdc837'],
  ghost: ['Hayalet', 'Ghost', '#9da5c5'],
};

export const facePicture = (face: BotFace) => PICTURES[`../assets/bots/${face}.webp`];
export const faceName = (face: BotFace, tr: boolean) => FACES[face][tr ? 0 : 1];
export const faceTint = (face: BotFace) => FACES[face][2];
