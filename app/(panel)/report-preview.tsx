import type { Config } from '../../src/config.ts';
import type { Repository } from '../../src/db/repository.ts';
import { runReport } from '../../src/run.ts';
import { ReportFrame } from '../_components/report-frame.tsx';
import { Notice } from '../_components/ui.tsx';

/**
 * Raporun alıcıların e-postasında göreceği hâli (Genel bakış). Trello'dan okur; hiçbir şey göndermez
 * ve arşive yazmaz. Sayfa beklemesin diye Suspense içinde yüklenir.
 */
export async function ReportPreview({ config, repo }: { config: Config; repo: Repository | null }) {
  try {
    const r = await runReport({ config, repo: repo ?? undefined, writeFiles: false });
    return <ReportFrame html={r.html!} title="Rapor" />;
  } catch (err) {
    return (
      <Notice tone="bad" title="Önizleme oluşturulamadı">
        <p>{err instanceof Error ? err.message : String(err)}</p>
      </Notice>
    );
  }
}

export function ReportPreviewSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <p className="text-sm text-muted">Trello panosu okunuyor ve rapor hazırlanıyor… (birkaç saniye sürebilir)</p>
      <div className="h-[78vh] min-h-[480px] w-full animate-pulse rounded-xl border border-line bg-sunken" />
    </div>
  );
}
