import { useEffect, useId, useState } from 'react';
import { Bot, Pencil, Plus, Trash2 } from 'lucide-react';
import { SUBCHAT_AGENTS, subchatEfforts, type SubchatAgent, type SubchatModelSettings, type SubchatProfile } from '../../../src/types/subchat.js';
import { Button } from './ui/button.js';
import { useI18n } from '../i18n/index.js';

const blank = (): SubchatProfile => ({ id: '', name: '', role: '', agent: 'claude', model: 'default' });
const field = 'w-full rounded-md border border-fg/15 bg-base-inset px-2.5 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-ring';

type Models = Record<string, Array<{ id: string; label: string }>>;

function ModelFields({ settings, models, tr, automatic, onChange }: {
  settings: SubchatModelSettings | null;
  models: Models;
  tr: boolean;
  automatic?: boolean;
  onChange: (value: SubchatModelSettings | null) => void;
}) {
  const modelList = useId();
  const efforts = settings ? subchatEfforts(settings.agent) : [];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-xs text-fg/70">
        {tr ? 'Sağlayıcı' : 'Provider'}
        <select className={field} value={settings?.agent ?? ''} onChange={(event) => {
          const agent = event.target.value as SubchatAgent | '';
          onChange(agent ? { agent, model: 'default' } : null);
        }}>
          {automatic && <option value="">{tr ? 'Otomatik ajan seç' : 'Choose agent automatically'}</option>}
          {Object.entries(SUBCHAT_AGENTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      {settings && (
        <>
          <label className="grid gap-1 text-xs text-fg/70">
            {tr ? 'Model' : 'Model'}
            <input className={field} list={modelList} maxLength={200} value={settings.model} onChange={(event) => onChange({ ...settings, model: event.target.value })} />
            <datalist id={modelList}>
              <option value="default" />
              {models[settings.agent]?.filter((model) => model.id !== 'default').map((model) =>
                <option key={model.id} value={model.id}>{model.label}</option>,
              )}
            </datalist>
          </label>
          {efforts.length > 0 && (
            <label className="grid gap-1 text-xs text-fg/70">
              {tr ? 'Akıl yürütme eforu' : 'Reasoning effort'}
              <select className={field} value={settings.effort ?? ''} onChange={(event) => onChange({
                ...settings, effort: efforts.find((effort) => effort === event.target.value),
              })}>
                <option value="">{tr ? 'Sağlayıcı varsayılanı' : 'Provider default'}</option>
                {efforts.map((effort) => <option key={effort} value={effort}>{effort}</option>)}
              </select>
            </label>
          )}
          {settings.agent === 'agy' && <p className="text-xs text-fg/55 sm:col-span-2">
            {tr ? 'AGY’de efor seviyesini model seçimi belirler.' : 'In AGY, the selected model determines the effort level.'}
          </p>}
        </>
      )}
    </div>
  );
}

export function SubchatProfiles({ profiles, onChange, defaults, onDefaultsChange }: {
  profiles: SubchatProfile[];
  onChange: (profiles: SubchatProfile[]) => void;
  defaults: SubchatModelSettings | null;
  onDefaultsChange: (value: SubchatModelSettings | null) => void;
}) {
  const { lang } = useI18n();
  const tr = lang === 'tr';
  const [draft, setDraft] = useState<SubchatProfile | null>(null);
  const [models, setModels] = useState<Models>({});

  useEffect(() => {
    window.warpApi?.getAgentModels?.().then(setModels).catch(() => {});
  }, []);

  return (
    <div className="space-y-3 px-4 py-3">
      <div className="space-y-2 rounded-lg border border-fg/10 p-3">
        <h4 className="text-sm font-medium text-fg">{tr ? 'Varsayılan Subchat ajanı' : 'Default Subchat agent'}</h4>
        <p className="text-xs text-fg/55">{tr ? 'CI/CD, Issue ve yeni Subchat için profil seçilmediğinde kullanılır.' : 'Used for CI/CD, issues and new Subchats when no profile is selected.'}</p>
        <ModelFields settings={defaults} models={models} tr={tr} automatic onChange={onDefaultsChange} />
      </div>
      {profiles.map((profile) => (
        <div key={profile.id} className="flex items-center gap-3 rounded-lg border border-fg/10 bg-base-inset px-3 py-2">
          <Bot size={16} className="shrink-0 text-fg/55" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-fg">{profile.name}</div>
            <div className="truncate text-xs text-fg/55">{[SUBCHAT_AGENTS[profile.agent], profile.model, profile.effort, profile.role].filter(Boolean).join(' · ')}</div>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={tr ? 'Ajanı düzenle' : 'Edit agent'} onClick={() => setDraft(profile)}>
            <Pencil size={14} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={tr ? 'Ajanı kaldır' : 'Remove agent'} onClick={() => {
            onChange(profiles.filter((item) => item.id !== profile.id));
            if (draft?.id === profile.id) setDraft(null);
          }}>
            <Trash2 size={14} />
          </Button>
        </div>
      ))}
      {draft ? (
        <form
          className="grid gap-3 rounded-lg border border-fg/10 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim() || !draft.role.trim()) return;
            const profile = { ...draft, id: draft.id || crypto.randomUUID(), name: draft.name.trim(),
              role: draft.role.trim(), model: draft.model.trim() || 'default' };
            onChange(draft.id ? profiles.map((item) => item.id === profile.id ? profile : item) : [...profiles, profile]);
            setDraft(null);
          }}
        >
          <label className="grid gap-1 text-xs text-fg/70">
            {tr ? 'Ajan adı' : 'Agent name'}
            <input className={field} maxLength={64} required value={draft.name} placeholder={tr ? 'Örn. CI Uzmanı' : 'e.g. CI Specialist'} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <ModelFields settings={draft} models={models} tr={tr} onChange={(next) => {
            if (next) setDraft({ ...draft, ...next, effort: next.effort });
          }} />
          <label className="grid gap-1 text-xs text-fg/70">
            {tr ? 'Rol ve talimatlar' : 'Role and instructions'}
            <textarea className={field + ' resize-y'} rows={3} maxLength={1600} required value={draft.role}
              placeholder={tr ? 'Örn. Kırılan testin nedenini bul ve ilgili testi çalıştır.' : 'e.g. Find the root cause of failing tests and verify the fix.'}
              onChange={(event) => setDraft({ ...draft, role: event.target.value })} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)}>{tr ? 'Vazgeç' : 'Cancel'}</Button>
            <Button type="submit" size="sm" disabled={!draft.name.trim() || !draft.role.trim()}>{tr ? 'Kaydet' : 'Save'}</Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setDraft(blank())}><Plus size={14} />{tr ? 'Ajan oluştur' : 'Create agent'}</Button>
      )}
    </div>
  );
}
