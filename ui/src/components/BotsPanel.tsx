import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Link2, Plus, Trash2, Unlink } from 'lucide-react';
import type { BotHook, BotProvider } from '../../../src/engine/botInbox.js';
import { Button } from '@/components/ui/button.js';
import { OptionSelect } from './OptionSelect.js';
import { FlowInput } from './FlowParts.js';
import { CopyField, PageEmpty, PageGroup, PageRow } from './PageParts.js';
import { subchatError } from './subchatCopy.js';

const NAMES: Record<BotProvider, string> = { github: 'GitHub', linear: 'Linear', slack: 'Slack' };

function steps(provider: BotProvider, tr: boolean): string[] {
  if (provider === 'github') {
    return tr ? [
      'Depoda Settings → Webhooks → Add webhook.',
      'Payload URL olarak aşağıdaki adresi, Content type olarak application/json seç; Secret olarak aşağıdaki gizli anahtarı yapıştır.',
      '"Let me select individual events" ile Issue comments ve Issues olaylarını seç.',
      'Bir issue ya da PR yorumunda @vulgr yaz (yazma yetkisi olanlar) veya issue’ya "vulgr" etiketini ekle.',
    ] : [
      'In the repository, open Settings → Webhooks → Add webhook.',
      'Use the URL below as Payload URL, application/json as Content type, and paste the secret below as Secret.',
      'Choose "Let me select individual events": Issue comments and Issues.',
      'Write @vulgr in an issue or PR comment (people with write access), or add the "vulgr" label to an issue.',
    ];
  }
  if (provider === 'linear') {
    return tr ? [
      'Linear’da Settings → API → Webhooks → New webhook.',
      'URL olarak aşağıdaki adresi yapıştır; Issues ve Comments olaylarını seç.',
      'Linear’ın gösterdiği signing secret’ı aşağıya yapıştır.',
      'Bir yorumda @vulgr yaz ya da işe "vulgr" etiketini ekle.',
    ] : [
      'In Linear, open Settings → API → Webhooks → New webhook.',
      'Paste the URL below; choose the Issues and Comments events.',
      'Paste the signing secret Linear shows below.',
      'Write @vulgr in a comment, or add the "vulgr" label to an issue.',
    ];
  }
  return tr ? [
    'api.slack.com/apps adresinde yeni bir uygulama oluştur ve Slash Commands’ta /vulgr komutunu ekle.',
    'Request URL olarak aşağıdaki adresi yapıştır, uygulamayı çalışma alanına kur.',
    'Basic Information’daki Signing Secret’ı aşağıya yapıştır.',
    'Slack’te /vulgr <yapılacak iş> yaz; ajan bitince cevap aynı yere gelir (30 dakika içinde).',
  ] : [
    'Create an app at api.slack.com/apps and add a /vulgr command under Slash Commands.',
    'Paste the URL below as Request URL and install the app to your workspace.',
    'Paste the Signing Secret from Basic Information below.',
    'Type /vulgr <task> in Slack; the answer comes back there when the agent is done (within 30 minutes).',
  ];
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;

function HookRow({ hook, linkedTo, cwd, secret, tr, onChange }: {
  hook: BotHook; linkedTo?: string; cwd: string; secret?: string; tr: boolean; onChange: () => void;
}) {
  const [open, setOpen] = useState(!!secret || !hook.ready);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const act = (work: () => Promise<unknown>) => void work().then(() => { setError(''); onChange(); }, (err) => setError(subchatError(err, tr)));
  const status = !hook.ready
    ? (tr ? 'Kurulumu bitir: gizli anahtar bekleniyor' : 'Finish setup: waiting for the secret')
    : !linkedTo ? (tr ? 'Bir projeye bağlanana kadar işler sırada bekler' : 'Tasks wait until it is linked to a project')
      : linkedTo === cwd ? (tr ? 'Bu projede çalışır' : 'Runs in this project')
        : (tr ? `${baseName(linkedTo)} projesinde çalışır` : `Runs in ${baseName(linkedTo)}`);

  return (
    <div>
      <PageRow
        label={
          <button type="button" className="flex items-center gap-1.5 text-left hover:text-white" aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronRight size={12} className={`text-zinc-500 transition-transform ${open ? 'rotate-90' : ''}`} />
            {NAMES[hook.provider]} · {hook.name}
          </button>
        }
        hint={<span className={hook.ready && linkedTo ? '' : 'text-amber-400/90'}>{status}</span>}
      >
        {linkedTo === cwd
          ? <Button type="button" size="sm" variant="ghost" onClick={() => act(() => window.warpApi.linkBotHook(hook.id, null))}><Unlink size={13} />{tr ? 'Ayır' : 'Unlink'}</Button>
          : <Button type="button" size="sm" variant="ghost" disabled={!cwd} onClick={() => act(() => window.warpApi.linkBotHook(hook.id, cwd))}><Link2 size={13} />{tr ? 'Bu projeye bağla' : 'Use here'}</Button>}
        <Button type="button" size="icon-sm" variant="ghost" title={tr ? 'Sil' : 'Delete'} aria-label={tr ? 'Bağlantıyı sil' : 'Delete connection'}
          onClick={() => act(() => window.warpApi.deleteBotHook(hook.id))}><Trash2 size={13} /></Button>
      </PageRow>
      {open && (
        <div className="space-y-3 pb-4 pl-[18px]">
          <ol className="list-decimal space-y-1 pl-4 text-[12px] leading-relaxed text-zinc-400">
            {steps(hook.provider, tr).map((step) => <li key={step}>{step}</li>)}
          </ol>
          <div className="space-y-1">
            <p className="text-[11.5px] text-zinc-500">{tr ? 'Adres' : 'URL'}</p>
            <CopyField value={hook.url} label={tr ? 'Adresi kopyala' : 'Copy URL'} />
          </div>
          {secret && (
            <div className="space-y-1">
              <p className="text-[11.5px] text-zinc-500">{tr ? 'Gizli anahtar (yalnız şimdi gösterilir)' : 'Secret (shown only now)'}</p>
              <CopyField value={secret} label={tr ? 'Gizli anahtarı kopyala' : 'Copy secret'} />
            </div>
          )}
          {hook.provider !== 'github' && !hook.ready && (
            <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); act(() => window.warpApi.setBotSecret(hook.id, value.trim())); }}>
              <FlowInput type="password" autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)}
                placeholder="Signing secret" aria-label="Signing secret" />
              <Button type="submit" size="sm" disabled={!value.trim()}>{tr ? 'Kaydet' : 'Save'}</Button>
            </form>
          )}
          {error && <p role="alert" className="text-[12px] text-red-400">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** Shown in place of a feature that needs Pro or a server that has it. */
export function Unavailable({ title, hint, tr, onOpenPlan }: { title: string; hint: string; tr: boolean; onOpenPlan?: () => void }) {
  return (
    <PageRow label={title} hint={hint}>
      {onOpenPlan && <Button type="button" size="sm" variant="outline" onClick={onOpenPlan}>{tr ? 'Planı gör' : 'See plans'}</Button>}
    </PageRow>
  );
}

/** Where tasks come in from (GitHub, Linear, Slack), as a Settings section. */
export function BotsPanel({ cwd, tr, onOpenPlan }: { cwd: string; tr: boolean; onOpenPlan?: () => void }) {
  const [data, setData] = useState<{ hooks: BotHook[]; allowed: boolean; projects: Record<string, string> } | null>(null);
  const [error, setError] = useState('');
  const [provider, setProvider] = useState<BotProvider>('github');
  const [secrets, setSecrets] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    void window.warpApi.getBots().then((next: typeof data) => { setData(next); setError(''); }, (err: unknown) => setError(subchatError(err, tr)));
  }, [tr]);
  useEffect(load, [load]);

  const create = async () => {
    try {
      const { hook, secret } = await window.warpApi.createBotHook(provider, baseName(cwd) || NAMES[provider]);
      if (secret) setSecrets((all) => ({ ...all, [hook.id]: secret }));
      if (cwd) await window.warpApi.linkBotHook(hook.id, cwd);
      load();
    } catch (err) {
      setError(subchatError(err, tr));
    }
  };

  const hint = tr
    ? 'Biri @vulgr yazınca iş sync sunucusunda sıraya girer. Bu bilgisayardaki uygulama açıkken alır, bağlı projede ayrı bir worktree’de ajana yaptırır; sonuç ilk botunun sohbetinde görünür. Depo kodu ve anahtarlar sunucuya gitmez.'
    : 'When someone writes @vulgr, the task waits on the sync server. The app on this computer picks it up while open and has an agent do it in its own worktree of the linked project; the result shows in your first bot’s chat. No repository code or keys go to the server.';

  if (error && !data) {
    return (
      <PageGroup title={tr ? 'Bağlantılar' : 'Connections'} hint={hint}>
        <Unavailable tr={tr} title={tr ? 'Şu an kullanılamıyor' : 'Not available right now'} hint={error} />
      </PageGroup>
    );
  }
  if (!data) return <PageEmpty>{tr ? 'Yükleniyor…' : 'Loading…'}</PageEmpty>;
  if (!data.allowed) {
    return (
      <PageGroup title={tr ? 'Bağlantılar' : 'Connections'} hint={hint}>
        <Unavailable tr={tr} onOpenPlan={onOpenPlan} title={tr ? 'Vulgr Pro ile gelir' : 'Comes with Vulgr Pro'}
          hint={tr ? 'Bağlantılar Vulgr’ın sunucusunda çalışır; Pro veya Team planıyla açılır.' : 'Connections run on Vulgr’s server and come with a Pro or Team plan.'} />
      </PageGroup>
    );
  }

  return (
    <>
      <PageGroup title={tr ? 'Bağlantılar' : 'Connections'} hint={hint}>
        {data.hooks.map((hook) => (
          <HookRow key={hook.id} hook={hook} linkedTo={data.projects[hook.id]} cwd={cwd} secret={secrets[hook.id]} tr={tr} onChange={load} />
        ))}
        {!data.hooks.length && <PageEmpty>{tr ? 'Henüz bağlantı yok.' : 'No connections yet.'}</PageEmpty>}
      </PageGroup>
      <PageGroup title={tr ? 'Bağlantı ekle' : 'Add a connection'}>
        <PageRow label={tr ? 'Nereden' : 'From'} hint={tr ? 'Gelen işler bu projede yapılır; ekleyince kurulum adımları açılır.' : 'Tasks from it run in this project; its setup steps open once added.'}>
          <div className="w-[140px]">
            <OptionSelect value={provider} onValueChange={(value) => setProvider(value as BotProvider)}
              items={[{ value: 'github', label: 'GitHub' }, { value: 'linear', label: 'Linear' }, { value: 'slack', label: 'Slack' }]} />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void create()}><Plus size={13} />{tr ? 'Ekle' : 'Add'}</Button>
        </PageRow>
        {error && <p role="alert" className="py-2 text-[12px] text-red-400">{error}</p>}
      </PageGroup>
    </>
  );
}
