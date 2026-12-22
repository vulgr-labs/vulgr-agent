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
  title: 'Package Manager',
  subtitle: 'Manage and update project dependencies (UniGetUI style)',
  search: 'Search packages...',
  tabInstalled: 'Installed',
  tabUpdates: 'Updates',
  tabAdd: 'Add Package',
  tabOptimizer: 'AI Optimizer',
  filterAll: 'All',
  filterProd: 'Production',
  filterDev: 'Dev',
  updateAll: 'Update All',
  refresh: 'Refresh',
  emptyTitle: 'No packages found',
  emptyDesc: 'This project folder does not contain any recognized package manifest.',
  emptyUpdates: 'All packages are up to date.',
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
  statusChecking: 'Checking for package updates...',
  actionRunning: 'Running package action...',
  current: 'Current',
  wanted: 'Wanted',
  latest: 'Latest',
  manifest: 'Manifest',
  ecosystem: 'Ecosystem',
  startAudit: 'Run Deep Project Audit',
  auditing: 'Auditing code imports & dependencies...',
  deadPackagesTitle: 'Dead (Unused) Dependencies',
  ghostPackagesTitle: 'Ghost Dependencies (Missing from Manifest)',
  recommendationsTitle: 'High-Impact Performance Upgrades',
  removeDead: 'Remove Unused Packages',
  cleanDeadSuccess: (n: number) => `Successfully removed ${n} dead dependencies`,
  applyAlternative: 'Install Drop-in Alternative',
  askAgentRefactor: 'Ask Agent to Refactor Code',
  noIssuesFound: 'Great job! No dead dependencies or obvious performance bloat found.',
};

const tr: PackagesMessages = {
  title: 'Paket Yöneticisi',
  subtitle: 'Proje bağımlılıklarını yönetin ve güncelleyin',
  search: 'Paketlerde ara...',
  tabInstalled: 'Yüklü Paketler',
  tabUpdates: 'Güncellemeler',
  tabAdd: 'Paket Ekle',
  tabOptimizer: 'AI Optimizasyonu',
  filterAll: 'Tümü',
  filterProd: 'Üretim',
  filterDev: 'Geliştirme',
  updateAll: 'Tümünü Güncelle',
  refresh: 'Yenile',
  emptyTitle: 'Paket bulunamadı',
  emptyDesc: 'Bu proje dizininde geçerli bir paket manifest dosyası bulunamadı.',
  emptyUpdates: 'Tüm paketler güncel durumda.',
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
  statusChecking: 'Güncellemeler denetleniyor...',
  actionRunning: 'Paket işlemi yürütülüyor...',
  current: 'Mevcut',
  wanted: 'İstenen',
  latest: 'En Son',
  manifest: 'Manifest',
  ecosystem: 'Ekosistem',
  startAudit: 'Derin Proje Denetimini Başlat',
  auditing: 'Kod içi importlar ve paketler denetleniyor...',
  deadPackagesTitle: 'Ölü (Kullanılmayan) Bağımlılıklar',
  ghostPackagesTitle: 'Hayalet Bağımlılıklar (Manifestte Olmayan)',
  recommendationsTitle: 'Drop-in Performans Yükseltmeleri',
  removeDead: 'Ölü Paketleri Temizle',
  cleanDeadSuccess: (n: number) => `${n} adet kullanılmayan paket başarıyla temizlendi`,
  applyAlternative: 'Drop-in Alternatifi Yükle',
  askAgentRefactor: 'Ajandan Kod Değişimini İste',
  noIssuesFound: 'Tebrikler! Projede kullanılmayan paket veya gereksiz şişkinlik tespit edilmedi.',
};

export function getPackagesI18n(lang?: string): PackagesMessages {
  return lang === 'tr' ? tr : en;
}
