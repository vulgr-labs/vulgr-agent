import { ns } from '../ns.js';

/** Sandbox review drawer, session report export and the duo-agent (squad) setup dialog. */
export const modals = ns(
  {
    sandbox: {
      title: 'Worktrees',
      emptyTitle: 'No worktrees yet',
      emptyHint: 'Turn on Worktree in the Local menu under the message box, and the chat starts in a copy of its own.',
      mergeFailed: 'Merge failed',
      conflict: (files: string) => `Merge conflict in: ${files}`,
      openTerminal: 'Open terminal here',
      discard: 'Discard',
    },
    report: {
      title: 'Vulgr Technical Session Report',
      commands: (n: number) => `${n} commands`,
      failed: (n: number) => `${n} failed`,
      currentWorkspace: 'Current Workspace',
      timeline: 'Timeline View',
      preview: 'Generated Code Preview',
      includeDiff: 'Include Diff',
      noCommands: 'No terminal commands recorded yet in this workspace session.',
      copied: 'Copied to Clipboard!',
      copy: 'Copy to Clipboard',
      saving: 'Saving...',
      save: 'Save to File...',
      saved: (name: string) => `Saved: ${name}`,
      error: (message: string) => `Error: ${message}`,
      generateError: (message: string) => `// Error generating report:\n${message}`,
    },
    duo: {
      goalPlaceholder: 'e.g. Add discount code support to the cart',
    },
  },
  {
    sandbox: {
      title: 'Worktree’ler',
      emptyTitle: 'Henüz worktree yok',
      emptyHint: 'Yazı kutusunun altındaki Yerel menüsünden Worktree’yi aç; sohbet kendi kopyasında başlar.',
      mergeFailed: 'Birleştirme başarısız',
      conflict: (files: string) => `Birleştirme çakışması: ${files}`,
      openTerminal: 'Burada terminal aç',
      discard: 'At',
    },
    report: {
      title: 'Vulgr Teknik Oturum Raporu',
      commands: (n: number) => `${n} komut`,
      failed: (n: number) => `${n} başarısız`,
      currentWorkspace: 'Mevcut Çalışma Alanı',
      timeline: 'Zaman Çizelgesi',
      preview: 'Oluşturulan Kod Önizlemesi',
      includeDiff: 'Farkı Ekle',
      noCommands: 'Bu çalışma alanı oturumunda henüz kaydedilmiş terminal komutu yok.',
      copied: 'Panoya Kopyalandı!',
      copy: 'Panoya Kopyala',
      saving: 'Kaydediliyor...',
      save: 'Dosyaya Kaydet...',
      saved: (name: string) => `Kaydedildi: ${name}`,
      error: (message: string) => `Hata: ${message}`,
      generateError: (message: string) => `// Rapor oluşturulurken hata:\n${message}`,
    },
    duo: {
      goalPlaceholder: 'örn. Sepete indirim kodu desteği ekle',
    },
  }
);
