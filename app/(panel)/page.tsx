import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader, SetupError } from '../_components/ui.tsx';
import { panel } from '../_lib/panel.ts';
import { ReportPreview, ReportPreviewSkeleton } from './report-preview.tsx';

export const metadata: Metadata = { title: 'Genel bakış' };
export const dynamic = 'force-dynamic';
// Rapor Trello'dan her açılışta yeniden hazırlanır; büyük panoda birkaç saniye sürebilir
export const maxDuration = 120;

/** Genel bakış: raporun gerçek Trello verisiyle bugünkü hâli. Hiçbir şey göndermez, arşive yazmaz. */
export default async function OverviewPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  return (
    <>
      <PageHeader title="Genel bakış" />
      <Suspense fallback={<ReportPreviewSkeleton />}>
        <ReportPreview config={p.config} repo={p.repo} />
      </Suspense>
    </>
  );
}
