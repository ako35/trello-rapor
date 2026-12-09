import type { Metadata } from 'next';
import { Card, Notice, PageHeader, SetupError } from '../../_components/ui.tsx';
import { panel } from '../../_lib/panel.ts';
import { MigrationForm } from './migration-form.tsx';

export const metadata: Metadata = { title: 'Trello\'dan geçiş' };
export const dynamic = 'force-dynamic';
// Aktarım ve karşılaştırma Trello'yu okur (büyük panoda ~30 sn)
export const maxDuration = 120;

const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' }) : 'hiç');

/**
 * Kendi pano sistemine geçiş (aşama 2): Trello'daki pano ve hareket geçmişi Neon'a aktarılır; sonra iki kaynaktan aynı rapor
 * üretilip karşılaştırılır. Fark yoksa yeni sistem raporu Trello'dakiyle birebir üretiyor demektir. Tek yönlü: Trello kaynak kalır.
 */
export default async function MigrationPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const boards = p.repo ? await p.repo.boardStatuses().catch(() => []) : [];
  return (
    <>
      <PageHeader title="Trello'dan geçiş" description="Trello'daki pano ve hareket geçmişi kendi sistemimize aktarılır. Aktarım tek yönlüdür: Trello kaynak kalır, rapor şimdilik Trello'dan üretilir. Ardından iki kaynaktan aynı rapor üretilip karşılaştırılır." />
      <div className="flex flex-col gap-4">
        {!p.repo ? <Notice tone="warn" title="Aktarım yapılamaz">{p.dbError ?? 'Aktarım için Neon bağlantısı (DATABASE_URL) gerekli.'}</Notice> : null}
        <Card title="Aktarılan panolar" description="Kendi sistemimizdeki kopyanın durumu. Günde bir kez kendiliğinden yenilenir (05:30).">
          {boards.length ? (
            <ul className="divide-y divide-line text-sm">
              {boards.map((b) => (
                <li key={b.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                  <span className="font-medium">{b.name}</span>
                  <span className="text-muted tabular-nums">
                    {b.openCards} açık kart · {b.actions} hareket · son aktarım: {when(b.syncedAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Henüz aktarılmış pano yok. Aşağıdan Trello'dan aktarın.</p>
          )}
        </Card>
        <MigrationForm canRun={!!p.repo} />
      </div>
    </>
  );
}
