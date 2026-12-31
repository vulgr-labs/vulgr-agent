import { ns } from '../ns.js';

/** First-launch welcome flow. */
export const onboarding = ns(
  {
    back: 'Back',
    next: 'Next',
    finish: 'Open Vulgr',
    signin: {
      tagline: 'The terminal for working with AI agents.',
      continueWithGitHub: 'Continue with GitHub',
      skipForNow: 'Continue without signing in',
      codeBody: 'GitHub opened in your browser. Enter this code there to finish signing in.',
      reopen: 'Open the page again',
      welcomeUser: (name: string) => `Welcome, ${name}`,
    },
    prefs: {
      title: 'Make it yours',
      language: 'Language',
      theme: 'Theme',
      octopus: 'Octopus',
    },
    install: {
      title: 'Install your agents',
    },
  },
  {
    back: 'Geri',
    next: 'İleri',
    finish: "Vulgr'ı aç",
    signin: {
      tagline: 'Yapay zekâ ajanlarıyla çalışan terminal.',
      continueWithGitHub: 'GitHub ile devam et',
      skipForNow: 'Giriş yapmadan devam et',
      codeBody: 'Tarayıcında GitHub açıldı. Girişi tamamlamak için bu kodu oraya gir.',
      reopen: 'Sayfayı tekrar aç',
      welcomeUser: (name: string) => `Hoş geldin, ${name}`,
    },
    prefs: {
      title: 'Kendine göre ayarla',
      language: 'Dil',
      theme: 'Tema',
      octopus: 'Ahtapot',
    },
    install: {
      title: 'Ajanlarını kur',
    },
  }
);
