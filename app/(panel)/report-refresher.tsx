'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { panelReportStatusAction } from './actions.ts';

const POLL_MS = 4_000;
/** Trello okuması ~30 sn sürer; bundan uzun sürerse beklemeyi bırakır (sonraki açılışta yine denenir) */
const GIVE_UP_MS = 3 * 60_000;

/**
 * Arka planda yeni rapor hazırlanırken görünür. Birkaç saniyede bir durumu sorar; yeni rapor kaydedilince
 * (ya da yenileme başarısız olunca) sayfayı yeniler: önceki raporun yerine yenisi geçer.
 * since: ekrandaki son denemenin zamanı; bundan yeni bir deneme sonucu beklenir.
 */
export function ReportRefresher({ since }: { since: string | null }) {
  const router = useRouter();
  const [waiting, setWaiting] = useState(true);

  useEffect(() => {
    const started = Date.now();
    let stopped = false;
    const tick = async (): Promise<void> => {
      if (stopped) return;
      try {
        const s = await panelReportStatusAction();
        if (s.attemptedAt && (!since || Date.parse(s.attemptedAt) > Date.parse(since))) {
          stopped = true;
          router.refresh();
          return;
        }
      } catch {
        // Geçici ağ hatası: bir sonraki turda yeniden sorulur
      }
      if (Date.now() - started > GIVE_UP_MS) {
        stopped = true;
        setWaiting(false);
        return;
      }
      timer = setTimeout(tick, POLL_MS);
    };
    let timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [since, router]);

  if (!waiting) return <span className="text-muted">Yeni rapor hâlâ hazırlanıyor; sayfayı birazdan yenileyin.</span>;
  return (
    <span className="inline-flex items-center gap-2 text-muted" role="status">
      <span aria-hidden="true" className="h-3 w-3 animate-spin rounded-full border-2 border-line border-t-accent" />
      Yeni rapor hazırlanıyor; hazır olunca burada kendiliğinden güncellenecek.
    </span>
  );
}
