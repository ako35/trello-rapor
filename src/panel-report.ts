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

/** Rapor hiç yoksa ya da son deneme PANEL_REFRESH_AFTER_MS'ten eskiyse yenilenmeli */
export function needsRefresh(report: Pick<PanelReport, 'attemptedAt' | 'html'> | null, now: Date): boolean {
  if (!report) return true;
  return now.getTime() - Date.parse(report.attemptedAt) >= PANEL_REFRESH_AFTER_MS;
}

export type RefreshResult = 'refreshed' | 'busy' | 'failed';

/**
 * Raporu Trello'dan yeniden hazırlayıp kaydeder. Başka bir yenileme sürüyorsa hiçbir şey yapmaz (busy).
 * Hata olursa nedenini kaydeder ve önceki raporu korur (failed); hata fırlatmaz.
 */
export async function refreshPanelReport(o: { config: Config; repo: Repository; now?: () => Date; client?: TrelloClient }): Promise<RefreshResult> {
  const now = o.now ?? (() => new Date());
  if (!(await o.repo.tryAcquireLock(LOCK_NAME, LOCK_SECONDS))) return 'busy';
  try {
    const r = await runReport({ config: o.config, repo: o.repo, writeFiles: false, panel: true, now: now(), client: o.client });
    await o.repo.savePanelReport(r.panelHtml ?? '', now());
    return 'refreshed';
  } catch (err) {
    log.error('Genel bakış raporu yenilenemedi', err);
    await o.repo.failPanelReport(err instanceof Error ? err.message : String(err), now()).catch(() => {});
    return 'failed';
  } finally {
    await o.repo.releaseLock(LOCK_NAME).catch(() => {});
  }
}
