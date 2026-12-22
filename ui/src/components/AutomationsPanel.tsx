import { useEffect, useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { triggerLabel, type Automation, type AutomationTrigger } from '../../../src/engine/automations.js';
import type { SubchatProfile } from '../../../src/types/subchat.js';
import { Button } from '@/components/ui/button.js';
import { Switch } from '@/components/ui/switch.js';
import { OptionSelect } from './OptionSelect.js';
import { FlowInput } from './FlowParts.js';
import { PageEmpty, PageGroup, PageRow, textareaClass } from './PageParts.js';

type Kind = AutomationTrigger['kind'];
const DEFAULT_AGENT = '__default';

const PRESETS: Array<{ id: string; tr: string; en: string; kind: Kind; prompt: [string, string] }> = [
  { id: 'deps', tr: 'Gece bağımlılık güncellemesi', en: 'Nightly dependency bump', kind: 'daily',
    prompt: ['Güncel olmayan bağımlılıkları güncelle, testleri çalıştır, geçmeyenleri geri al ve ne değiştiğini özetle.',
      'Update outdated dependencies, run the tests, roll back any that break them, and summarize what changed.'] },
  { id: 'review', tr: 'Yeni PR incelemesi', en: 'Review new pull requests', kind: 'pull-opened',
    prompt: ['Bu PR’ı incele: hataları, eksik testleri ve riskli değişiklikleri listele. Kod değiştirme.',
      'Review this pull request: list bugs, missing tests and risky changes. Do not change code.'] },
  { id: 'ci', tr: 'Düşen CI’ı düzelt', en: 'Fix failing CI', kind: 'ci-failed', prompt: ['', ''] },
];

function triggerFor(kind: Kind, time: string, weekdaysOnly: boolean, hours: number): AutomationTrigger {
  if (kind === 'daily') return { kind, time, weekdaysOnly };
  if (kind === 'interval') return { kind, hours };
  return { kind };
}

const scheduledKind = (kind: Kind) => kind === 'daily' || kind === 'interval';

export function AutomationsPanel({ cwd, profiles, tr }: { cwd: string; profiles: SubchatProfile[]; tr: boolean }) {
  const [list, setList] = useState<Automation[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [preset, setPreset] = useState('blank');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('daily');
  const [time, setTime] = useState('09:00');
  const [weekdaysOnly, setWeekdaysOnly] = useState(true);
  const [hours, setHours] = useState(6);
  const [prompt, setPrompt] = useState('');
  const [profileId, setProfileId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void window.warpApi.getAutomations().then((data: { automations: Automation[] }) => { if (active) setList(data.automations); });
    return () => { active = false; };
  }, []);

  const save = async (next: Automation[]) => setList(await window.warpApi.saveAutomations(next));
  const scheduled = scheduledKind(kind);
  const reset = () => { setAdding(false); setPreset('blank'); setName(''); setPrompt(''); setError(''); };
  const create = async () => {
    if (!name.trim() || (scheduled && !prompt.trim())) {
      setError(tr ? 'Bir ad ve (zamanlanmış işler için) ajanın ne yapacağını yaz.' : 'Give it a name and, for scheduled work, say what the agent should do.');
      return;
    }
    const automation: Automation = {
      id: 'auto-' + crypto.randomUUID(), name: name.trim(), cwd, prompt: prompt.trim(), profileId: profileId || undefined,
      trigger: triggerFor(kind, time, weekdaysOnly, hours), enabled: true, createdAt: Date.now(),
    };
    const saved: Automation[] = await window.warpApi.saveAutomations([...(list ?? []), automation]);
    if (!saved.some((item) => item.id === automation.id)) {
      setError(tr ? 'Otomasyon kaydedilemedi. Alanları kontrol et.' : 'The automation could not be saved. Check the fields.');
      return;
    }
    setList(saved);
    reset();
  };
  const applyPreset = (id: string) => {
    setPreset(id);
    const found = PRESETS.find((item) => item.id === id);
    if (!found) return;
    setName(tr ? found.tr : found.en);
    setKind(found.kind);
    setPrompt(found.prompt[tr ? 0 : 1]);
    if (found.kind === 'daily') { setTime('03:00'); setWeekdaysOnly(false); }
  };

  if (!list) return <PageEmpty>{tr ? 'Yükleniyor…' : 'Loading…'}</PageEmpty>;
  const here = list.filter((item) => item.cwd === cwd);

  return (
    <>
      <PageGroup
        title={tr ? 'Bu projede' : 'In this project'}
        hint={tr
          ? 'Uygulama açıkken çalışırlar. Her çalıştırma kendi worktree’sinde olur; dalına hiçbir şey kendiliğinden girmez, push edilmez.'
          : 'They run while the app is open. Each run gets its own worktree: nothing lands in your branch or gets pushed on its own.'}
        action={!adding && (
          <Button type="button" size="sm" variant="outline" disabled={!cwd} onClick={() => setAdding(true)}>
            <Plus size={13} />{tr ? 'Yeni' : 'New'}
          </Button>
        )}
      >
        {here.map((item) => (
          <PageRow key={item.id} label={item.name} hint={triggerLabel(item.trigger, tr)}>
            <Button type="button" size="sm" variant="ghost" onClick={() => void window.warpApi.runAutomationNow(item.id)}>
              <Play size={13} />{scheduledKind(item.trigger.kind) ? (tr ? 'Çalıştır' : 'Run') : (tr ? 'Kontrol et' : 'Check')}
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" title={tr ? 'Sil' : 'Delete'} aria-label={tr ? `${item.name} otomasyonunu sil` : `Delete ${item.name}`}
              onClick={() => void save(list.filter((a) => a.id !== item.id))}>
              <Trash2 size={13} />
            </Button>
            <Switch checked={item.enabled} aria-label={tr ? 'Açık' : 'On'}
              onCheckedChange={(checked) => void save(list.map((a) => (a.id === item.id ? { ...a, enabled: checked } : a)))} />
          </PageRow>
        ))}
        {!here.length && <PageEmpty>{cwd ? (tr ? 'Bu projede henüz otomasyon yok.' : 'No automations in this project yet.') : (tr ? 'Önce bir proje klasörü aç.' : 'Open a project folder first.')}</PageEmpty>}
      </PageGroup>

      {adding && (
        <form onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <PageGroup title={tr ? 'Yeni otomasyon' : 'New automation'}>
            <PageRow label={tr ? 'Şablon' : 'Template'} hint={tr ? 'Hazır bir işle başla, istersen değiştir.' : 'Start from a ready one and change it if you like.'} wide>
              <OptionSelect value={preset} onValueChange={applyPreset}
                items={[{ value: 'blank', label: tr ? 'Boş' : 'Blank' }, ...PRESETS.map((item) => ({ value: item.id, label: tr ? item.tr : item.en }))]} />
            </PageRow>
            <PageRow label={tr ? 'Ad' : 'Name'} wide>
              <FlowInput value={name} onChange={(event) => setName(event.target.value)} maxLength={80} aria-label={tr ? 'Ad' : 'Name'} />
            </PageRow>
            <PageRow label={tr ? 'Ne zaman' : 'When'} wide>
              <OptionSelect value={kind} onValueChange={(value) => setKind(value as Kind)} items={[
                { value: 'daily', label: tr ? 'Her gün belli saatte' : 'Daily at a time' },
                { value: 'interval', label: tr ? 'Birkaç saatte bir' : 'Every few hours' },
                { value: 'pull-opened', label: tr ? 'Yeni PR açılınca' : 'When a pull request opens' },
                { value: 'ci-failed', label: tr ? 'CI düşünce' : 'When CI fails' },
              ]} />
            </PageRow>
            {kind === 'daily' && (
              <>
                <PageRow label={tr ? 'Saat' : 'Time'} wide>
                  <FlowInput type="time" value={time} onChange={(event) => setTime(event.target.value)} aria-label={tr ? 'Saat' : 'Time'} />
                </PageRow>
                <PageRow label={tr ? 'Yalnız hafta içi' : 'Weekdays only'}>
                  <Switch checked={weekdaysOnly} onCheckedChange={setWeekdaysOnly} aria-label={tr ? 'Yalnız hafta içi' : 'Weekdays only'} />
                </PageRow>
              </>
            )}
            {kind === 'interval' && (
              <PageRow label={tr ? 'Kaç saatte bir' : 'Every how many hours'} wide>
                <FlowInput type="number" min={1} max={168} value={hours} aria-label={tr ? 'Saat' : 'Hours'}
                  onChange={(event) => setHours(Math.max(1, Math.min(168, Number(event.target.value) || 1)))} />
              </PageRow>
            )}
            {!scheduled && (
              <PageRow label={tr ? 'Nasıl çalışır' : 'How it works'}
                hint={tr ? 'Beş dakikada bir GitHub’a bakar. İlk bakışta var olanları atlar, sonra gelen her yeni PR veya düşen CI için bir kez çalışır.'
                  : 'It looks at GitHub every five minutes. What already exists is skipped; it runs once for each new pull request or failed CI after that.'} />
            )}
            <PageRow label={tr ? 'Ajan' : 'Agent'} wide>
              <OptionSelect value={profileId || DEFAULT_AGENT} onValueChange={(value) => setProfileId(value === DEFAULT_AGENT ? '' : value)}
                items={[{ value: DEFAULT_AGENT, label: tr ? 'Varsayılan ajan' : 'Default agent' }, ...profiles.map((profile) => ({ value: profile.id, label: profile.name }))]} />
            </PageRow>
            <PageRow stacked label={scheduled ? (tr ? 'Ajan ne yapsın?' : 'What should the agent do?') : (tr ? 'Ek talimat' : 'Extra instructions')}
              hint={scheduled ? undefined : (tr ? 'İsteğe bağlı. PR veya CI bilgisi kendiliğinden eklenir.' : 'Optional. The pull request or CI details are added for you.')}>
              <textarea className={textareaClass + ' h-24 resize-y'} value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={4000}
                aria-label={tr ? 'Talimat' : 'Instructions'} />
            </PageRow>
          </PageGroup>
          {error && <p role="alert" className="-mt-4 mb-4 text-[12px] text-red-400">{error}</p>}
          <div className="-mt-3 mb-7 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={reset}>{tr ? 'Vazgeç' : 'Cancel'}</Button>
            <Button type="submit" size="sm">{tr ? 'Kaydet' : 'Save'}</Button>
          </div>
        </form>
      )}
    </>
  );
}
