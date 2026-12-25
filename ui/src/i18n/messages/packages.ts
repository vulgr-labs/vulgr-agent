export interface PackagesMessages {
  title: string;
  subtitle: string;
  search: string;
  tabInstalled: string;
  tabUpdates: string;
  tabAdd: string;
  tabOptimizer: string;
  filterAll: string;
  filterProd: string;
  filterDev: string;
  updateAll: string;
  refresh: string;
  emptyTitle: string;
  emptyDesc: string;
  emptyUpdates: string;
  installSuccess: (name: string) => string;
  uninstallSuccess: (name: string) => string;
  updateSuccess: (name: string) => string;
  runInTerminal: string;
  uninstall: string;
  update: string;
  install: string;
  packageNamePlaceholder: string;
  versionPlaceholder: string;
  devDependency: string;
  statusChecking: string;
  actionRunning: string;
  current: string;
  wanted: string;
  latest: string;
  manifest: string;
  ecosystem: string;
  startAudit: string;
  auditing: string;
  deadPackagesTitle: string;
  ghostPackagesTitle: string;
  recommendationsTitle: string;
  removeDead: string;
  cleanDeadSuccess: (n: number) => string;
  applyAlternative: string;
  askAgentRefactor: string;
  noIssuesFound: string;
}

const en: PackagesMessages = {
  title: 'Packages',
  subtitle: 'Manage and update project dependencies (UniGetUI style)',
  search: 'Search packages',
  tabInstalled: 'Installed',
  tabUpdates: 'Updates',
  tabAdd: 'Add package',
  tabOptimizer: 'AI optimizer',
  filterAll: 'All',
  filterProd: 'Production',
  filterDev: 'Dev',
  updateAll: 'Update all',
  refresh: 'Refresh',
  emptyTitle: 'No packages found',
  emptyDesc: 'This project folder does not contain any recognized package manifest.',
  emptyUpdates: 'All packages are up to date',
  installSuccess: (name: string) => `Installed ${name} successfully`,
  uninstallSuccess: (name: string) => `Uninstalled ${name} successfully`,
  updateSuccess: (name: string) => `Updated ${name} successfully`,
  runInTerminal: 'Run command in terminal',
  uninstall: 'Uninstall',
  update: 'Update',
  install: 'Install',
  packageNamePlaceholder: 'Package name (e.g. lodash, @types/node, fastapi)',
  versionPlaceholder: 'Version (optional, e.g. ^18.0.0, latest)',
  devDependency: 'Save as development dependency',
  statusChecking: 'Checking for updates…',
  actionRunning: 'Running package action...',
  current: 'Current',
  wanted: 'Wanted',
  latest: 'Latest',
  manifest: 'Manifest',
  ecosystem: 'Ecosystem',
  startAudit: 'Start audit',
  auditing: 'Auditing imports and dependencies…',
  deadPackagesTitle: 'Unused packages',
  ghostPackagesTitle: 'Used, but missing from the manifest',
  recommendationsTitle: 'Lighter replacements',
  removeDead: 'Remove them',
  cleanDeadSuccess: (n: number) => `Successfully removed ${n} dead dependencies`,
  applyAlternative: 'Install replacement',
  askAgentRefactor: 'Ask an agent to switch',
  noIssuesFound: 'Great job! No dead dependencies or obvious performance bloat found.',
};

const tr: PackagesMessages = {
  title: 'Paketler',
  subtitle: 'Proje bağımlılıklarını yönetin ve güncelleyin',
  search: 'Paketlerde ara',
  tabInstalled: 'Yüklü',
  tabUpdates: 'Güncellemeler',
  tabAdd: 'Paket ekle',
  tabOptimizer: 'AI optimizasyonu',
  filterAll: 'Tümü',
  filterProd: 'Üretim',
  filterDev: 'Geliştirme',
  updateAll: 'Tümünü güncelle',
  refresh: 'Yenile',
  emptyTitle: 'Paket bulunamadı',
  emptyDesc: 'Bu proje dizininde geçerli bir paket manifest dosyası bulunamadı.',
  emptyUpdates: 'Tüm paketler güncel',
  installSuccess: (name: string) => `${name} başarıyla yüklendi`,
  uninstallSuccess: (name: string) => `${name} başarıyla kaldırıldı`,
  updateSuccess: (name: string) => `${name} başarıyla güncellendi`,
  runInTerminal: 'Komutu terminalde çalıştır',
  uninstall: 'Kaldır',
  update: 'Güncelle',
  install: 'Yükle',
  packageNamePlaceholder: 'Paket adı (örn. lodash, @types/node, fastapi)',
  versionPlaceholder: 'Sürüm (isteğe bağlı, örn. ^18.0.0, latest)',
  devDependency: 'Geliştirme bağımlılığı olarak kaydet',
  statusChecking: 'Güncellemeler denetleniyor…',
  actionRunning: 'Paket işlemi yürütülüyor...',
  current: 'Mevcut',
  wanted: 'İstenen',
  latest: 'En Son',
  manifest: 'Manifest',
  ecosystem: 'Ekosistem',
  startAudit: 'Denetimi başlat',
  auditing: 'Importlar ve paketler denetleniyor…',
  deadPackagesTitle: 'Kullanılmayan paketler',
  ghostPackagesTitle: 'Kullanılan ama manifestte olmayanlar',
  recommendationsTitle: 'Daha hafif karşılıklar',
  removeDead: 'Hepsini kaldır',
  cleanDeadSuccess: (n: number) => `${n} adet kullanılmayan paket başarıyla temizlendi`,
  applyAlternative: 'Karşılığını yükle',
  askAgentRefactor: 'Geçişi ajana yaptır',
  noIssuesFound: 'Tebrikler! Projede kullanılmayan paket veya gereksiz şişkinlik tespit edilmedi.',
};

export function getPackagesI18n(lang?: string): PackagesMessages {
  return lang === 'tr' ? tr : en;
}
