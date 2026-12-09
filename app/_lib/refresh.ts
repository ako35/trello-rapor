import { after } from 'next/server';
import type { Config } from '../../src/config.ts';
import type { Repository } from '../../src/db/repository.ts';
import { log } from '../../src/log.ts';
import { importFromTrello } from '../../src/store/trello-import.ts';

/** Son aktarım bundan eskiyse sayfa açılınca arka planda yenilenir (aşama 5; günlük 05:30 yenilemesine ek) */
export const STALE_AFTER_MS = 10 * 60_000;

/**
 * Pano ve Bildirimler açılınca, son aktarım 10 dakikadan eskiyse yanıt gönderildikten sonra Trello'dan yeniler (yalnızca
 * okuma). Aynı anda tek yenileme çalışır (kilit); hata sayfayı etkilemez, bir sonraki açılışta yeniden denenir.
 * Bu sayfanın maxDuration'ı (120 sn) after() için de geçerlidir.
 */
export function refreshIfStale(config: Config, repo: Repository, syncedAt: string | null, now: number = Date.now()): void {
  if (syncedAt && now - Date.parse(syncedAt) < STALE_AFTER_MS) return;
  after(async () => {
    try {
      if (!(await repo.tryAcquireLock('trello-sync', 150))) return;
      try {
        await importFromTrello({ config, repo });
      } finally {
        await repo.releaseLock('trello-sync');
      }
    } catch (err) {
      log.warn('Arka plan yenilemesi başarısız (bir sonraki açılışta yeniden denenir)', err);
    }
  });
}
