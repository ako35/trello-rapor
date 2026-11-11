import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReportFrame } from '../../../_components/report-frame.tsx';
import { Card, Notice, PageHeader, Pill, SetupError } from '../../../_components/ui.tsx';
import { formatDateTime, periodLabel, STATUS_LABEL, STATUS_TONE } from '../../../_lib/format.ts';
import { panel } from '../../../_lib/panel.ts';

export const metadata: Metadata = { title: 'Arşivdeki rapor' };
export const dynamic = 'force-dynamic';

export default async function ArchivedReportPage({ params }: { params: Promise<{ id: string }> }) {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  if (!p.repo) notFound();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const run = await p.repo.getRun(id);
  if (!run) notFound();
  const tz = p.config.timezone;

  return (
    <>
      <PageHeader
        title={run.subject ?? `${periodLabel(run.periodKey)} rapor`}
        description={
          <>
            {formatDateTime(run.periodStart, tz)} – {formatDateTime(run.periodEnd, tz)} dönemi
          </>
        }
        actions={
          <Link href="/arsiv" className="text-sm font-medium text-accent hover:underline">
            ← Arşive dön
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          {run.html ? (
            <ReportFrame html={run.html} title={run.subject ?? 'Arşivlenmiş rapor'} />
          ) : (
            <Notice tone={run.status === 'failed' ? 'bad' : 'neutral'} title={run.status === 'failed' ? 'Bu rapor gönderilemedi' : 'Rapor içeriği yok'}>
              {run.error ?? 'Rapor henüz hazırlanıyor ya da içeriği kaydedilmedi.'}
            </Notice>
          )}
        </div>
        <aside className="flex flex-col gap-4">
          <Card title="Gönderim">
            <dl className="flex flex-col gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted">Durum</dt>
                <dd className="mt-0.5">
                  <Pill tone={STATUS_TONE[run.status]}>{STATUS_LABEL[run.status]}</Pill>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Gönderildi</dt>
                <dd className="mt-0.5">{formatDateTime(run.finishedAt, tz)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Alıcılar</dt>
                <dd className="mt-0.5 break-words">{run.recipients.join(', ') || '—'}</dd>
              </div>
            </dl>
          </Card>
          {run.boards.length ? (
            <Card title="Panolar">
              <ul className="flex flex-col gap-3 text-sm">
                {run.boards.map((b) => (
                  <li key={b.boardId}>
                    <p className="font-medium break-words">{b.boardName}</p>
                    <p className="text-xs text-muted tabular-nums">
                      {b.totals.completed} yayına alındı · {b.totals.advanced ?? 0} aşama ilerledi · %{b.totals.progressPct} yayında
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  );
}
