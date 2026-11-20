import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Notice, PageHeader, Pill, SetupError } from '../../_components/ui.tsx';
import { formatDateTime, periodLabel, STATUS_LABEL, STATUS_TONE } from '../../_lib/format.ts';
import { panel } from '../../_lib/panel.ts';

export const metadata: Metadata = { title: 'Arşiv' };
export const dynamic = 'force-dynamic';

export default async function ArchivePage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const header = <PageHeader title="Arşiv" description="Gönderilen her rapor, gönderildiği hâliyle burada saklanır." />;
  if (!p.repo) {
    return (
      <>
        {header}
        <Notice tone="warn" title="Arşiv için veritabanı gerekli">
          {p.dbError ?? 'Neon bağlantı dizesini DATABASE_URL ortam değişkenine ekleyin. Raporlar gönderildikçe burada listelenir.'}
        </Notice>
      </>
    );
  }
  const runs = await p.repo.recentRuns(100);

  return (
    <>
      {header}
      <Card>
        {runs.length ? (
          <div className="-mx-6 overflow-x-auto px-6">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="text-[11px] tracking-wider text-faint uppercase">
                  <th className="pb-2 pr-4 font-medium">Tarih</th>
                  <th className="pb-2 pr-4 font-medium">Dönem</th>
                  <th className="pb-2 pr-4 font-medium">Konu</th>
                  <th className="pb-2 pr-4 font-medium">Alıcı</th>
                  <th className="pb-2 font-medium">Durum</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-t border-line align-top">
                    <td className="py-2.5 pr-4 whitespace-nowrap text-muted tabular-nums">
                      <Link href={`/arsiv/${r.id}`} className="hover:text-ink hover:underline">
                        {formatDateTime(r.createdAt, p.config.timezone)}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{periodLabel(r.periodKey)}</td>
                    <td className="py-2.5 pr-4">
                      <Link href={`/arsiv/${r.id}`} className="font-medium hover:text-accent hover:underline">
                        {r.subject ?? (r.status === 'failed' ? 'Gönderilemedi' : 'Hazırlanıyor')}
                      </Link>
                      {r.status === 'failed' && r.error ? <p className="mt-0.5 text-xs break-words text-bad">{r.error}</p> : null}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums">{r.recipients.length || '—'}</td>
                    <td className="py-2.5">
                      <Pill tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted">Henüz rapor gönderilmedi. İlk rapor gönderildiğinde burada görünür.</p>
        )}
      </Card>
    </>
  );
}
