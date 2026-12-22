import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Package,
  Search,
  RefreshCw,
  Trash2,
  ArrowUpCircle,
  Terminal,
  Plus,
  Check,
  AlertCircle,
  SlidersHorizontal,
  Folder,
  Layers,
  Sparkles,
  ExternalLink,
  Loader2,
  ArrowRight,
  ShieldCheck,
  FileCode,
  Bot,
  Zap,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog.js';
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
  const { lang } = useI18n();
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

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[86vw] sm:w-[86vw] sm:max-w-[86vw] max-w-6xl h-[82vh] max-h-[880px] min-h-[480px] min-w-[540px] bg-base-app border border-zinc-800 text-zinc-100 flex flex-col p-0 overflow-hidden shadow-2xl rounded-2xl select-none font-['Geist_Mono_Variable',ui-monospace,monospace]">
        
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-base-elevated/40">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-zinc-800/80 border border-zinc-700/60 flex items-center justify-center text-zinc-200 shadow-sm">
              <Package size={18} aria-hidden="true" />
            </div>
            <div>
              <DialogTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                {pkgT.title}
                {data?.manager && (
                  <span className="text-[10px] font-normal uppercase tracking-wider px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-300">
                    {data.manager}
                  </span>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-400 mt-0.5 flex items-center gap-2">
                <Folder size={12} className="text-zinc-500" aria-hidden="true" />
                <span className="truncate max-w-[380px] text-zinc-400 font-mono text-[11px]" title={cwd}>
                  {cwd || '.'}
                </span>
              </DialogDescription>
            </div>
          </div>

          {/* Header Action Tools */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                loadPackages();
                if (data?.manager) checkForUpdates(data.manager);
                if (activeTab === 'optimizer') runProjectAudit();
              }}
              disabled={loading || checkingUpdates || auditLoading}
              className="h-8 px-3 rounded-lg text-xs font-medium border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 flex items-center gap-1.5 transition-colors disabled:opacity-50"
              title={pkgT.refresh}
              aria-label={pkgT.refresh}
            >
              <RefreshCw
                size={13}
                className={loading || checkingUpdates || auditLoading ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              <span>{pkgT.refresh}</span>
            </button>
          </div>
        </div>

        {/* Action Status Banner */}
        {actionFeedback && (
          <div
            className={`px-6 py-2 text-xs flex items-center justify-between border-b ${
              actionFeedback.isError
                ? 'bg-rose-950/40 text-rose-300 border-rose-900/50'
                : 'bg-emerald-950/40 text-emerald-300 border-emerald-900/50'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionFeedback.isError ? (
                <AlertCircle size={14} className="flex-shrink-0" aria-hidden="true" />
              ) : (
                <Check size={14} className="flex-shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{actionFeedback.message}</span>
            </div>
            <button
              onClick={() => setActionFeedback(null)}
              className="text-xs underline hover:opacity-80 ml-4 flex-shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Tab Navigation & Search Bar */}
        <div className="flex items-center justify-between px-6 py-2.5 border-b border-zinc-800/80 bg-zinc-950/20 gap-4">
          {/* Tabs */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setActiveTab('installed')}
              className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                activeTab === 'installed'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm border border-zinc-700/60'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <Package size={13} aria-hidden="true" />
              <span>{pkgT.tabInstalled}</span>
              {data?.total ? (
                <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-zinc-700/60 text-zinc-300">
                  {data.total}
                </span>
              ) : null}
            </button>

            <button
              onClick={() => setActiveTab('updates')}
              className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 relative ${
                activeTab === 'updates'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm border border-zinc-700/60'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <ArrowUpCircle size={13} aria-hidden="true" />
              <span>{pkgT.tabUpdates}</span>
              {updateCount > 0 && (
                <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {updateCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('add')}
              className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                activeTab === 'add'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm border border-zinc-700/60'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <Plus size={13} aria-hidden="true" />
              <span>{pkgT.tabAdd}</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('optimizer');
                if (!auditReport && !auditLoading) runProjectAudit();
              }}
              className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                activeTab === 'optimizer'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm border border-zinc-700/60'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <Sparkles size={13} className="text-zinc-400" aria-hidden="true" />
              <span>{pkgT.tabOptimizer}</span>
              {auditReport && auditReport.summary.totalOptimizationsFound + auditReport.summary.deadCount > 0 && (
                <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  {auditReport.summary.totalOptimizationsFound + auditReport.summary.deadCount}
                </span>
              )}
            </button>
          </div>

          {/* Search bar (active in Installed and Updates tabs) */}
          {(activeTab === 'installed' || activeTab === 'updates') && (
            <div className="relative w-64">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={pkgT.search}
                className="w-full h-8 pl-8 pr-3 text-xs bg-zinc-900/80 border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
              />
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
          
          {/* TAB 1: INSTALLED PACKAGES */}
          {activeTab === 'installed' && (
            <div className="space-y-4">
              {/* Filter chips bar */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-zinc-500 mr-1 flex items-center gap-1">
                    <SlidersHorizontal size={12} aria-hidden="true" />
                    Filter:
                  </span>
                  {(['all', 'prod', 'dev'] as FilterType[]).map((f) => (
                    <button
                      key={f}
                      onClick={() => setFilterType(f)}
                      className={`h-6 px-2.5 rounded-md text-[11px] font-medium transition-colors ${
                        filterType === f
                          ? 'bg-zinc-800 text-zinc-100 border border-zinc-700'
                          : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
                      }`}
                    >
                      {f === 'all'
                        ? `${pkgT.filterAll} (${data?.total ?? 0})`
                        : f === 'prod'
                        ? `${pkgT.filterProd} (${data?.prodCount ?? 0})`
                        : `${pkgT.filterDev} (${data?.devCount ?? 0})`}
                    </button>
                  ))}
                </div>

                {checkingUpdates && (
                  <span className="text-[11px] text-zinc-500 flex items-center gap-1.5">
                    <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                    {pkgT.statusChecking}
                  </span>
                )}
              </div>

              {/* State 1: Loading */}
              {loading && (
                <div className="space-y-2 pt-2">
                  {[...Array(6)].map((_, i) => (
                    <div
                      key={i}
                      className="h-12 w-full rounded-xl bg-zinc-900/60 border border-zinc-800/60 animate-pulse"
                    />
                  ))}
                </div>
              )}

              {/* State 2: Error with Retry */}
              {!loading && error && (
                <div className="rounded-xl border border-rose-900/40 bg-rose-950/20 p-5 text-center">
                  <AlertCircle size={24} className="mx-auto text-rose-400 mb-2" aria-hidden="true" />
                  <div className="text-sm font-semibold text-rose-200">Failed to load packages</div>
                  <div className="text-xs text-rose-400/80 mt-1 max-w-md mx-auto">{error}</div>
                  <button
                    onClick={loadPackages}
                    className="mt-4 px-4 py-1.5 rounded-lg text-xs font-medium bg-rose-900/40 hover:bg-rose-900/60 text-rose-200 transition-colors"
                  >
                    Try Again
                  </button>
                </div>
              )}

              {/* State 3: Empty State */}
              {!loading && !error && filteredPackages.length === 0 && (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-8 text-center">
                  <Package size={28} className="mx-auto text-zinc-600 mb-2" aria-hidden="true" />
                  <div className="text-sm font-medium text-zinc-300">
                    {searchQuery.trim() ? `No packages matching "${searchQuery}"` : pkgT.emptyTitle}
                  </div>
                  <div className="text-xs text-zinc-500 mt-1 max-w-sm mx-auto">
                    {searchQuery.trim() ? 'Try adjusting your search query or filter.' : pkgT.emptyDesc}
                  </div>
                  {!searchQuery.trim() && (
                    <button
                      onClick={() => setActiveTab('add')}
                      className="mt-4 px-4 py-2 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 transition-colors inline-flex items-center gap-1.5"
                    >
                      <Plus size={13} aria-hidden="true" />
                      <span>{pkgT.tabAdd}</span>
                    </button>
                  )}
                </div>
              )}

              {/* State 4: Interactive List */}
              {!loading && !error && filteredPackages.length > 0 && (
                <div className="border border-zinc-800/80 rounded-xl overflow-hidden divide-y divide-zinc-800/60 bg-base-elevated/20">
                  {filteredPackages.map((pkg) => {
                    const updateInfo = updates[pkg.name];
                    const hasUpdate = Boolean(updateInfo?.latest && updateInfo.latest !== pkg.version.replace(/^[\^~>=<]/, ''));
                    const isBusy = runningAction?.includes(pkg.name);

                    return (
                      <div
                        key={pkg.name}
                        className="px-4 py-3 flex items-center justify-between hover:bg-zinc-800/30 transition-colors"
                      >
                        {/* Package Info */}
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="size-7 rounded-lg bg-zinc-800/80 border border-zinc-700/50 flex items-center justify-center text-zinc-400 flex-shrink-0">
                            <Package size={14} aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-zinc-100 truncate">{pkg.name}</span>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                  pkg.type === 'dev'
                                    ? 'bg-blue-950/60 text-blue-300 border border-blue-900/50'
                                    : 'bg-zinc-800 text-zinc-300 border border-zinc-700/60'
                                }`}
                              >
                                {pkg.type}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-zinc-500 font-mono mt-0.5">
                              <span>{pkg.version}</span>
                              {hasUpdate && (
                                <span className="text-amber-400 font-medium flex items-center gap-1">
                                  <span>→</span>
                                  <span>{updateInfo.latest}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* UniGetUI Actions */}
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {hasUpdate && (
                            <button
                              onClick={() => handleAction('update', pkg.name)}
                              disabled={isBusy}
                              className="h-7 px-2.5 rounded-lg text-xs font-medium bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1 transition-colors disabled:opacity-50"
                              title={pkgT.update}
                              aria-label={`${pkgT.update} ${pkg.name}`}
                            >
                              <ArrowUpCircle size={12} className={isBusy ? 'animate-spin' : ''} aria-hidden="true" />
                              <span>{pkgT.update}</span>
                            </button>
                          )}

                          <button
                            onClick={() => handleRunInTerminal('update', pkg.name)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                            title={pkgT.runInTerminal}
                            aria-label={`${pkgT.runInTerminal} for ${pkg.name}`}
                          >
                            <Terminal size={13} aria-hidden="true" />
                          </button>

                          <button
                            onClick={() => handleAction('uninstall', pkg.name)}
                            disabled={isBusy}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/30 transition-colors disabled:opacity-50"
                            title={pkgT.uninstall}
                            aria-label={`${pkgT.uninstall} ${pkg.name}`}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: UPDATES AVAILABLE */}
          {activeTab === 'updates' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs text-zinc-400">
                  {updateCount > 0 ? `${updateCount} package updates available` : pkgT.emptyUpdates}
                </div>

                {updateCount > 0 && (
                  <button
                    onClick={async () => {
                      for (const p of updateAvailablePackages) {
                        await handleAction('update', p.name);
                      }
                    }}
                    className="h-8 px-3 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 flex items-center gap-1.5 transition-colors"
                  >
                    <ArrowUpCircle size={13} aria-hidden="true" />
                    <span>{pkgT.updateAll}</span>
                  </button>
                )}
              </div>

              {updateCount === 0 ? (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-8 text-center">
                  <Check size={28} className="mx-auto text-emerald-400 mb-2" aria-hidden="true" />
                  <div className="text-sm font-medium text-zinc-300">{pkgT.emptyUpdates}</div>
                  <div className="text-xs text-zinc-500 mt-1">All dependencies in this project match the latest registry versions.</div>
                </div>
              ) : (
                <div className="border border-zinc-800/80 rounded-xl overflow-hidden divide-y divide-zinc-800/60 bg-base-elevated/20">
                  {updateAvailablePackages.map((pkg) => {
                    const updateInfo = updates[pkg.name];
                    const isBusy = runningAction?.includes(pkg.name);

                    return (
                      <div
                        key={pkg.name}
                        className="px-4 py-3 flex items-center justify-between hover:bg-zinc-800/30 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <div className="size-7 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-300 flex-shrink-0">
                            <ArrowUpCircle size={14} aria-hidden="true" />
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-zinc-100">{pkg.name}</div>
                            <div className="flex items-center gap-2 text-[11px] text-zinc-400 font-mono mt-0.5">
                              <span>{pkgT.current}: {pkg.version}</span>
                              <span className="text-amber-400 font-semibold">→ {pkgT.latest}: {updateInfo?.latest}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleAction('update', pkg.name)}
                            disabled={isBusy}
                            className="h-7 px-3 rounded-lg text-xs font-medium bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1 transition-colors disabled:opacity-50"
                          >
                            <ArrowUpCircle size={12} className={isBusy ? 'animate-spin' : ''} aria-hidden="true" />
                            <span>{pkgT.update}</span>
                          </button>
                          <button
                            onClick={() => handleRunInTerminal('update', pkg.name)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                            title={pkgT.runInTerminal}
                          >
                            <Terminal size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: ADD PACKAGE */}
          {activeTab === 'add' && (
            <div className="max-w-xl mx-auto py-4 space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                  <Plus size={16} aria-hidden="true" />
                  {pkgT.tabAdd}
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Install a new library or dependency using <span className="font-semibold text-zinc-300">{data?.manager || 'npm'}</span>.
                </p>
              </div>

              <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-5">
                {/* Package Name */}
                <div>
                  <label htmlFor="pkg-name-input" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Package Name
                  </label>
                  <input
                    id="pkg-name-input"
                    type="text"
                    value={newPkgName}
                    onChange={(e) => setNewPkgName(e.target.value)}
                    placeholder={pkgT.packageNamePlaceholder}
                    className="w-full h-9 px-3 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                </div>

                {/* Package Version */}
                <div>
                  <label htmlFor="pkg-version-input" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Version / Tag (Optional)
                  </label>
                  <input
                    id="pkg-version-input"
                    type="text"
                    value={newPkgVersion}
                    onChange={(e) => setNewPkgVersion(e.target.value)}
                    placeholder={pkgT.versionPlaceholder}
                    className="w-full h-9 px-3 text-xs bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                </div>

                {/* Dev Dependency Checkbox */}
                <div className="pt-1">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newPkgIsDev}
                      onChange={(e) => setNewPkgIsDev(e.target.checked)}
                      className="size-4 rounded border-zinc-700 bg-zinc-950 text-zinc-100 focus:ring-0"
                    />
                    <span className="text-xs text-zinc-300">{pkgT.devDependency}</span>
                  </label>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center gap-2 pt-2">
                  <button
                    onClick={() => handleAction('install', newPkgName.trim(), newPkgIsDev, newPkgVersion.trim() || undefined)}
                    disabled={!newPkgName.trim() || Boolean(runningAction)}
                    className="flex-1 h-9 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-zinc-200 text-zinc-900 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    {runningAction?.startsWith('install:') ? (
                      <>
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                        <span>Installing...</span>
                      </>
                    ) : (
                      <>
                        <Plus size={14} aria-hidden="true" />
                        <span>{pkgT.install}</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => handleRunInTerminal('install', newPkgName.trim(), newPkgIsDev, newPkgVersion.trim() || undefined)}
                    disabled={!newPkgName.trim()}
                    className="h-9 px-3 rounded-lg text-xs font-medium border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors flex items-center gap-1.5"
                    title={pkgT.runInTerminal}
                  >
                    <Terminal size={13} aria-hidden="true" />
                    <span>Terminal</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: AI OPTIMIZER (Live Dependency Audit & Drop-in Upgrades) */}
          {activeTab === 'optimizer' && (
            <div className="space-y-5">
              
              {/* Header Banner */}
              <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80">
                <div className="flex items-center gap-3">
                  <div className="size-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
                    <Sparkles size={16} aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-zinc-100">AI Dependency Optimizer & Code Health</h3>
                    <p className="text-[11px] text-zinc-400">
                      Detects dead dependencies, ghost packages, and drop-in high-performance C/Rust alternatives.
                    </p>
                  </div>
                </div>

                <button
                  onClick={runProjectAudit}
                  disabled={auditLoading}
                  className="h-8 px-3 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 flex items-center gap-1.5 transition-colors disabled:opacity-50 shadow-sm"
                >
                  <RefreshCw size={12} className={auditLoading ? 'animate-spin' : ''} aria-hidden="true" />
                  <span>{auditReport ? 'Re-run Audit' : pkgT.startAudit}</span>
                </button>
              </div>

              {/* State 1: Audit Loading */}
              {auditLoading && (
                <div className="py-12 text-center space-y-3">
                  <Loader2 size={24} className="mx-auto text-emerald-400 animate-spin" aria-hidden="true" />
                  <div className="text-xs text-zinc-300 font-medium">{pkgT.auditing}</div>
                  <div className="text-[11px] text-zinc-500">Scanning source files, import statements, and manifests...</div>
                </div>
              )}

              {/* State 2: Audit Report Ready */}
              {!auditLoading && auditReport && (
                <div className="space-y-5">
                  {/* Metric Counters Bento Grid */}
                  <div className="grid grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/40">
                      <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">Dead Packages</div>
                      <div className={`text-lg font-bold font-mono mt-1 ${auditReport.summary.deadCount > 0 ? 'text-rose-400' : 'text-zinc-300'}`}>
                        {auditReport.summary.deadCount}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/40">
                      <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">Ghost Packages</div>
                      <div className={`text-lg font-bold font-mono mt-1 ${auditReport.summary.ghostCount > 0 ? 'text-amber-400' : 'text-zinc-300'}`}>
                        {auditReport.summary.ghostCount}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/40">
                      <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">Drop-in Upgrades</div>
                      <div className={`text-lg font-bold font-mono mt-1 ${auditReport.summary.totalOptimizationsFound > 0 ? 'text-emerald-400' : 'text-zinc-300'}`}>
                        {auditReport.summary.totalOptimizationsFound}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-900/40">
                      <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">Potential Savings</div>
                      <div className="text-lg font-bold font-mono text-zinc-100 mt-1">
                        {auditReport.summary.potentialSizeSavingsKb > 0
                          ? `~${(auditReport.summary.potentialSizeSavingsKb / 1024).toFixed(1)} MB`
                          : '0 MB'}
                      </div>
                    </div>
                  </div>

                  {/* 1. Dead Dependencies Section */}
                  {auditReport.deadDependencies.length > 0 && (
                    <div className="rounded-xl border border-rose-950/60 bg-rose-950/10 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-rose-300 text-xs font-semibold">
                          <Trash2 size={14} aria-hidden="true" />
                          <span>{pkgT.deadPackagesTitle} ({auditReport.deadDependencies.length})</span>
                        </div>

                        <button
                          onClick={handleCleanDeadPackages}
                          disabled={cleaningDead}
                          className="h-7 px-3 rounded-lg text-xs font-medium bg-rose-900/40 hover:bg-rose-900/60 text-rose-200 border border-rose-800/60 transition-colors flex items-center gap-1.5"
                        >
                          <Trash2 size={12} aria-hidden="true" />
                          <span>{pkgT.removeDead}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {auditReport.deadDependencies.map((d) => (
                          <span
                            key={d.package}
                            className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-rose-950/40 text-rose-300 border border-rose-900/50"
                          >
                            {d.package}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 2. Ghost Dependencies Section */}
                  {auditReport.ghostDependencies.length > 0 && (
                    <div className="rounded-xl border border-amber-950/60 bg-amber-950/10 p-4 space-y-3">
                      <div className="text-amber-300 text-xs font-semibold flex items-center gap-2">
                        <AlertCircle size={14} aria-hidden="true" />
                        <span>{pkgT.ghostPackagesTitle} ({auditReport.ghostDependencies.length})</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {auditReport.ghostDependencies.map((g) => (
                          <span
                            key={g.package}
                            className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-amber-950/40 text-amber-300 border border-amber-900/50"
                            title={`Used in: ${g.files.join(', ')}`}
                          >
                            {g.package} ({g.occurrences}x)
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 3. Drop-in Optimization Recommendations */}
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-zinc-300 flex items-center gap-2">
                      <Zap size={14} className="text-emerald-400" aria-hidden="true" />
                      <span>{pkgT.recommendationsTitle}</span>
                    </div>

                    {auditReport.recommendations.length === 0 ? (
                      <div className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-6 text-center text-xs text-zinc-400">
                        <ShieldCheck size={24} className="mx-auto text-emerald-400 mb-1.5" aria-hidden="true" />
                        <div>{pkgT.noIssuesFound}</div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {auditReport.recommendations.map((rec) => (
                          <div
                            key={rec.heavyPackage}
                            className="p-4 rounded-xl border border-zinc-800/80 bg-zinc-900/40 space-y-3"
                          >
                            {/* Card Top: Names & Badges */}
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-zinc-200">{rec.heavyPackage}</span>
                                <ArrowRight size={13} className="text-zinc-500" aria-hidden="true" />
                                <span className="text-xs font-bold text-emerald-400">{rec.recommendedAlternative}</span>
                                <span className="text-[10px] px-2 py-0.5 rounded font-mono bg-emerald-950/60 text-emerald-300 border border-emerald-900/50">
                                  {rec.riskTier}
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleAskAgentToRefactor(rec)}
                                  className="h-7 px-2.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center gap-1.5 transition-colors"
                                  title={pkgT.askAgentRefactor}
                                >
                                  <Bot size={13} aria-hidden="true" />
                                  <span>{pkgT.askAgentRefactor}</span>
                                </button>

                                <button
                                  onClick={() => handleAction('install', rec.recommendedAlternative.split(' ')[0])}
                                  className="h-7 px-2.5 rounded-lg text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1.5 transition-colors"
                                >
                                  <Plus size={12} aria-hidden="true" />
                                  <span>{pkgT.applyAlternative}</span>
                                </button>
                              </div>
                            </div>

                            {/* Reason & Savings */}
                            <div className="text-xs text-zinc-400 leading-relaxed">
                              {rec.reason}
                            </div>
                            <div className="text-[11px] text-emerald-400/90 font-mono flex items-center gap-1.5">
                              <Check size={12} aria-hidden="true" />
                              <span>{rec.savings.summary}</span>
                            </div>

                            {/* Code Diff Preview */}
                            {rec.codeDiff && (
                              <div className="rounded-lg bg-zinc-950 border border-zinc-800/80 p-2.5 text-[11px] font-mono space-y-1">
                                {rec.codeDiff.original && (
                                  <div className="text-rose-400/90 bg-rose-950/20 px-2 py-0.5 rounded whitespace-pre">
                                    - {rec.codeDiff.original}
                                  </div>
                                )}
                                {rec.codeDiff.suggested && (
                                  <div className="text-emerald-400 bg-emerald-950/20 px-2 py-0.5 rounded whitespace-pre">
                                    + {rec.codeDiff.suggested}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 4. Transitive Abstentions Section */}
                  {auditReport.abstentions.length > 0 && (
                    <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/20 p-4 space-y-2 text-xs text-zinc-500">
                      <div className="font-semibold text-zinc-400 flex items-center gap-1.5">
                        <ShieldCheck size={14} className="text-zinc-400" aria-hidden="true" />
                        <span>Abstentions (Preserved by Gate Policies)</span>
                      </div>
                      {auditReport.abstentions.map((a) => (
                        <div key={a.package} className="text-[11px] pl-5">
                          • <span className="font-mono text-zinc-400">{a.package}</span>: {a.reason}
                        </div>
                      ))}
                    </div>
                  )}

                </div>
              )}

              {/* State 3: Not Audited Yet */}
              {!auditLoading && !auditReport && (
                <div className="max-w-md mx-auto py-12 text-center space-y-4">
                  <div className="size-12 rounded-2xl bg-zinc-800/80 border border-zinc-700/60 flex items-center justify-center text-zinc-200 mx-auto shadow-sm">
                    <Sparkles size={24} aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">Audit Codebase Dependencies</h3>
                    <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                      Scans your project's import statements and manifests to detect unused packages,
                      missing dependencies, and high-performance drop-in upgrades.
                    </p>
                  </div>
                  <button
                    onClick={runProjectAudit}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-900 transition-colors inline-flex items-center gap-1.5"
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{pkgT.startAudit}</span>
                  </button>
                </div>
              )}

            </div>
          )}

        </div>

        {/* Footer info bar */}
        <div className="flex items-center justify-between px-6 py-2.5 border-t border-zinc-800 bg-zinc-950 text-[11px] text-zinc-500">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <Layers size={11} aria-hidden="true" />
              {data?.ecosystem ? `${data.ecosystem.toUpperCase()} (${data.manager})` : 'Unknown Ecosystem'}
            </span>
            {data?.manifestFile && (
              <span className="text-zinc-600 truncate max-w-xs" title={data.manifestFile}>
                • {data.manifestFile.split(/[\\/]/).pop()}
              </span>
            )}
          </div>
          <div>
            <span>{data?.total ?? 0} packages tracked</span>
          </div>
        </div>

      </DialogContent>
    </Dialog>
  );
};
