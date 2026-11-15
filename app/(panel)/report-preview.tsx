import Link from 'next/link';
import type { Config } from '../../src/config.ts';
import type { Repository } from '../../src/db/repository.ts';
import { runReport } from '../../src/run.ts';
import { ReportFrame } from '../_components/report-frame.tsx';
import { Notice } from '../_components/ui.tsx';

/**
 * Raporun alıcıların e-postasında göreceği hâli (Genel bakış). Trello'dan okur; hiçbir şey göndermez
 * ve arşive yazmaz. Sayfanın geri kalanı beklemesin diye Suspense içinde yüklenir.
 */
export async function ReportPreview({ config, repo, demo }: { config: Config; repo: Repository | null; demo: boolean }) {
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
            Raporun görünümüne bakmak için{' '}
            <Link href="/?ornek=1" className="font-medium text-accent hover:underline">
              örnek veriyle önizleyin
            </Link>
            .
          </p>
        ) : null}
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
