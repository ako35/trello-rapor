import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import type { Config } from '../../../src/config.ts';
import type { Repository } from '../../../src/db/repository.ts';
import { runReport } from '../../../src/run.ts';
import { describeSchedule } from '../../../src/schedule.ts';
import { ReportFrame } from '../../_components/report-frame.tsx';
import { Card, Notice, PageHeader, SetupError } from '../../_components/ui.tsx';
import { panel } from '../../_lib/panel.ts';
import { SendPanel } from './send-panel.tsx';
import { TestPanel } from './test-panel.tsx';

export const metadata: Metadata = { title: 'Önizleme ve gönderim' };
export const dynamic = 'force-dynamic';
// Trello'dan okuma + gönderim birkaç saniye sürebilir (sunucu eylemi de bu sayfanın süresini kullanır)
export const maxDuration = 120;

async function Preview({ config, repo, demo }: { config: Config; repo: Repository | null; demo: boolean }) {
  try {
    const r = await runReport({ config, repo: repo ?? undefined, demo, writeFiles: false });
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm break-words text-muted">
          <span className="font-medium text-ink">Konu:</span> {r.subject}
          {!demo ? <span className="text-faint"> · {r.compared ? 'önceki dönemle karşılaştırmalı' : 'karşılaştırma yok (önceki dönem raporu bulunamadı)'}</span> : null}
        </p>
        <ReportFrame html={r.html!} title="Rapor önizlemesi" />
      </div>
    );
  } catch (err) {
    return (
      <Notice tone="bad" title="Önizleme oluşturulamadı">
        <p>{err instanceof Error ? err.message : String(err)}</p>
        {!demo ? (
          <p className="mt-2">
            Kurulum bitmeden raporun görünümüne bakmak için{' '}
            <Link href="/onizleme?ornek=1" className="font-medium text-accent hover:underline">
              örnek veriyle önizleyin
            </Link>
            .
          </p>
        ) : null}
      </Notice>
    );
  }
}

function PreviewSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <p className="text-sm text-muted">Trello panoları okunuyor ve rapor hazırlanıyor…</p>
      <div className="h-[78vh] min-h-[480px] w-full animate-pulse rounded-xl border border-line bg-sunken" />
    </div>
  );
}

export default async function PreviewPage({ searchParams }: { searchParams: Promise<{ ornek?: string }> }) {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const demo = (await searchParams).ornek === '1';
  const { config } = p;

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
        title="Önizleme ve gönderim"
        description="Rapor, alıcıların e-postasında göreceği hâliyle. Önizleme hiçbir şey göndermez ve arşive yazmaz."
        actions={
          <nav aria-label="Veri kaynağı" className="inline-flex rounded-lg border border-line bg-sunken p-1">
            <Link href="/onizleme" aria-current={!demo ? 'page' : undefined} className={tab(!demo)}>
              Gerçek veri
            </Link>
            <Link href="/onizleme?ornek=1" aria-current={demo ? 'page' : undefined} className={tab(demo)}>
              Örnek veri
            </Link>
          </nav>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {demo ? (
            <div className="mb-3">
              <Notice tone="accent">Örnek pano ve kurgusal kişilerle hazırlanmış görünüm. Gönderim her zaman gerçek Trello verisiyle yapılır.</Notice>
            </div>
          ) : null}
          <Suspense key={demo ? 'ornek' : 'gercek'} fallback={<PreviewSkeleton />}>
            <Preview config={config} repo={p.repo} demo={demo} />
          </Suspense>
        </div>
        <aside className="flex flex-col gap-4 lg:sticky lg:top-8 lg:self-start">
          <Card title="Şimdi gönder" description="Takvimi beklemeden, gerçek Trello verisiyle.">
            <SendPanel recipients={config.mailTo} missing={missing} archived={!!p.repo} />
          </Card>
          <Card title="Test e-postası" description="Yalnızca bir adrese, görünümü denemek için.">
            <TestPanel demo={demo} ready={!!config.resendApiKey && !!config.mailFrom} />
          </Card>
          <Card title="Otomatik gönderim">
            <p className="text-sm">{describeSchedule(config)}</p>
            <Link href="/ayarlar" className="mt-2 inline-block text-sm font-medium text-accent hover:underline">
              Takvimi değiştir
            </Link>
          </Card>
        </aside>
      </div>
    </>
  );
}
