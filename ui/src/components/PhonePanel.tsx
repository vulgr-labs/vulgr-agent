import { useCallback, useEffect, useState } from 'react';
import { Smartphone, Trash2 } from 'lucide-react';
import type { MobileDevice } from '../../../src/engine/mobileBridge.js';
import { Button } from '@/components/ui/button.js';
import { FlowInput } from './FlowParts.js';
import { CopyField, PageEmpty, PageGroup, PageRow } from './PageParts.js';
import { Unavailable } from './BotsPanel.js';
import { subchatError } from './subchatCopy.js';
import { QrCode } from './QrCode.js';

export function PhonePanel({ tr, onOpenPlan }: { tr: boolean; onOpenPlan?: () => void }) {
  const [data, setData] = useState<{ devices: MobileDevice[]; allowed: boolean } | null>(null);
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    void window.warpApi.getMobileDevices().then((next: typeof data) => { setData(next); setError(''); }, (err: unknown) => setError(subchatError(err, tr)));
  }, [tr]);
  useEffect(load, [load]);

  const pair = async () => {
    try {
      const result = await window.warpApi.pairMobile(name.trim() || (tr ? 'Telefon' : 'Phone'));
      setLink(result.link);
      setName('');
      load();
    } catch (err) {
      setError(subchatError(err, tr));
    }
  };

  const hint = tr
    ? 'Ajanlar izin istediğinde telefondan onayla, son işleri gör, projelerine yeni iş gönder. Telefon GitHub anahtarını görmez; uygulama açıkken sync sunucusu üzerinden konuşurlar.'
    : 'Approve what agents ask for, see recent runs and send new tasks from your phone. The phone never sees your GitHub token; it talks to the app through the sync server while the app is open.';

  if (error && !data) {
    return (
      <PageGroup title={tr ? 'Telefon' : 'Phone'} hint={hint}>
        <Unavailable tr={tr} title={tr ? 'Şu an kullanılamıyor' : 'Not available right now'} hint={error} />
      </PageGroup>
    );
  }
  if (!data) return <PageEmpty>{tr ? 'Yükleniyor…' : 'Loading…'}</PageEmpty>;
  if (!data.allowed) {
    return (
      <PageGroup title={tr ? 'Telefon' : 'Phone'} hint={hint}>
        <Unavailable tr={tr} onOpenPlan={onOpenPlan} title={tr ? 'Vulgr Pro ile gelir' : 'Comes with Vulgr Pro'}
          hint={tr ? 'Telefon eşliği Vulgr’ın sunucusundan geçer; Pro veya Team planıyla açılır.' : 'The phone companion goes through Vulgr’s server and comes with a Pro or Team plan.'} />
      </PageGroup>
    );
  }

  return (
    <>
      <PageGroup title={tr ? 'Eşli telefonlar' : 'Paired phones'} hint={hint}>
        {data.devices.map((device) => (
          <PageRow key={device.id} icon={<Smartphone size={14} />} label={device.name}
            hint={device.lastSeenAt ? (tr ? 'Son görülme ' : 'Last seen ') + new Date(device.lastSeenAt).toLocaleString() : (tr ? 'Henüz açılmadı' : 'Not opened yet')}>
            <Button type="button" size="sm" variant="ghost"
              onClick={() => void window.warpApi.unpairMobile(device.id).then(load, (err: unknown) => setError(subchatError(err, tr)))}>
              <Trash2 size={13} />{tr ? 'Kaldır' : 'Remove'}
            </Button>
          </PageRow>
        ))}
        {!data.devices.length && <PageEmpty>{tr ? 'Henüz eşli telefon yok.' : 'No phones paired yet.'}</PageEmpty>}
      </PageGroup>

      <PageGroup title={tr ? 'Telefon eşle' : 'Pair a phone'}>
        {link ? (
          <div className="flex flex-wrap items-start gap-6 py-4">
            <QrCode value={link} size={168} label={tr ? 'Telefonla okutulacak eşleme kodu' : 'Pairing code to scan with your phone'} />
            <div className="min-w-56 flex-1 space-y-3">
              <ol className="list-decimal space-y-1.5 pl-4 text-[12.5px] leading-relaxed text-zinc-300">
                <li>{tr ? 'Telefonun kamerasını koda tut, açılan bağlantıya dokun.' : 'Point your phone’s camera at the code and tap the link.'}</li>
                <li>{tr ? 'Sayfayı ana ekrana ekle; uygulama gibi açılır.' : 'Add the page to your home screen; it opens like an app.'}</li>
                <li>{tr ? 'Bildirimlere izin ver: sayfa açıkken ajan seni beklediğinde haber verir.' : 'Allow notifications: while the page is open it tells you when an agent needs you.'}</li>
              </ol>
              <div className="space-y-1">
                <p className="text-[11.5px] text-zinc-500">{tr ? 'Kod yalnız şimdi gösterilir. Kamera okuyamazsa bağlantıyı kopyala:' : 'Shown only now. If the camera can’t read it, copy the link:'}</p>
                <CopyField value={link} label={tr ? 'Bağlantıyı kopyala' : 'Copy link'} />
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => setLink('')}>{tr ? 'Bitti' : 'Done'}</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void pair(); }}>
            <PageRow label={tr ? 'Telefonun adı' : 'Phone name'} hint={tr ? 'Hangi telefon olduğunu sonra ayırt etmek için.' : 'So you can tell your phones apart later.'}>
              <div className="w-[160px]">
                <FlowInput value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder={tr ? 'Telefon' : 'Phone'} aria-label={tr ? 'Telefonun adı' : 'Phone name'} />
              </div>
              <Button type="submit" size="sm" variant="outline">{tr ? 'Kodu göster' : 'Show code'}</Button>
            </PageRow>
          </form>
        )}
        {error && <p role="alert" className="py-2 text-[12px] text-red-400">{error}</p>}
      </PageGroup>
    </>
  );
}
