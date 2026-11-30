import type { Metadata } from 'next';
import { after } from 'next/server';
import { Suspense } from 'react';
import type { PanelReport } from '../../src/db/repository.ts';
import { needsRefresh, refreshPanelReport } from '../../src/panel-report.ts';
import { Notice, SetupError } from '../_components/ui.tsx';
import { panel } from '../_lib/panel.ts';
import { ReportPreview, ReportPreviewSkeleton } from './report-preview.tsx';
import { ReportRefresher } from './report-refresher.tsx';

export const metadata: Metadata = { title: 'Trello İş Raporu' };
export const dynamic = 'force-dynamic';
// Arka planda yenileme (after) bu sayfanın süresini kullanır: Trello okuması büyük panoda ~30 sn
export const maxDuration = 120;

/**
 * Genel bakış: son hazırlanan rapor hemen gösterilir; birkaç dakikadan eskiyse sayfa açıldıktan sonra
 * arka planda yenisi hazırlanır ve hazır olunca sayfa kendiliğinden yenilenir. Hiçbir şey göndermez.
 */
export default async function OverviewPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const { config, repo } = p;

  // Veritabanı yoksa rapor saklanamaz: her açılışta Trello'dan hazırlanır
  let cached: PanelReport | null = null;
  let settingsChangedAt: string | null = null;
  let readable = !!repo;
  if (repo) {
    try {
      [cached, settingsChangedAt] = await Promise.all([repo.getPanelReport(), repo.getSettingsChangedAt()]);
    } catch {
      readable = false;
    }
  }
  // Sayfa başlığı ("Genel bakış") ve "Son güncelleme" satırı kullanıcı isteğiyle kaldırıldı (2026-11-26); rapor
  // doğrudan sayfanın başında. Yeni rapor hazırlanırken yalnızca kısa bir durum satırı görünür.
  // .rapor-sayfa: panel düzeni bu sayfada içeriği genişletir (en fazla 75rem; kullanıcı isteği 2026-11-30, layout.tsx).
  // Önceki "uzaklaştırılmış gibi küçük ve dar" görünüm (CSS zoom, 2026-11-26) bunun yerine kaldırıldı.
  if (!repo || !readable) {
    return (
      <div className="rapor-sayfa">
        <Suspense fallback={<ReportPreviewSkeleton />}>
          <ReportPreview config={config} repo={repo} />
        </Suspense>
      </div>
    );
  }

  // Ayarlar (örn. yazar seçimi) rapordan sonra kaydedildiyse beklemeden yenilenir
  const refreshing = needsRefresh(cached, new Date(), settingsChangedAt);
  // Yanıt gönderildikten sonra çalışır: sayfa önceki raporla hemen açılır
  if (refreshing) after(() => refreshPanelReport({ config, repo }));

  const failed = !refreshing && cached?.error && (!cached.generatedAt || Date.parse(cached.attemptedAt) > Date.parse(cached.generatedAt));
  return (
    <div className="rapor-sayfa">
      {refreshing ? (
        <p className="mb-4 text-sm">
          <ReportRefresher since={cached?.attemptedAt ?? null} />
        </p>
      ) : null}
      {failed ? (
        <div className="mb-6">
          <Notice tone={cached?.html ? 'warn' : 'bad'} title={cached?.html ? 'Rapor yenilenemedi; önceki rapor gösteriliyor' : 'Rapor hazırlanamadı'}>
            <p>{cached?.error}</p>
          </Notice>
        </div>
      ) : null}
      {cached?.html ? (
        // Rapor HTML'i bu projede üretilir; Trello'dan gelen tüm metinler kaçışlıdır (src/report/html.ts: esc)
        <div dangerouslySetInnerHTML={{ __html: cached.html }} />
      ) : failed ? null : (
        <ReportPreviewSkeleton />
      )}
    </div>
  );
}
