import { ns } from '../ns.js';

export const topbar = ns(
  {
    toggleSidebar: 'Show / hide left panel',
    toggleSidebarHint: 'Show / hide left panel (Ctrl+Shift+B)',
    palettePlaceholder: 'What do you want to do? Search...',
    changes: 'Changes',
    changesHint: "Changes (Ctrl+Shift+G) — files changed since the last commit; commit & push from here",
    envReady: (node: string) => `Environment ready — Node ${node}`,
    envChecking: 'Checking environment...',
    ready: 'Ready',
    checking: 'Checking',
    minimize: 'Minimize',
    restore: 'Restore',
    maximize: 'Maximize',
    close: 'Close',
  },
  {
    toggleSidebar: 'Sol paneli göster / gizle',
    toggleSidebarHint: 'Sol paneli göster / gizle (Ctrl+Shift+B)',
    palettePlaceholder: 'Ne yapmak istiyorsunuz? Arayın...',
    changes: 'Değişiklikler',
    changesHint: "Değişiklikler (Ctrl+Shift+G) — son commit'ten beri değişen dosyalar; buradan commit & push yapabilirsiniz",
    envReady: (node: string) => `Ortam hazır — Node ${node}`,
    envChecking: 'Ortam kontrol ediliyor...',
    ready: 'Hazır',
    checking: 'Kontrol',
    minimize: 'Simge durumuna küçült',
    restore: 'Önceki boyut',
    maximize: 'Ekranı kapla',
    close: 'Kapat',
  }
);
