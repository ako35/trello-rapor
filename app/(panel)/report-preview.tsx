import type { Config } from '../../src/config.ts';
import type { Repository } from '../../src/db/repository.ts';
import { runReport } from '../../src/run.ts';
import { Notice } from '../_components/ui.tsx';

/**
 * Raporun gerçek Trello verisiyle bugünkü hâli, sayfanın bir parçası olarak (Genel bakış).
 * E-postayla aynı bölümler; panelin renklerini kullanır. Hiçbir şey göndermez, arşive yazmaz.
 * Sayfa beklemesin diye Suspense içinde yüklenir.
 */
export async function ReportPreview({ config, repo }: { config: Config; repo: Repository | null }) {
  try {
    const r = await runReport({ config, repo: repo ?? undefined, writeFiles: false, panel: true });
    // Rapor HTML'i bu projede üretilir; Trello'dan gelen tüm metinler kaçışlıdır (src/report/html.ts: esc)
    return <div dangerouslySetInnerHTML={{ __html: r.panelHtml ?? '' }} />;
  } catch (err) {
    return (
      <Notice tone="bad" title="Rapor hazırlanamadı">
        <p>{err instanceof Error ? err.message : String(err)}</p>
      </Notice>
    );
  }
}

export function ReportPreviewSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <p className="text-sm text-muted">Trello panosu okunuyor ve rapor hazırlanıyor… (birkaç saniye sürebilir)</p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-lg bg-sunken" />
        ))}
      </div>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-4 animate-pulse rounded bg-sunken" style={{ width: `${90 - i * 9}%` }} />
      ))}
    </div>
  );
}
