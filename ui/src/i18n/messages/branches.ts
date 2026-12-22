import { ns } from '../ns.js';

/** The status bar's branch menu. */
export const branches = ns(
  {
    hint: 'Switch branch',
    search: 'Find or create a branch',
    create: (name: string) => `Create branch “${name}”`,
    switched: (name: string) => `Switched to ${name}`,
    created: (name: string) => `Created ${name} and switched to it`,
    failed: (error: string) => `Could not switch: ${error}`,
    empty: 'No other branches',
    sharedTree: 'Start session on this working copy',
    sessionBranch: 'Start session on its own branch',
    sessionOn: (mode: string) => `Session: ${mode}`,
    closeSession: 'Close session',
    sessionDirty: 'The session has uncommitted changes.',
    discard: 'Discard and close',
    branchKept: (name: string) => `Branch ${name} has unmerged commits and was kept`,
    sessionFailed: (error: string) => `Session failed: ${error}`,
  },
  {
    hint: 'Dal değiştir',
    search: 'Dal bul veya oluştur',
    create: (name: string) => `“${name}” dalını oluştur`,
    switched: (name: string) => `${name} dalına geçildi`,
    created: (name: string) => `${name} oluşturuldu ve ona geçildi`,
    failed: (error: string) => `Dal değiştirilemedi: ${error}`,
    empty: 'Başka dal yok',
    sharedTree: 'Bu çalışma kopyasında oturum başlat',
    sessionBranch: 'Kendi dalında oturum başlat',
    sessionOn: (mode: string) => `Oturum: ${mode}`,
    closeSession: 'Oturumu kapat',
    sessionDirty: 'Oturumda commit edilmemiş değişiklikler var.',
    discard: 'At ve kapat',
    branchKept: (name: string) => `${name} dalında birleştirilmemiş commit'ler var, dal korundu`,
    sessionFailed: (error: string) => `Oturum başarısız: ${error}`,
  }
);
