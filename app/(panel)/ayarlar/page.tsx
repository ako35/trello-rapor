import type { Metadata } from 'next';
import { Notice, PageHeader, SetupError } from '../../_components/ui.tsx';
import { panel } from '../../_lib/panel.ts';
import { SettingsForm } from './settings-form.tsx';

export const metadata: Metadata = { title: 'Rapor ayarları' };
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  return (
    <>
      <PageHeader title="Rapor ayarları" description="Raporun ne zaman, kime ve nasıl gönderileceği. Değişiklikler bir sonraki gönderimde geçerli olur." />
      <div className="flex flex-col gap-4">
        {!p.repo ? (
          <Notice tone="warn" title="Ayarlar kaydedilemez">
            {p.dbError ?? 'Panelden ayar kaydetmek için Neon bağlantısı (DATABASE_URL) gerekli. Aşağıda ortam değişkenlerindeki değerler gösteriliyor.'}
          </Notice>
        ) : null}
        <SettingsForm settings={p.settings} canSave={!!p.repo} sendHour={p.config.sendHour} timezone={p.config.timezone} from={p.config.mailFrom ?? null} />
      </div>
    </>
  );
}
