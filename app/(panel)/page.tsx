import type { Metadata } from 'next';
import Link from 'next/link';
import type { RunSummary, TrendPoint } from '../../src/db/repository.ts';
import { describeSchedule, localDate, upcomingSends } from '../../src/schedule.ts';
import { Stat } from '../_components/stat.tsx';
import { TrendChart } from '../_components/trend-chart.tsx';
import { Card, Notice, PageHeader, Pill, SetupError, btn } from '../_components/ui.tsx';
import { formatCalendarDay, formatDateTime, formatShortDate, periodLabel, STATUS_LABEL, STATUS_TONE } from '../_lib/format.ts';
import { panel } from '../_lib/panel.ts';

export const metadata: Metadata = { title: 'Genel bakış' };
export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const { config, repo } = p;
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

  const checks = [
    { ok: !!config.trelloKey && !!config.trelloToken, label: 'Trello bağlantısı', detail: 'TRELLO_API_KEY ve TRELLO_TOKEN ortam değişkenleri' },
    { ok: config.boardIds.length > 0, label: 'Pano seçimi', detail: 'Raporlanacak en az bir pano', href: '/panolar' },
    { ok: !!config.resendApiKey && !!config.mailFrom, label: 'E-posta gönderimi', detail: 'RESEND_API_KEY ve REPORT_FROM ortam değişkenleri' },
    { ok: config.mailTo.length > 0, label: 'Alıcılar', detail: 'Raporu alacak en az bir adres', href: '/ayarlar' },
    { ok: !!repo, label: 'Neon veritabanı', detail: p.dbError ?? 'DATABASE_URL: ayarları kaydetmek, arşiv ve karşılaştırma için' },
    { ok: !!process.env.CRON_SECRET?.trim(), label: 'Otomatik gönderim anahtarı', detail: "CRON_SECRET: Vercel Cron'un rapor uç noktasını çağırabilmesi için" },
  ];
  const missing = checks.filter((c) => !c.ok);

  return (
    <>
      <PageHeader
        title="Genel bakış"
        description="Otomatik raporun durumu, son gönderimlerin sonuçları ve sıradaki gönderim."
        actions={
          <Link href="/onizleme" className={btn.primary}>
            Önizle ve gönder
          </Link>
        }
      />

      <div className="flex flex-col gap-6">
        {missing.length ? (
          <Card
            title="Kurulumu tamamlayın"
            description={`${checks.length - missing.length} / ${checks.length} adım hazır`}
            action={
              <Link href="/kontrol" className="text-sm font-medium text-accent hover:underline">
                Ayrıntılı kontrol
              </Link>
            }
          >
            <ul className="divide-y divide-line">
              {checks.map((c) => (
                <li key={c.label} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${c.ok ? 'bg-good-soft text-good' : 'bg-warn-soft text-warn'}`}>
                    {c.ok ? '✓' : '!'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {c.label} <span className="sr-only">{c.ok ? 'hazır' : 'eksik'}</span>
                    </p>
                    <p className="text-xs break-words text-muted">{c.detail}</p>
                  </div>
                  {!c.ok && c.href ? (
                    <Link href={c.href} className="shrink-0 text-sm font-medium text-accent hover:underline">
                      Düzenle
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        {readError ? <Notice tone="bad" title="Arşiv okunamadı">{readError}</Notice> : null}

        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Gönderim takvimi" action={<Pill tone={config.enabled ? 'good' : 'neutral'}>{config.enabled ? 'Açık' : 'Duraklatıldı'}</Pill>}>
            <p className="text-lg font-semibold">{describeSchedule(config)}</p>
            <p className="mt-0.5 text-xs text-muted">
              {config.timezone} saatiyle · {config.boardIds.length} pano · {config.mailTo.length} alıcı
            </p>
            {upcoming.length ? (
              <ul className="mt-4 flex flex-col gap-1.5 text-sm">
                {upcoming.map((d, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span>{formatCalendarDay(d)}</span>
                    {i === 0 ? <Pill tone="accent">Sıradaki</Pill> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted">Otomatik gönderim kapalı. Rapor ayarlarından açabilirsiniz.</p>
            )}
            <Link href="/ayarlar" className="mt-4 inline-block text-sm font-medium text-accent hover:underline">
              Takvimi değiştir
            </Link>
          </Card>

          <Card title="Son gönderim" action={lastRun ? <Pill tone={STATUS_TONE[lastRun.status]}>{STATUS_LABEL[lastRun.status]}</Pill> : null}>
            {lastRun ? (
              <>
                <p className="font-semibold break-words">{lastRun.subject ?? periodLabel(lastRun.periodKey)}</p>
                <p className="mt-0.5 text-xs text-muted">{formatDateTime(lastRun.finishedAt ?? lastRun.createdAt, config.timezone)}</p>
                {lastRun.status === 'failed' && lastRun.error ? <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm break-words text-bad">{lastRun.error}</p> : null}
                {lastRun.recipients.length ? <p className="mt-3 text-sm break-words text-muted">Alıcılar: {lastRun.recipients.join(', ')}</p> : null}
                <Link href={`/arsiv/${lastRun.id}`} className="mt-4 inline-block text-sm font-medium text-accent hover:underline">
                  Raporu görüntüle
                </Link>
              </>
            ) : (
              <p className="text-sm text-muted">
                {repo ? 'Henüz rapor gönderilmedi. İlk raporu önizleme sayfasından gönderebilir ya da takvimi bekleyebilirsiniz.' : 'Gönderim geçmişi için Neon veritabanı (DATABASE_URL) gerekli.'}
              </p>
            )}
          </Card>
        </div>

        {latest ? (
          <section aria-label="Son raporun özeti">
            <h2 className="mb-3 text-sm font-semibold">Son rapor</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Yayına alınan" value={String(latest.completed)} current={latest.completed} previous={before?.completed} good="up" />
              <Stat label="Aşama ilerleyen" value={latest.advanced === undefined ? '—' : String(latest.advanced)} current={latest.advanced} previous={before?.advanced} good="up" />
              <Stat label="Revizyona dönen" value={latest.returned === undefined ? '—' : String(latest.returned)} current={latest.returned} previous={before?.returned} good="none" />
              <Stat label="Uzun süredir aynı aşamada" value={String(latest.stale)} current={latest.stale} previous={before?.stale} good="down" />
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
