import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import type { RunSummary, TrendPoint } from '../../src/db/repository.ts';
import { describeSchedule, localDate, upcomingSends } from '../../src/schedule.ts';
import { Stat } from '../_components/stat.tsx';
import { TrendChart } from '../_components/trend-chart.tsx';
import { Card, Notice, PageHeader, Pill, SetupError } from '../_components/ui.tsx';
import { formatCalendarDay, formatDateTime, formatShortDate, periodLabel, STATUS_LABEL, STATUS_TONE } from '../_lib/format.ts';
import { panel } from '../_lib/panel.ts';
import { ReportPreview, ReportPreviewSkeleton } from './report-preview.tsx';
import { SendPanel } from './send-panel.tsx';
import { TestPanel } from './test-panel.tsx';

export const metadata: Metadata = { title: 'Genel bakış' };
export const dynamic = 'force-dynamic';
// Trello'dan okuma + gönderim birkaç saniye sürebilir (sunucu eylemleri de bu sayfanın süresini kullanır)
export const maxDuration = 120;

/**
 * Genel bakış: raporun bugünkü hâli (önizleme), gönderim (şimdi gönder, test e-postası), takvim ve
 * son gönderimler tek sayfada.
 */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ ornek?: string }> }) {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const { config, repo } = p;
  const demo = (await searchParams).ornek === '1';
  const now = new Date();

  let runs: RunSummary[] = [];
  let trend: TrendPoint[] = [];
  let readError: string | null = null;
  if (repo) {
    try {
      [runs, trend] = await Promise.all([repo.recentRuns(5), repo.trend(8)]);
    } catch (err) {
      readError = err instanceof Error ? err.message : String(err);
    }
  }

  const t = localDate(now, config.timezone);
  const today = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
  const sentToday = runs.some((r) => r.status === 'sent' && r.periodKey.startsWith(today));
  const upcoming = upcomingSends(config, now, 3, sentToday);
  const lastRun = runs[0];
  const latest = trend.at(-1)?.totals;
  const before = trend.at(-2)?.totals;

  const missing = [
    !config.trelloKey || !config.trelloToken ? 'Trello anahtarı' : null,
    !config.boardIds.length ? 'pano (TRELLO_BOARD_IDS)' : null,
    !config.resendApiKey || !config.mailFrom ? 'Resend ayarları (RESEND_API_KEY, REPORT_FROM)' : null,
    !config.mailTo.length ? 'alıcılar' : null,
  ].filter((x): x is string => !!x);

  const tab = (active: boolean) => `rounded-md px-3 py-1.5 text-sm font-medium transition ${active ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`;

  return (
    <>
      <PageHeader
        title="Genel bakış"
        description="Raporun bugünkü hâli (alıcıların e-postasında göreceği gibi), gönderim takvimi ve son gönderimler. Önizleme hiçbir şey göndermez."
        actions={
          <nav aria-label="Veri kaynağı" className="inline-flex rounded-lg border border-line bg-sunken p-1">
            <Link href="/" aria-current={!demo ? 'page' : undefined} className={tab(!demo)}>
              Gerçek veri
            </Link>
            <Link href="/?ornek=1" aria-current={demo ? 'page' : undefined} className={tab(demo)}>
              Örnek veri
            </Link>
          </nav>
        }
      />

      <div className="flex flex-col gap-6">
        {readError ? <Notice tone="bad" title="Arşiv okunamadı">{readError}</Notice> : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-label="Rapor önizlemesi" className="min-w-0">
            {demo ? (
              <div className="mb-3">
                <Notice tone="accent">Örnek pano ve kurgusal kişilerle hazırlanmış görünüm. Gönderim her zaman gerçek Trello verisiyle yapılır.</Notice>
              </div>
            ) : null}
            <Suspense key={demo ? 'ornek' : 'gercek'} fallback={<ReportPreviewSkeleton />}>
              <ReportPreview config={config} repo={repo} demo={demo} />
            </Suspense>
          </section>

          <aside className="flex flex-col gap-4">
            <Card title="Gönderim takvimi" action={<Pill tone={config.enabled ? 'good' : 'neutral'}>{config.enabled ? 'Açık' : 'Duraklatıldı'}</Pill>}>
              <p className="font-semibold">{describeSchedule(config)}</p>
              <p className="mt-0.5 text-xs text-muted">
                {config.timezone} saatiyle · {config.mailTo.length} alıcı
              </p>
              {upcoming.length ? (
                <ul className="mt-3 flex flex-col gap-1.5 text-sm">
                  {upcoming.map((d, i) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span>{formatCalendarDay(d)}</span>
                      {i === 0 ? <Pill tone="accent">Sıradaki</Pill> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-muted">Otomatik gönderim kapalı. Rapor ayarlarından açabilirsiniz.</p>
              )}
              <Link href="/ayarlar" className="mt-3 inline-block text-sm font-medium text-accent hover:underline">
                Takvimi değiştir
              </Link>
            </Card>

            <Card title="Şimdi gönder" description="Takvimi beklemeden, gerçek Trello verisiyle.">
              <SendPanel recipients={config.mailTo} missing={missing} archived={!!repo} />
            </Card>

            <Card title="Test e-postası" description="Yalnızca bir adrese, görünümü denemek için.">
              <TestPanel demo={demo} ready={!!config.resendApiKey && !!config.mailFrom} />
            </Card>

            <Card title="Son gönderim" action={lastRun ? <Pill tone={STATUS_TONE[lastRun.status]}>{STATUS_LABEL[lastRun.status]}</Pill> : null}>
              {lastRun ? (
                <>
                  <p className="font-semibold break-words">{lastRun.subject ?? periodLabel(lastRun.periodKey)}</p>
                  <p className="mt-0.5 text-xs text-muted">{formatDateTime(lastRun.finishedAt ?? lastRun.createdAt, config.timezone)}</p>
                  {lastRun.status === 'failed' && lastRun.error ? <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm break-words text-bad">{lastRun.error}</p> : null}
                  {lastRun.recipients.length ? <p className="mt-3 text-sm break-words text-muted">Alıcılar: {lastRun.recipients.join(', ')}</p> : null}
                  <Link href={`/arsiv/${lastRun.id}`} className="mt-3 inline-block text-sm font-medium text-accent hover:underline">
                    Raporu görüntüle
                  </Link>
                </>
              ) : (
                <p className="text-sm text-muted">
                  {repo ? 'Henüz rapor gönderilmedi. İlk raporu "Şimdi gönder" ile gönderebilir ya da takvimi bekleyebilirsiniz.' : 'Gönderim geçmişi için Neon veritabanı (DATABASE_URL) gerekli.'}
                </p>
              )}
            </Card>
          </aside>
        </div>

        {latest ? (
          <section aria-label="Son gönderilen raporun özeti">
            <h2 className="mb-3 text-sm font-semibold">Son gönderilen rapor</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Yayına alındı" value={String(latest.completed)} current={latest.completed} previous={before?.completed} good="up" />
              <Stat label="İlerledi" value={latest.advanced === undefined ? '—' : String(latest.advanced)} current={latest.advanced} previous={before?.advanced} good="up" />
              <Stat label="Geri gönderildi" value={latest.returned === undefined ? '—' : String(latest.returned)} current={latest.returned} previous={before?.returned} good="none" />
              <Stat label="Uzun süredir bekliyor" value={String(latest.stale)} current={latest.stale} previous={before?.stale} good="down" />
            </div>
          </section>
        ) : null}

        <Card title="Son raporlarda gidişat" description="Her rapor döneminde yayına alınan ve en az bir aşama ilerleyen makale sayısı (tüm panoların toplamı)">
          {trend.length >= 2 ? (
            <TrendChart points={trend.map((pt) => ({ label: formatShortDate(pt.periodEnd, config.timezone), completed: pt.totals.completed, advanced: pt.totals.advanced ?? 0 }))} />
          ) : (
            <p className="text-sm text-muted">Grafik, en az iki rapor gönderildikten sonra burada görünür.</p>
          )}
        </Card>

        {runs.length ? (
          <Card title="Son gönderimler" action={<Link href="/arsiv" className="text-sm font-medium text-accent hover:underline">Tümü</Link>}>
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.id}>
                  <Link href={`/arsiv/${r.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-sunken">
                    <span className="w-36 shrink-0 text-xs text-muted tabular-nums">{formatDateTime(r.createdAt, config.timezone)}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{r.subject ?? r.error ?? periodLabel(r.periodKey)}</span>
                    <Pill tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </>
  );
}
