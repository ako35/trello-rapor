import type { Config } from './config.ts';
import type { PanelReport, Repository } from './db/repository.ts';
import { log } from './log.ts';
import { runReport } from './run.ts';
import type { TrelloClient } from './trello/client.ts';

/**
 * Genel bakış raporu: sayfa son hazırlanan raporu hemen gösterir, arka planda yenisini hazırlar; yenisi
 * hazır olunca (sayfa kendiliğinden yenilenir) eskisinin yerine geçer. Rapor Neon'da saklanır, böylece
 * Vercel'in farklı sunucu örnekleri de aynı raporu görür.
 */

/** Son deneme bundan yeniyse Trello yeniden okunmaz (art arda açılışlar ve sayfa yenilemeleri için) */
export const PANEL_REFRESH_AFTER_MS = 5 * 60_000;
/** Aynı anda tek yenileme: Trello okuması ~30 sn sürer; çöken bir yenilemenin kilidi bu sürede düşer */
const LOCK_NAME = 'panel-report';
const LOCK_SECONDS = 180;

/**
 * Rapor hiç yoksa, ayarlar (yazarlar, hedefler, takvim) son denemeden sonra kaydedildiyse ya da son deneme
 * PANEL_REFRESH_AFTER_MS'ten eskiyse yenilenmeli. Deneme zamanı Trello okumasının başladığı andır: ayarlar
 * yenileme sürerken kaydedilirse o yenileme eski ayarlarla hazırlandığı için bir kez daha yenilenir.
 */
export function needsRefresh(report: Pick<PanelReport, 'attemptedAt' | 'html'> | null, now: Date, settingsChangedAt?: string | null): boolean {
  if (!report) return true;
  const attempted = Date.parse(report.attemptedAt);
  if (settingsChangedAt && attempted < Date.parse(settingsChangedAt)) return true;
  return now.getTime() - attempted >= PANEL_REFRESH_AFTER_MS;
}

export type RefreshResult = 'refreshed' | 'busy' | 'failed';

/**
 * Raporu Trello'dan yeniden hazırlayıp kaydeder. Başka bir yenileme sürüyorsa hiçbir şey yapmaz (busy).
 * Hata olursa nedenini kaydeder ve önceki raporu korur (failed); hata fırlatmaz.
 */
export async function refreshPanelReport(o: { config: Config; repo: Repository; now?: () => Date; client?: TrelloClient }): Promise<RefreshResult> {
  const now = o.now ?? (() => new Date());
  if (!(await o.repo.tryAcquireLock(LOCK_NAME, LOCK_SECONDS))) return 'busy';
  // Rapor, okumanın başladığı anla kaydedilir (needsRefresh: sürerken kaydedilen ayarlar kaçmasın)
  const started = now();
  try {
    const r = await runReport({ config: o.config, repo: o.repo, writeFiles: false, panel: true, now: started, client: o.client });
    await o.repo.savePanelReport(r.panelHtml ?? '', started);
    return 'refreshed';
  } catch (err) {
    log.error('Genel bakış raporu yenilenemedi', err);
    await o.repo.failPanelReport(err instanceof Error ? err.message : String(err), started).catch(() => {});
    return 'failed';
  } finally {
    await o.repo.releaseLock(LOCK_NAME).catch(() => {});
  }
}
