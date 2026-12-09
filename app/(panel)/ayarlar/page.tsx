import type { Metadata } from 'next';
import Link from 'next/link';
import { Notice, PageHeader, SetupError } from '../../_components/ui.tsx';
import { MAX_WRITER_TARGET } from '../../../src/config.ts';
import { resolveTargets } from '../../../src/report/writers.ts';
import { boardMembers } from '../../_lib/members.ts';
import { panel } from '../../_lib/panel.ts';
import { SettingsForm } from './settings-form.tsx';

export const metadata: Metadata = { title: 'Rapor ayarları' };
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  // Hedefler kişi kimliğiyle saklanır; .env'den (WRITER_TARGETS) adla gelmişse kimliğe çevrilir
  const { members, error: membersError } = await boardMembers(p.config);
  const targets = Object.fromEntries(resolveTargets(p.settings.writerTargets ?? {}, members).byId);
  // Yazar seçimi henüz kaydedilmediyse hedefi olan kişiler yazar sayılır
  const writers = p.settings.writers ?? Object.keys(targets);
  return (
    <>
      <PageHeader
        title="Rapor ayarları"
        description="Raporun ne zaman ve kime gönderileceği, yazarların haftalık hedefleri. Değişiklikler bir sonraki raporda geçerli olur."
        actions={
          <span className="flex flex-wrap gap-4">
            <Link href="/hesaplar" className="text-sm font-medium text-accent hover:underline">Hesaplar →</Link>
            <Link href="/gecis" className="text-sm font-medium text-accent hover:underline">Trello'dan geçiş →</Link>
          </span>
        }
      />
      <div className="flex flex-col gap-4">
        {!p.repo ? (
          <Notice tone="warn" title="Ayarlar kaydedilemez">
            {p.dbError ?? 'Panelden ayar kaydetmek için Neon bağlantısı (DATABASE_URL) gerekli. Aşağıda ortam değişkenlerindeki değerler gösteriliyor.'}
          </Notice>
        ) : null}
        <SettingsForm
          settings={p.settings}
          canSave={!!p.repo}
          sendHour={p.config.sendHour}
          timezone={p.config.timezone}
          from={p.config.mailFrom ?? null}
          members={members.map((m) => ({ id: m.id, name: m.fullName || m.username }))}
          membersError={membersError}
          targets={targets}
          writers={writers}
          rules={{ maxTarget: MAX_WRITER_TARGET }}
        />
      </div>
    </>
  );
}
