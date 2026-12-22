import React, { useState, useEffect, useCallback } from 'react';
import {
  Server,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Globe,
  Key,
  X,
  Radio,
  Check,
  Cpu,
  Zap,
} from 'lucide-react';
import { useI18n } from '../i18n/index.js';

export interface CustomEndpoint {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  enabled: boolean;
  models?: string[];
  lastSyncedAt?: number;
}

interface CustomEndpointsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEndpointsUpdated?: () => void;
}

const MONO = "font-['Geist_Mono_Variable',ui-monospace,monospace]";

export const CustomEndpointsModal: React.FC<CustomEndpointsModalProps> = ({
  isOpen,
  onClose,
  onEndpointsUpdated,
}) => {
  const { lang } = useI18n();
  const isTr = lang === 'tr';
  const api = (window as any).warpApi || (window as any).api;

  const [endpoints, setEndpoints] = useState<CustomEndpoint[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);

  // Form states
  const [name, setName] = useState<string>('');
  const [baseUrl, setBaseUrl] = useState<string>('http://localhost:11434/v1');
  const [apiKey, setApiKey] = useState<string>('');
  const [testResult, setTestResult] = useState<{
    tested: boolean;
    ok: boolean;
    models: any[];
    error?: string;
    durationMs?: number;
  } | null>(null);
  const [testing, setTesting] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  const loadEndpoints = useCallback(async () => {
    if (!api?.listEndpoints) return;
    setLoading(true);
    try {
      const list = await api.listEndpoints();
      setEndpoints(Array.isArray(list) ? list : []);
      const cfg = await api.getConfig?.();
      if (cfg?.activeEndpointId) {
        setActiveId(cfg.activeEndpointId);
      } else if (list && list.length > 0) {
        setActiveId(list[0].id);
      }
    } catch (err) {
      console.error('Failed to load custom endpoints:', err);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (isOpen) {
      void loadEndpoints();
      setShowAddForm(false);
      setTestResult(null);
    }
  }, [isOpen, loadEndpoints]);

  // Handle ESC key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleTestConnection = async () => {
    if (!baseUrl.trim() || !api?.testEndpoint) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testEndpoint({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
      });
      setTestResult({
        tested: true,
        ok: res.ok,
        models: res.models || [],
        error: res.error,
        durationMs: res.durationMs,
      });
    } catch (err: any) {
      setTestResult({
        tested: true,
        ok: false,
        models: [],
        error: err?.message || String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !baseUrl.trim() || !api?.saveEndpoint) return;
    setSaving(true);
    try {
      const modelsList = testResult?.ok && testResult.models.length > 0
        ? testResult.models.map((m: any) => m.id)
        : [];

      const newEndpoint: CustomEndpoint = {
        id: `ep-${Date.now()}`,
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        enabled: true,
        models: modelsList,
        lastSyncedAt: Date.now(),
      };

      await api.saveEndpoint(newEndpoint);
      await loadEndpoints();
      // Trigger model refresh in app
      await api.getAgentModels?.(true);
      onEndpointsUpdated?.();
      setShowAddForm(false);
      setName('');
      setBaseUrl('http://localhost:11434/v1');
      setApiKey('');
      setTestResult(null);
    } catch (err) {
      console.error('Failed to save endpoint:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEndpoint = async (id: string) => {
    if (!api?.deleteEndpoint) return;
    try {
      await api.deleteEndpoint(id);
      await loadEndpoints();
      await api.getAgentModels?.(true);
      onEndpointsUpdated?.();
    } catch (err) {
      console.error('Failed to delete endpoint:', err);
    }
  };

  const handleSetActive = async (id: string) => {
    if (!api?.setActiveEndpoint) return;
    try {
      await api.setActiveEndpoint(id);
      setActiveId(id);
      await api.getAgentModels?.(true);
      onEndpointsUpdated?.();
    } catch (err) {
      console.error('Failed to set active endpoint:', err);
    }
  };

  const handleSyncEndpoint = async (ep: CustomEndpoint) => {
    if (!api?.testEndpoint || !api?.saveEndpoint) return;
    try {
      const res = await api.testEndpoint({ baseUrl: ep.baseUrl, apiKey: ep.apiKey });
      if (res.ok && Array.isArray(res.models)) {
        await api.saveEndpoint({
          ...ep,
          models: res.models.map((m: any) => m.id),
          lastSyncedAt: Date.now(),
        });
        await loadEndpoints();
        await api.getAgentModels?.(true);
        onEndpointsUpdated?.();
      }
    } catch (err) {
      console.error('Sync failed:', err);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div
        className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-base-elevated border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Server size={18} aria-hidden="true" />
            </div>
            <div>
              <h2 id="modal-title" className="text-base font-semibold text-zinc-100">
                {isTr ? 'OpenAI-Uyumlu Endpointler' : 'OpenAI-Compatible Endpoints'}
              </h2>
              <p className="text-xs text-zinc-400">
                {isTr
                  ? 'Yerel veya uzak LLM sunucularınızı (Ollama, LM Studio, vLLM) bağlayın'
                  : 'Connect local or remote LLM servers (Ollama, LM Studio, vLLM)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
            aria-label={isTr ? 'Kapat' : 'Close'}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Quick presets / tips */}
          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-start gap-3">
            <Cpu size={16} className="text-zinc-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-zinc-400 leading-relaxed">
              <span className="font-semibold text-zinc-300">
                {isTr ? 'Popüler Yerel URL’ler: ' : 'Popular Local URLs: '}
              </span>
              <span className={MONO}>Ollama: http://localhost:11434/v1</span> ·{' '}
              <span className={MONO}>LM Studio: http://localhost:1234/v1</span> ·{' '}
              <span className={MONO}>vLLM: http://localhost:8000/v1</span>
            </div>
          </div>

          {/* Endpoints List */}
          {loading ? (
            /* 1. Loading State */
            <div className="space-y-3 py-6">
              <div className="h-16 rounded-xl bg-white/[0.03] animate-pulse" />
              <div className="h-16 rounded-xl bg-white/[0.03] animate-pulse" />
            </div>
          ) : endpoints.length === 0 && !showAddForm ? (
            /* 2. Empty State */
            <div className="py-12 flex flex-col items-center justify-center text-center px-4 rounded-xl border border-dashed border-white/10 bg-white/[0.01]">
              <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-zinc-400 mb-3">
                <Server size={22} aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-zinc-200">
                {isTr ? 'Henüz Bir Endpoint Bağlanmadı' : 'No Custom Endpoints Connected'}
              </h3>
              <p className="text-xs text-zinc-400 max-w-md mt-1 mb-5">
                {isTr
                  ? 'Kendi bilgisayarınızda çalışan Ollama veya LM Studio modellerinizi Vulgr’a bağlayıp ajan olarak kullanabilirsiniz.'
                  : 'Connect your local Ollama or LM Studio models and use them as full coding agents in Vulgr.'}
              </p>
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-950/40 transition-colors"
              >
                <Plus size={14} aria-hidden="true" />
                {isTr ? 'Yeni Endpoint Ekle' : 'Add New Endpoint'}
              </button>
            </div>
          ) : (
            /* Interactive State: List of configured endpoints */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  {isTr ? 'Kayıtlı Endpointler' : 'Registered Endpoints'} ({endpoints.length})
                </span>
                {!showAddForm && (
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-medium transition-colors"
                  >
                    <Plus size={13} aria-hidden="true" />
                    {isTr ? 'Endpoint Ekle' : 'Add Endpoint'}
                  </button>
                )}
              </div>

              {endpoints.map((ep) => {
                const isActive = activeId === ep.id;
                const modelCount = ep.models?.length ?? 0;
                return (
                  <div
                    key={ep.id}
                    className={`p-4 rounded-xl border transition-all ${
                      isActive
                        ? 'bg-emerald-500/[0.04] border-emerald-500/30'
                        : 'bg-white/[0.02] border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleSetActive(ep.id)}
                          className={`w-5 h-5 rounded-full flex items-center justify-center border transition-colors ${
                            isActive
                              ? 'bg-emerald-500 border-emerald-500 text-black'
                              : 'border-white/20 hover:border-white/40'
                          }`}
                          title={isTr ? 'Aktif endpoint yap' : 'Set as active endpoint'}
                        >
                          {isActive && <Check size={12} strokeWidth={3} />}
                        </button>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-zinc-100 truncate">
                              {ep.name}
                            </span>
                            {isActive && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                {isTr ? 'Aktif' : 'Active'}
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/[0.06] text-zinc-400">
                              {modelCount} {isTr ? 'model' : 'models'}
                            </span>
                          </div>
                          <div className={`text-xs text-zinc-500 truncate ${MONO} mt-0.5`}>
                            {ep.baseUrl}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSyncEndpoint(ep)}
                          className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
                          title={isTr ? 'Modelleri Yeniden Tara' : 'Re-sync models'}
                          aria-label={isTr ? 'Modelleri Tara' : 'Sync Models'}
                        >
                          <RefreshCw size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEndpoint(ep.id)}
                          className="p-2 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          title={isTr ? 'Endpointi Kaldır' : 'Delete endpoint'}
                          aria-label={isTr ? 'Sil' : 'Delete'}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Preview models if cached */}
                    {ep.models && ep.models.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-white/[0.04] flex flex-wrap gap-1.5">
                        {ep.models.slice(0, 6).map((mId) => (
                          <span
                            key={mId}
                            className={`px-2 py-0.5 rounded text-[10.5px] bg-white/[0.04] text-zinc-300 ${MONO}`}
                          >
                            {mId}
                          </span>
                        ))}
                        {ep.models.length > 6 && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] text-zinc-500">
                            +{ep.models.length - 6} {isTr ? 'diğer' : 'more'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Add / Edit Form */}
          {showAddForm && (
            <form
              onSubmit={handleSaveEndpoint}
              className="p-5 rounded-2xl border border-white/10 bg-white/[0.03] space-y-4 animate-slide-in-up"
            >
              <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
                <span className="text-xs font-semibold text-zinc-200">
                  {isTr ? 'Yeni OpenAI-Uyumlu Endpoint Ekle' : 'Add New OpenAI-Compatible Endpoint'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="text-xs text-zinc-500 hover:text-zinc-300"
                >
                  {isTr ? 'Vazgeç' : 'Cancel'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  {isTr ? 'Endpoint Adı' : 'Endpoint Name'}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isTr ? 'Örn: Ollama Local, LM Studio, vLLM Server' : 'e.g. Ollama Local, LM Studio, vLLM Server'}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500/60 transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  {isTr ? 'Base URL (API Adresi)' : 'Base URL'}
                </label>
                <div className="relative">
                  <Globe size={14} className="absolute left-3 top-2.5 text-zinc-500" aria-hidden="true" />
                  <input
                    type="text"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="http://localhost:11434/v1"
                    required
                    className={`w-full pl-9 pr-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500/60 transition-colors ${MONO}`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  {isTr ? 'API Key (İsteğe Bağlı)' : 'API Key (Optional)'}
                </label>
                <div className="relative">
                  <Key size={14} className="absolute left-3 top-2.5 text-zinc-500" aria-hidden="true" />
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={isTr ? 'Yerel modeller için boş bırakılabilir' : 'Leave empty for local models'}
                    className={`w-full pl-9 pr-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500/60 transition-colors ${MONO}`}
                  />
                </div>
              </div>

              {/* Test Connection Button & Result */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testing || !baseUrl.trim()}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-medium transition-colors disabled:opacity-40"
                >
                  <RefreshCw size={13} className={testing ? 'animate-spin text-emerald-400' : ''} aria-hidden="true" />
                  {testing
                    ? (isTr ? 'Bağlantı Test Ediliyor...' : 'Testing Connection...')
                    : (isTr ? 'Bağlantıyı Test Et ve Modelleri Çek' : 'Test Connection & Fetch Models')}
                </button>

                {/* 3. Error state / Success feedback */}
                {testResult?.tested && (
                  <div
                    className={`mt-3 p-3 rounded-xl border text-xs leading-relaxed ${
                      testResult.ok
                        ? 'bg-emerald-500/[0.08] border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/[0.08] border-rose-500/30 text-rose-300'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {testResult.ok ? (
                        <CheckCircle2 size={16} className="text-emerald-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertCircle size={16} className="text-rose-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div>
                        {testResult.ok ? (
                          <div>
                            <span className="font-semibold">
                              {isTr
                                ? `Bağlantı başarılı! (${testResult.models.length} model bulundu)`
                                : `Connection successful! (${testResult.models.length} models found)`}
                            </span>
                            {testResult.durationMs && (
                              <span className="text-zinc-500 ml-1.5">({testResult.durationMs}ms)</span>
                            )}
                            <div className="mt-2 flex flex-wrap gap-1">
                              {testResult.models.slice(0, 5).map((m: any) => (
                                <span
                                  key={m.id}
                                  className={`px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-200 ${MONO}`}
                                >
                                  {m.id}
                                </span>
                              ))}
                              {testResult.models.length > 5 && (
                                <span className="text-[10px] text-emerald-400">
                                  +{testResult.models.length - 5} {isTr ? 'daha' : 'more'}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <span className="font-semibold">
                              {isTr ? 'Bağlantı Başarısız: ' : 'Connection Failed: '}
                            </span>
                            <span>{testResult.error}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors"
                >
                  {isTr ? 'İptal' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={saving || !name.trim() || !baseUrl.trim()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-950/40 transition-colors disabled:opacity-40"
                >
                  {saving
                    ? (isTr ? 'Kaydediliyor...' : 'Saving...')
                    : (isTr ? 'Endpointi Kaydet' : 'Save Endpoint')}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/[0.08] bg-black/20 flex items-center justify-between text-xs text-zinc-500">
          <span>
            {isTr
              ? 'Model listesi otomatik olarak ajan menüsüne aktarılır.'
              : 'Discovered models are automatically populated into the agent selector.'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-medium transition-colors"
          >
            {isTr ? 'Tamam' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
};
