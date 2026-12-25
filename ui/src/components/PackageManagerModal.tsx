import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ArrowRight, ArrowUpCircle, Bot, Check, Package, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Terminal, Trash2, X } from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog.js';
import { Spinner } from '@/components/ui/spinner.js';
import { TOOL_BODY, TOOL_WINDOW, ToolBar, ToolButton, ToolEmpty, ToolError, ToolHeader, ToolIconButton, ToolList, ToolRow, ToolTabs, toolField } from './ToolParts.js';
import type {
  ProjectPackagesData,
  PackageItem,
  PackageManagerType,
  ProjectAuditResultUI,
} from '../types/warp.js';
import { useI18n } from '../i18n/index.js';
import { getPackagesI18n } from '../i18n/messages/packages.js';

interface PackageManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  cwd?: string;
  onRunInTerminal?: (command: string) => void;
  onAskAgent?: (prompt: string) => void;
}

type TabType = 'installed' | 'updates' | 'add' | 'optimizer';
type FilterType = 'all' | 'prod' | 'dev';

export const PackageManagerModal: React.FC<PackageManagerModalProps> = ({
  isOpen,
  onClose,
  cwd,
  onRunInTerminal,
  onAskAgent,
}) => {
  const { t, lang } = useI18n();
  const tr = lang === 'tr';
  const pkgT = getPackagesI18n(lang);

  const [activeTab, setActiveTab] = useState<TabType>('installed');
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Data state
  const [loading, setLoading] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [data, setData] = useState<ProjectPackagesData | null>(null);
  const [updates, setUpdates] = useState<Record<string, { current: string; wanted?: string; latest: string }>>({});
  const [error, setError] = useState<string | null>(null);

  // Optimizer state
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditReport, setAuditReport] = useState<ProjectAuditResultUI | null>(null);
  const [cleaningDead, setCleaningDead] = useState(false);

  // Action execution state
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ message: string; isError?: boolean } | null>(null);

  // New package form state
  const [newPkgName, setNewPkgName] = useState('');
  const [newPkgVersion, setNewPkgVersion] = useState('');
  const [newPkgIsDev, setNewPkgIsDev] = useState(false);

  // Load project packages
  const loadPackages = useCallback(async () => {
    if (!window.warpApi?.scanProjectPackages) return;
    setLoading(true);
    setError(null);
    try {
      const res: ProjectPackagesData = await window.warpApi.scanProjectPackages(cwd);
      setData(res);
      if (res.error) {
        setError(res.error);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to scan packages.');
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  // Check for updates
  const checkForUpdates = useCallback(
    async (manager?: PackageManagerType) => {
      if (!window.warpApi?.checkPackageUpdates) return;
      setCheckingUpdates(true);
      try {
        const updateMap = await window.warpApi.checkPackageUpdates({
          cwd,
          manager: manager || data?.manager || 'npm',
        });
        setUpdates(updateMap || {});
      } catch {
        // Ignore background update check failures gracefully
      } finally {
        setCheckingUpdates(false);
      }
    },
    [cwd, data?.manager]
  );

  // Run deep audit (Optimizer)
  const runProjectAudit = useCallback(async () => {
    if (!window.warpApi?.auditProjectDependencies) return;
    setAuditLoading(true);
    try {
      const report: ProjectAuditResultUI = await window.warpApi.auditProjectDependencies(cwd);
      setAuditReport(report);
    } catch (err: any) {
      setActionFeedback({ message: err?.message || 'Failed to audit dependencies', isError: true });
    } finally {
      setAuditLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    if (isOpen) {
      loadPackages();
      setActionFeedback(null);
    }
  }, [isOpen, loadPackages]);

  // Auto-check updates when packages finish loading
  useEffect(() => {
    if (data?.manager && data.packages.length > 0) {
      checkForUpdates(data.manager);
    }
  }, [data?.manager, data?.packages.length, checkForUpdates]);

  // Execute package action
  const handleAction = async (
    action: 'install' | 'uninstall' | 'update',
    packageName: string,
    isDev?: boolean,
    version?: string
  ) => {
    if (!window.warpApi?.executePackageAction) return;

    setRunningAction(`${action}:${packageName}`);
    setActionFeedback(null);

    try {
      const res = await window.warpApi.executePackageAction({
        cwd,
        action,
        packageName,
        version,
        isDev,
        manager: data?.manager || 'npm',
      });

      if (res.success) {
        setActionFeedback({
          message:
            action === 'install'
              ? pkgT.installSuccess(packageName)
              : action === 'uninstall'
              ? pkgT.uninstallSuccess(packageName)
              : pkgT.updateSuccess(packageName),
        });
        if (action === 'install') {
          setNewPkgName('');
          setNewPkgVersion('');
          setActiveTab('installed');
        }
        await loadPackages();
        if (auditReport) {
          await runProjectAudit();
        }
      } else {
        setActionFeedback({
          message: res.error || res.output || 'Action failed.',
          isError: true,
        });
      }
    } catch (err: any) {
      setActionFeedback({
        message: err?.message || 'Failed to execute command.',
        isError: true,
      });
    } finally {
      setRunningAction(null);
    }
  };

  // Run in terminal instead of background
  const handleRunInTerminal = async (
    action: 'install' | 'uninstall' | 'update',
    packageName: string,
    isDev?: boolean,
    version?: string
  ) => {
    if (!onRunInTerminal || !window.warpApi?.buildPackageCommand) return;
    try {
      const cmd = await window.warpApi.buildPackageCommand({
        cwd: cwd || '.',
        action,
        packageName,
        version,
        isDev,
        manager: data?.manager || 'npm',
      });
      onRunInTerminal(cmd);
      onClose();
    } catch (err: any) {
      setActionFeedback({ message: err?.message || 'Failed to generate command', isError: true });
    }
  };

  // Clean Dead Dependencies
  const handleCleanDeadPackages = async () => {
    if (!auditReport?.deadDependencies?.length || !window.warpApi?.removeDeadPackages) return;
    setCleaningDead(true);

    try {
      // Group dead dependencies by their respective manifest files
      const byManifest = new Map<string, string[]>();
      for (const d of auditReport.deadDependencies) {
        const list = byManifest.get(d.manifestFile) || [];
        list.push(d.package);
        byManifest.set(d.manifestFile, list);
      }

      let totalRemoved = 0;
      let lastError: string | null = null;

      for (const [manifest, pkgs] of byManifest.entries()) {
        const res = await window.warpApi.removeDeadPackages(manifest, pkgs);
        if (res.success) {
          totalRemoved += res.removedCount;
        } else {
          lastError = res.error || 'Failed to remove dead packages';
        }
      }

      if (totalRemoved > 0) {
        setActionFeedback({ message: pkgT.cleanDeadSuccess(totalRemoved) });
        await runProjectAudit();
        await loadPackages();
      } else if (lastError) {
        setActionFeedback({ message: lastError, isError: true });
      }
    } catch (err: any) {
      setActionFeedback({ message: err?.message || 'Failed to remove dead packages', isError: true });
    } finally {
      setCleaningDead(false);
    }
  };

  // Ask AI Agent to refactor code for an optimization rule
  const handleAskAgentToRefactor = (rec: ProjectAuditResultUI['recommendations'][0]) => {
    const prompt = `Please refactor this project to upgrade the dependency '${rec.heavyPackage}' to '${rec.recommendedAlternative}'.
Reason: ${rec.reason}
Suggested code change:
${rec.codeDiff?.suggested || ''}
Affected files: ${rec.affectedFiles?.join(', ') || 'throughout the project'}.
Please verify the codebase and ensure all tests pass after the migration.`;

    if (onAskAgent) {
      onAskAgent(prompt);
      onClose();
    } else if (onRunInTerminal) {
      onRunInTerminal(`vulgr ask "${prompt.replace(/"/g, '\\"')}"`);
      onClose();
    }
  };

  // Filtered packages
  const filteredPackages = useMemo(() => {
    if (!data?.packages) return [];
    return data.packages.filter((pkg) => {
      // Type filter
      if (filterType === 'prod' && pkg.type !== 'prod') return false;
      if (filterType === 'dev' && pkg.type !== 'dev') return false;

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        return pkg.name.toLowerCase().includes(query) || pkg.version.toLowerCase().includes(query);
      }
      return true;
    });
  }, [data?.packages, filterType, searchQuery]);

  // Packages that have updates
  const updateAvailablePackages = useMemo(() => {
    if (!data?.packages) return [];
    return data.packages.filter((pkg) => {
      const updateInfo = updates[pkg.name];
      return Boolean(updateInfo?.latest && updateInfo.latest !== pkg.version.replace(/^[\^~>=<]/, ''));
    });
  }, [data?.packages, updates]);

  const updateCount = updateAvailablePackages.length;

  const checking = loading || checkingUpdates || auditLoading;
  const searching = searchQuery.trim();
  const findings = auditReport ? auditReport.summary.totalOptimizationsFound + auditReport.summary.deadCount : 0;
  const isRunning = (name: string) => !!runningAction?.endsWith(`:${name}`);

  const refresh = () => {
    void loadPackages();
    if (data?.manager) void checkForUpdates(data.manager);
    if (activeTab === 'optimizer') void runProjectAudit();
  };

  const row = (pkg: PackageItem) => {
    const latest = updates[pkg.name]?.latest;
    const newer = !!latest && latest !== pkg.version.replace(/^[\^~>=<]/, '');
    const busy = isRunning(pkg.name);
    return (
      <li key={pkg.name}>
        <ToolRow
          title={pkg.name}
          note={
            <>
              <span>{pkg.version}</span>
              {newer && <><ArrowRight size={11} aria-hidden /><span className="text-amber-400 light:text-amber-700">{latest}</span></>}
              {pkg.type === 'dev' && <span>· {tr ? 'geliştirme' : 'dev'}</span>}
            </>
          }
        >
          {newer && (
            <ToolButton onClick={() => handleAction('update', pkg.name)} disabled={busy} aria-label={`${pkgT.update} ${pkg.name}`}>
              {busy ? <Spinner /> : <ArrowUpCircle />}{pkgT.update}
            </ToolButton>
          )}
          <ToolIconButton label={`${pkgT.runInTerminal}: ${pkgT.update} ${pkg.name}`} onClick={() => handleRunInTerminal('update', pkg.name)}>
            <Terminal size={14} />
          </ToolIconButton>
          {activeTab === 'installed' && (
            <ToolIconButton label={`${pkgT.uninstall} ${pkg.name}`} disabled={busy} onClick={() => handleAction('uninstall', pkg.name)} className="text-zinc-400 hover:text-red-400">
              <Trash2 size={14} />
            </ToolIconButton>
          )}
        </ToolRow>
      </li>
    );
  };

  const names = (items: { key: string; label: string; title?: string }[]) => (
    <div className="flex flex-wrap gap-1.5 px-3 pb-3">
      {items.map((x) => <span key={x.key} title={x.title} className="rounded-[7px] bg-fg/[0.07] px-2 py-1 text-[12px] text-zinc-300">{x.label}</span>)}
    </div>
  );
  const section = (title: string, action?: React.ReactNode) => (
    <div className="flex min-h-[46px] items-center justify-between gap-3 px-3">
      <h3 className="text-zinc-100">{title}</h3>
      {action}
    </div>
  );
  const card = 'overflow-hidden rounded-[10px] border border-fg/[0.08]';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className={TOOL_WINDOW}>
        <ToolHeader
          icon={<Package />}
          title={pkgT.title}
          detail={[data?.manager, data?.manifestFile?.split(/[\\/]/).pop(), cwd || '.'].filter(Boolean).join(' · ')}
          closeLabel={t.common.close}
        >
          <ToolIconButton label={pkgT.refresh} onClick={refresh} disabled={checking}>
            <RefreshCw size={14} className={checking ? 'animate-spin motion-reduce:animate-none' : ''} />
          </ToolIconButton>
        </ToolHeader>

        <ToolBar>
          <ToolTabs
            label={pkgT.title}
            value={activeTab}
            onChange={(tab) => {
              setActiveTab(tab);
              if (tab === 'optimizer' && !auditReport && !auditLoading) void runProjectAudit();
            }}
            tabs={[
              { id: 'installed', label: pkgT.tabInstalled, icon: <Package />, count: data?.total || undefined },
              { id: 'updates', label: pkgT.tabUpdates, icon: <ArrowUpCircle />, count: updateCount || undefined },
              { id: 'add', label: pkgT.tabAdd, icon: <Plus /> },
              { id: 'optimizer', label: pkgT.tabOptimizer, icon: <Sparkles />, count: findings || undefined },
            ]}
          />
          {activeTab === 'installed' && (
            <label className="relative w-52">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={pkgT.search} aria-label={pkgT.search} className={`${toolField} pl-8`} />
            </label>
          )}
        </ToolBar>

        <div className={TOOL_BODY}>
          {actionFeedback && (
            <div className="mb-3">
              {actionFeedback.isError ? (
                <ToolError action={<ToolIconButton label={t.common.close} onClick={() => setActionFeedback(null)}><X size={14} /></ToolIconButton>}>{actionFeedback.message}</ToolError>
              ) : (
                <div role="status" className="flex items-center gap-2.5 rounded-[10px] bg-emerald-500/[0.09] px-3 py-1.5 text-zinc-200">
                  <Check size={15} className="flex-shrink-0 text-emerald-400" aria-hidden />
                  <span className="min-w-0 flex-1">{actionFeedback.message}</span>
                  <ToolIconButton label={t.common.close} onClick={() => setActionFeedback(null)}><X size={14} /></ToolIconButton>
                </div>
              )}
            </div>
          )}

          {activeTab === 'installed' && (
            <div className="space-y-3">
              {!!data?.total && (
                <div className="flex items-center justify-between gap-3">
                  <ToolTabs
                    small
                    label={tr ? 'Türe göre süz' : 'Filter by kind'}
                    value={filterType}
                    onChange={setFilterType}
                    tabs={[
                      { id: 'all', label: pkgT.filterAll, count: data.total },
                      { id: 'prod', label: pkgT.filterProd, count: data.prodCount },
                      { id: 'dev', label: pkgT.filterDev, count: data.devCount },
                    ]}
                  />
                  {checkingUpdates && <span className="text-[12px] text-zinc-500" role="status">{pkgT.statusChecking}</span>}
                </div>
              )}
              {loading ? (
                <div className={`${card} divide-y divide-fg/[0.07]`} role="status" aria-label={tr ? 'Paketler yükleniyor' : 'Loading packages'}>
                  {[...Array(6)].map((_, i) => <div key={i} className="h-[52px] animate-pulse bg-fg/[0.03]" />)}
                </div>
              ) : error ? (
                <ToolError action={<ToolButton onClick={() => void loadPackages()}>{tr ? 'Yeniden dene' : 'Try again'}</ToolButton>}>{error}</ToolError>
              ) : filteredPackages.length > 0 ? (
                <ToolList>{filteredPackages.map(row)}</ToolList>
              ) : searching || data?.total ? (
                <ToolEmpty icon={<Search />} title={searching ? (tr ? `“${searching}” ile eşleşen paket yok` : `No packages match “${searching}”`) : pkgT.emptyTitle} />
              ) : (
                <ToolEmpty icon={<Package />} title={pkgT.emptyTitle} hint={pkgT.emptyDesc}>
                  <ToolButton onClick={() => setActiveTab('add')}><Plus />{pkgT.tabAdd}</ToolButton>
                </ToolEmpty>
              )}
            </div>
          )}

          {activeTab === 'updates' && (updateCount === 0 ? (
            checkingUpdates ? <ToolEmpty title={pkgT.statusChecking} /> : <ToolEmpty icon={<Check />} title={pkgT.emptyUpdates} />
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">{tr ? `${updateCount} paketin yeni sürümü var` : `${updateCount} package${updateCount === 1 ? ' has' : 's have'} a newer version`}</span>
                <ToolButton
                  disabled={!!runningAction}
                  onClick={async () => {
                    for (const p of updateAvailablePackages) await handleAction('update', p.name);
                  }}
                >
                  <ArrowUpCircle />{pkgT.updateAll}
                </ToolButton>
              </div>
              <ToolList>{updateAvailablePackages.map(row)}</ToolList>
            </div>
          ))}

          {activeTab === 'add' && (
            <form
              className="mx-auto max-w-md space-y-4 py-6"
              onSubmit={(e) => {
                e.preventDefault();
                if (newPkgName.trim() && !runningAction) void handleAction('install', newPkgName.trim(), newPkgIsDev, newPkgVersion.trim() || undefined);
              }}
            >
              <label className="block">
                <span className="mb-1.5 block text-zinc-200">{tr ? 'Paket adı' : 'Package name'}</span>
                <input autoFocus type="text" spellCheck={false} value={newPkgName} onChange={(e) => setNewPkgName(e.target.value)} placeholder={pkgT.packageNamePlaceholder} className={toolField} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-zinc-200">{tr ? 'Sürüm' : 'Version'}</span>
                <input type="text" spellCheck={false} value={newPkgVersion} onChange={(e) => setNewPkgVersion(e.target.value)} placeholder={pkgT.versionPlaceholder} className={toolField} />
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 text-zinc-200">
                <input type="checkbox" checked={newPkgIsDev} onChange={(e) => setNewPkgIsDev(e.target.checked)} className="size-4 accent-[var(--color-signal)]" />
                {pkgT.devDependency}
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <ToolButton disabled={!newPkgName.trim()} title={pkgT.runInTerminal} onClick={() => handleRunInTerminal('install', newPkgName.trim(), newPkgIsDev, newPkgVersion.trim() || undefined)}>
                  <Terminal />{tr ? 'Terminalde çalıştır' : 'Run in terminal'}
                </ToolButton>
                <ToolButton type="submit" variant="default" disabled={!newPkgName.trim() || !!runningAction}>
                  {runningAction?.startsWith('install:') ? <Spinner /> : <Plus />}{pkgT.install}
                </ToolButton>
              </div>
            </form>
          )}

          {activeTab === 'optimizer' && (auditLoading ? (
            <ToolEmpty icon={<Spinner />} title={pkgT.auditing} />
          ) : !auditReport ? (
            <ToolEmpty
              icon={<Sparkles />}
              title={tr ? 'Bağımlılıkları denetle' : 'Audit the dependencies'}
              hint={tr
                ? 'Projenin importlarını tarar; kullanılmayan, manifestte eksik ve daha hafif karşılığı olan paketleri bulur.'
                : 'Scans the project’s imports for unused packages, ones missing from the manifest, and ones with a lighter replacement.'}
            >
              <ToolButton variant="default" onClick={() => void runProjectAudit()}><Sparkles />{pkgT.startAudit}</ToolButton>
            </ToolEmpty>
          ) : (
            <div className="space-y-3">
              <dl className={`${card} grid grid-cols-2 gap-px bg-fg/[0.08] sm:grid-cols-4`}>
                {([
                  [tr ? 'Kullanılmayan' : 'Unused', auditReport.summary.deadCount],
                  [tr ? 'Manifestte eksik' : 'Missing from manifest', auditReport.summary.ghostCount],
                  [tr ? 'Hafif karşılığı var' : 'Lighter replacement', auditReport.summary.totalOptimizationsFound],
                  [tr ? 'Olası kazanç' : 'Possible savings', auditReport.summary.potentialSizeSavingsKb > 0 ? `~${(auditReport.summary.potentialSizeSavingsKb / 1024).toFixed(1)} MB` : '0 MB'],
                ] as const).map(([label, value]) => (
                  <div key={label} className="bg-popover px-3 py-2.5">
                    <dt className="text-[12px] text-zinc-500">{label}</dt>
                    <dd className="mt-0.5 text-[15px] tabular-nums text-zinc-100">{value}</dd>
                  </div>
                ))}
              </dl>

              {auditReport.deadDependencies.length > 0 && (
                <section className={card}>
                  {section(pkgT.deadPackagesTitle, (
                    <ToolButton variant="destructive" onClick={handleCleanDeadPackages} disabled={cleaningDead}>
                      {cleaningDead ? <Spinner /> : <Trash2 />}{pkgT.removeDead}
                    </ToolButton>
                  ))}
                  {names(auditReport.deadDependencies.map((d) => ({ key: `${d.manifestFile}:${d.package}`, label: d.package, title: d.manifestFile })))}
                </section>
              )}

              {auditReport.ghostDependencies.length > 0 && (
                <section className={card}>
                  {section(pkgT.ghostPackagesTitle)}
                  {names(auditReport.ghostDependencies.map((g) => ({ key: g.package, label: `${g.package} · ${g.occurrences}`, title: g.files.join(', ') })))}
                </section>
              )}

              {auditReport.recommendations.length === 0 ? (
                auditReport.deadDependencies.length === 0 && <ToolEmpty icon={<ShieldCheck />} title={pkgT.noIssuesFound} />
              ) : (
                <section className={`${card} divide-y divide-fg/[0.07]`}>
                  {section(pkgT.recommendationsTitle)}
                  {auditReport.recommendations.map((rec) => (
                    <div key={rec.heavyPackage} className="space-y-2 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-1.5 text-zinc-100">
                          {rec.heavyPackage}<ArrowRight size={13} className="text-zinc-500" aria-hidden />{rec.recommendedAlternative}
                          <span className="text-[12px] text-zinc-500">· {rec.riskTier}</span>
                        </span>
                        <span className="flex flex-wrap gap-1.5">
                          <ToolButton variant="ghost" onClick={() => handleAskAgentToRefactor(rec)}><Bot />{pkgT.askAgentRefactor}</ToolButton>
                          <ToolButton disabled={!!runningAction} onClick={() => handleAction('install', rec.recommendedAlternative.split(' ')[0])}><Plus />{pkgT.applyAlternative}</ToolButton>
                        </span>
                      </div>
                      <p className="text-[12px] leading-relaxed text-zinc-400">{rec.reason} <span className="text-zinc-200">{rec.savings.summary}</span></p>
                      {rec.codeDiff && (
                        <pre className="overflow-x-auto rounded-[8px] bg-fg/[0.04] px-2.5 py-2 font-mono text-[12px] leading-relaxed">
                          {rec.codeDiff.original && <div className="text-red-400 light:text-red-700">- {rec.codeDiff.original}</div>}
                          {rec.codeDiff.suggested && <div className="text-emerald-400 light:text-emerald-700">+ {rec.codeDiff.suggested}</div>}
                        </pre>
                      )}
                    </div>
                  ))}
                </section>
              )}

              {auditReport.abstentions.length > 0 && (
                <section className={card}>
                  {section(tr ? 'Bilerek dokunulmayanlar' : 'Left alone on purpose')}
                  <ul className="space-y-1 px-3 pb-3 text-[12px] text-zinc-500">
                    {auditReport.abstentions.map((a) => <li key={a.package}><span className="text-zinc-300">{a.package}</span> · {a.reason}</li>)}
                  </ul>
                </section>
              )}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
