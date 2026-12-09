import type { Config } from '../config.ts';
import type { Repository } from '../db/repository.ts';
import { analyze, analyzeOptions, snapshotOptions, type BoardStats } from '../report/analyze.ts';
import { scoreWriters, type WriterScores } from '../report/writers.ts';
import { createTrelloClient, type TrelloClient } from '../trello/client.ts';
import { requireTrello } from '../config.ts';
import { periodDaysFor } from '../schedule.ts';

/**
 * Trello → kendi pano sistemi (aşama 2). Tek yönlü: Trello'daki pano ve hareket geçmişi Neon'a yazılır; kaynak Trello kalır.
 *
 * Aktarım, Trello raporunun kullandığı okumanın aynısıdır (açık kartlar + tam hareket geçmişi), yalnızca "tamamlanıp
 * sonra arşivlenen kart" penceresi daha geniştir (90 gün): geçmiş haftaların yazar sayımı ve yayına alınanlar eksilmesin.
 * Tekrar çalıştırmak güvenlidir (aynı kayıtlar güncellenir, Trello'da arşivlenen kartlar kapatılır).
 */

export interface ImportResult {
  boardId: string;
  boardName: string;
  cards: number;
  actions: number;
  /** Kart detayları (aşama 4) */
  comments: number;
  checklists: number;
  attachments: number;
  /** Bu aktarımda üretilen bildirim sayısı (aşama 5) */
  notifications: number;
  /** Hareketlerin okunduğu en eski an */
  since: string | null;
  ms: number;
}

/** Aktarımın geriye baktığı yayına alma penceresi (gün) */
export const IMPORT_DONE_WINDOW_DAYS = 90;

export async function importFromTrello(o: { config: Config; repo: Repository; client?: TrelloClient; now?: Date }): Promise<ImportResult[]> {
  const { key, token, boardIds } = requireTrello(o.config);
  if (!boardIds.length) throw new Error('TRELLO_BOARD_IDS boş: aktarılacak pano yok.');
  const client = o.client ?? createTrelloClient({ key, token });
  const now = o.now ?? new Date();
  const opts = snapshotOptions({ ...analyzeOptions(o.config, now, IMPORT_DONE_WINDOW_DAYS) });
  const results: ImportResult[] = [];
  for (const id of boardIds) {
    const t0 = Date.now();
    const snap = await client.fetchSnapshot(id, opts);
    const before = await o.repo.notificationsBefore(snap.board.id);
    const r = await o.repo.importBoard(snap);
    // Açıklama, yorum, kontrol listesi ve ekler (aşama 4): birkaç ek okuma; Trello'ya yine yalnızca GET
    const d = await o.repo.importCardDetails(snap.board.id, await client.fetchCardDetails(id));
    // Bildirimler (aşama 5): yeni yorum, @anma, atanma ve teslim tarihinden; aktarım öncesiyle sonrası karşılaştırılır
    const notifications = await o.repo.generateNotifications(snap.board.id, before, now);
    results.push({ boardId: id, boardName: snap.board.name, cards: r.cards, actions: r.actions, ...d, notifications, since: snap.actionsSince ?? null, ms: Date.now() - t0 });
  }
  return results;
}

export interface Difference {
  /** Raporun hangi bölümü ("özet", "aşama süreleri", "yazar sayımı (bu hafta)"…) */
  section: string;
  trello: string;
  internal: string;
}

export interface Comparison {
  boardId: string;
  boardName: string;
  equal: boolean;
  differences: Difference[];
  /** Karşılaştırılan sayılar (özet: ikisinde de aynı olması gereken) */
  checked: { stages: number; articles: number; writers: number };
}

const brief = (v: unknown): string => {
  const s = JSON.stringify(v) ?? 'yok';
  return s.length > 220 ? `${s.slice(0, 220)}…` : s;
};

/**
 * İki kaynaktan (Trello'dan canlı okuma ve Neon'daki aktarılmış kopya) AYNI seçeneklerle rapor üretip karşılaştırır:
 * analiz (özet, aşamalar, süreler, makale listesi) ve yazar sayımı (bu hafta ve biten hafta). Fark yoksa yeni sistem
 * raporu Trello'dakiyle birebir üretiyor demektir (aşama 2'nin bitiş koşulu).
 */
export async function compareSources(o: { config: Config; repo: Repository; client?: TrelloClient; now?: Date }): Promise<Comparison[]> {
  const { key, token, boardIds } = requireTrello(o.config);
  const client = o.client ?? createTrelloClient({ key, token });
  const now = o.now ?? new Date();
  const days = periodDaysFor(o.config, now);
  const opts = analyzeOptions(o.config, now, days);
  const out: Comparison[] = [];
  for (const id of boardIds) {
    const [t, i] = await Promise.all([client.fetchSnapshot(id, snapshotOptions(opts)), o.repo.boardSnapshot(id, snapshotOptions(opts))]);
    // Hareketlerin okunduğu tarih iki kaynakta aynı olmayabilir (Trello okumayı hattaki en eski karta uzatır); hesap
    // bunu "geçmişten eski" ayrımı için kullanır, o yüzden Trello'nun bildirdiği tarih ikisine de verilir
    const trelloSnap = t;
    const internalSnap = { ...i, actionsSince: t.actionsSince };
    const differences: Difference[] = [];
    const a = analyze(trelloSnap, opts) as unknown as Record<string, unknown>;
    const b = analyze(internalSnap, opts) as unknown as Record<string, unknown>;
    const names: Record<string, string> = {
      totals: 'özet sayıları', stages: 'aşamalar', stageDwell: 'aşama süreleri (ortalama kalma)', stageTimes: 'aşama süreleri (eski)', articles: 'makale listesi',
      completed: 'yayına alınanlar', durations: 'yazar süreleri', stale: 'bekleyenler', returned: 'geri gönderilenler', members: 'kişiler',
    };
    for (const k of Object.keys(a)) {
      if (k === 'historyDays') continue; // yalnızca bilgi (okunan geçmişin uzunluğu)
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) differences.push({ section: names[k] ?? k, trello: brief(a[k]), internal: brief(b[k]) });
    }
    const targets = o.config.writerTargets;
    let writers = 0;
    for (const week of ['current', 'previous'] as const) {
      const wa: WriterScores = scoreWriters(trelloSnap, opts, targets, { timezone: o.config.timezone, week });
      const wb: WriterScores = scoreWriters(internalSnap, opts, targets, { timezone: o.config.timezone, week });
      writers = wa.writers.length;
      if (JSON.stringify(wa) !== JSON.stringify(wb)) {
        const label = week === 'current' ? 'yazar sayımı (bu hafta)' : 'yazar sayımı (biten hafta)';
        differences.push({ section: label, trello: brief(wa.writers.map((w) => [w.name, w.delivered])), internal: brief(wb.writers.map((w) => [w.name, w.delivered])) });
      }
    }
    const stats = analyze(trelloSnap, opts) as BoardStats;
    out.push({
      boardId: id,
      boardName: t.board.name,
      equal: differences.length === 0,
      differences,
      checked: { stages: stats.stageDwell?.stages.length ?? 0, articles: stats.articles?.length ?? 0, writers },
    });
  }
  return out;
}
