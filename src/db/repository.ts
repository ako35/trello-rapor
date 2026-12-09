import { sumTotals, type BoardStats, type Totals } from '../report/analyze.ts';
import type { ReportSettings } from '../settings.ts';
import type { SnapshotOptions } from '../trello/client.ts';
import { boardStatuses, importCardDetails, importSnapshot, loadBoardView, loadCardDetail, loadSnapshot, type BoardStatus, type BoardView, type CardDetail } from '../store/board-store.ts';
import type { CardDetails } from '../trello/client.ts';
import * as accounts from '../store/accounts.ts';
import * as notes from '../store/notifications.ts';
import type { BoardSnapshot } from '../trello/types.ts';
import type { Db } from './client.ts';

export type RunStatus = 'running' | 'sent' | 'failed';

/** Genel bakışta gösterilen raporun son hâli; html yoksa henüz hiç başarıyla hazırlanmamıştır */
export interface PanelReport {
  html: string | null;
  generatedAt: string | null;
  /** Son yenileme başarısız olduysa nedeni (önceki rapor korunur) */
  error: string | null;
  attemptedAt: string;
}

export interface RunSummary {
  id: number;
  periodKey: string;
  status: RunStatus;
  subject: string | null;
  recipients: string[];
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface RunDetail extends RunSummary {
  periodStart: string;
  periodEnd: string;
  periodDays: number;
  html: string | null;
  boards: { boardId: string; boardName: string; totals: Totals }[];
}

export interface TrendPoint {
  id: number;
  periodKey: string;
  periodEnd: string;
  totals: Totals;
}

export interface StartRun {
  periodKey: string;
  start: Date;
  end: Date;
  days: number;
}

export interface FinishRun {
  subject: string;
  recipients: string[];
  messageId: string | null;
  html: string;
  stats: BoardStats[];
}

const DAY = 86_400_000;
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const jsonValue = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

type RunRow = {
  id: string | number;
  period_key: string;
  status: RunStatus;
  subject: string | null;
  recipients: string[] | null;
  error: string | null;
  created_at: unknown;
  finished_at: unknown;
};

const toSummary = (r: RunRow): RunSummary => ({
  id: Number(r.id),
  periodKey: r.period_key,
  status: r.status,
  subject: r.subject,
  recipients: r.recipients ?? [],
  error: r.error,
  createdAt: iso(r.created_at),
  finishedAt: r.finished_at == null ? null : iso(r.finished_at),
});

export class Repository {
  constructor(private readonly db: Db) {}

  /** Kendi pano sistemi: bir panonun rapor görüntüsü (Trello'nunkiyle aynı sözleşme) */
  boardSnapshot(boardId: string, opts: SnapshotOptions): Promise<BoardSnapshot> {
    return loadSnapshot(this.db, boardId, opts);
  }

  /** Kendi pano sistemi: panonun ekran görünümü (salt okunur); aktarılmamışsa null */
  boardView(boardId: string): Promise<BoardView | null> {
    return loadBoardView(this.db, boardId);
  }

  /** Kendi pano sistemi: kart detaylarını (açıklama, yorum, kontrol listesi, ek) yazar; bütün kayıtlar yenilenir */
  importCardDetails(boardId: string, d: CardDetails): Promise<{ comments: number; checklists: number; attachments: number }> {
    return importCardDetails(this.db, boardId, d);
  }

  /** Kendi pano sistemi: bir kartın detayı (salt okunur) */
  cardDetail(cardId: string): Promise<CardDetail | null> {
    return loadCardDetail(this.db, cardId);
  }

  // ----- Kişi hesapları ve bildirimler (aşama 5) -----
  findLoginAccount(username: string) {
    return accounts.findLoginAccount(this.db, username);
  }
  loadAccountUser(accountId: string) {
    return accounts.loadAccountUser(this.db, accountId);
  }
  touchLogin(accountId: string) {
    return accounts.touchLogin(this.db, accountId);
  }
  listMemberAccounts() {
    return accounts.listMemberAccounts(this.db);
  }
  createInvite(memberId: string, now?: Date) {
    return accounts.createInvite(this.db, memberId, now);
  }
  findInvite(token: string, now?: Date) {
    return accounts.findInvite(this.db, token, now);
  }
  acceptInvite(token: string, passwordHash: string, now?: Date) {
    return accounts.acceptInvite(this.db, token, passwordHash, now);
  }
  closeAccount(memberId: string) {
    return accounts.closeAccount(this.db, memberId);
  }
  notificationsBefore(boardId: string) {
    return notes.notificationsBefore(this.db, boardId);
  }
  generateNotifications(boardId: string, before: notes.NotificationBefore, now?: Date) {
    return notes.generateNotifications(this.db, boardId, before, now);
  }
  listNotifications(memberId: string, limit?: number) {
    return notes.listNotifications(this.db, memberId, limit);
  }
  unreadCount(memberId: string) {
    return notes.unreadCount(this.db, memberId);
  }
  markAllRead(memberId: string) {
    return notes.markAllRead(this.db, memberId);
  }

  /** Kendi pano sistemi: aktarılan panoların özeti */
  boardStatuses(): Promise<BoardStatus[]> {
    return boardStatuses(this.db);
  }

  /** Kendi pano sistemi: bir görüntüyü tablolara yazar (Trello'dan aktarım); tekrar çalıştırmak güvenlidir */
  importBoard(snap: BoardSnapshot): Promise<{ cards: number; actions: number }> {
    return importSnapshot(this.db, snap);
  }

  /** Kilit boştaysa (ya da süresi dolmuşsa) alır. Çökmüş bir çağrının kilidi süre dolunca kendiliğinden düşer. */
  async tryAcquireLock(name: string, leaseSeconds: number): Promise<boolean> {
    const { rows } = await this.db.query<{ name: string }>(
      `INSERT INTO job_locks (name, locked_until) VALUES ($1, now() + ($2::float8 * interval '1 second'))
       ON CONFLICT (name) DO UPDATE SET locked_until = EXCLUDED.locked_until
         WHERE job_locks.locked_until < now()
       RETURNING name`,
      [name, leaseSeconds],
    );
    return rows.length > 0;
  }

  async releaseLock(name: string): Promise<void> {
    await this.db.query('UPDATE job_locks SET locked_until = now() WHERE name = $1', [name]);
  }

  async findRun(periodKey: string): Promise<{ id: number; status: RunStatus } | null> {
    const { rows } = await this.db.query<{ id: string | number; status: RunStatus }>(
      'SELECT id, status FROM report_runs WHERE period_key = $1',
      [periodKey],
    );
    const r = rows[0];
    return r ? { id: Number(r.id), status: r.status } : null;
  }

  /** Dönem kaydını açar; aynı dönemin başarısız (ya da --force ile yinelenen) kaydını sıfırlayıp yeniden kullanır. */
  async startRun(r: StartRun): Promise<number> {
    const { rows } = await this.db.query<{ id: string | number }>(
      `INSERT INTO report_runs (period_key, period_start, period_end, period_days, status)
       VALUES ($1, $2, $3, $4, 'running')
       ON CONFLICT (period_key) DO UPDATE SET
         period_start = EXCLUDED.period_start, period_end = EXCLUDED.period_end, period_days = EXCLUDED.period_days,
         status = 'running', subject = NULL, message_id = NULL, error = NULL, html = NULL,
         created_at = now(), finished_at = NULL
       RETURNING id`,
      [r.periodKey, r.start.toISOString(), r.end.toISOString(), r.days],
    );
    return Number(rows[0]!.id);
  }

  /** İstatistikler önce yazılır, durum en son "sent" olur: "sent" görünen her kaydın istatistiği eksiksizdir. */
  async finishRun(id: number, r: FinishRun): Promise<void> {
    await this.db.query('DELETE FROM board_stats WHERE run_id = $1', [id]);
    for (const s of r.stats) {
      await this.db.query(
        'INSERT INTO board_stats (run_id, board_id, board_name, totals, stats) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)',
        [id, s.board.id, s.board.name, JSON.stringify(s.totals), JSON.stringify(s)],
      );
    }
    await this.db.query(
      `UPDATE report_runs SET status = 'sent', subject = $2, recipients = $3, message_id = $4, html = $5, finished_at = now()
       WHERE id = $1`,
      [id, r.subject, r.recipients, r.messageId, r.html],
    );
  }

  async failRun(id: number, error: string): Promise<void> {
    await this.db.query(
      `UPDATE report_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`,
      [id, error.slice(0, 2000)],
    );
  }

  /**
   * Karşılaştırma tabanı: her pano için, bu dönemin başlangıcına en yakın tarihte biten gönderilmiş rapor
   * (aynı dönem uzunluğunda, ± yarım dönem toleransla). Böylece "geçen hafta" gerçekten bir önceki haftadır;
   * aynı gün yapılan bir deneme gönderimi taban alınmaz.
   */
  async previousTotals(boardIds: string[], periodStart: Date, days: number): Promise<Map<string, Totals>> {
    if (!boardIds.length) return new Map();
    const half = (days * DAY) / 2;
    const { rows } = await this.db.query<{ board_id: string; totals: Totals | string }>(
      `SELECT DISTINCT ON (bs.board_id) bs.board_id, bs.totals
         FROM board_stats bs JOIN report_runs r ON r.id = bs.run_id
        WHERE r.status = 'sent' AND r.period_days BETWEEN $1 - 3 AND $1 + 3 AND bs.board_id = ANY($2::text[])
          AND r.period_end BETWEEN $3 AND $4
        ORDER BY bs.board_id, abs(extract(epoch FROM (r.period_end - $5::timestamptz))) ASC`,
      [
        days,
        boardIds,
        new Date(periodStart.getTime() - half).toISOString(),
        new Date(periodStart.getTime() + half).toISOString(),
        periodStart.toISOString(),
      ],
    );
    return new Map(rows.map((r) => [r.board_id, typeof r.totals === 'string' ? (JSON.parse(r.totals) as Totals) : r.totals]));
  }

  async recentRuns(limit = 20): Promise<RunSummary[]> {
    const { rows } = await this.db.query<RunRow>(
      `SELECT id, period_key, status, subject, recipients, error, created_at, finished_at
         FROM report_runs ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map(toSummary);
  }

  /** Tek bir gönderimin ayrıntısı ve arşivlenmiş HTML'i (panelde görüntülemek için). */
  async getRun(id: number): Promise<RunDetail | null> {
    const { rows } = await this.db.query<RunRow & { period_start: unknown; period_end: unknown; period_days: number; html: string | null }>(
      `SELECT id, period_key, status, subject, recipients, error, created_at, finished_at, period_start, period_end, period_days, html
         FROM report_runs WHERE id = $1`,
      [id],
    );
    const r = rows[0];
    if (!r) return null;
    const boards = await this.db.query<{ board_id: string; board_name: string; totals: unknown }>(
      'SELECT board_id, board_name, totals FROM board_stats WHERE run_id = $1 ORDER BY board_name',
      [id],
    );
    return {
      ...toSummary(r),
      periodStart: iso(r.period_start),
      periodEnd: iso(r.period_end),
      periodDays: Number(r.period_days),
      html: r.html,
      boards: boards.rows.map((b) => ({ boardId: b.board_id, boardName: b.board_name, totals: jsonValue<Totals>(b.totals) })),
    };
  }

  /** Son gönderilen raporların (tüm panoların toplamı) özet sayıları, eskiden yeniye. */
  async trend(limit = 8): Promise<TrendPoint[]> {
    const { rows } = await this.db.query<{ id: string | number; period_key: string; period_end: unknown; totals: unknown }>(
      `SELECT r.id, r.period_key, r.period_end, json_agg(bs.totals) AS totals
         FROM report_runs r JOIN board_stats bs ON bs.run_id = r.id
        WHERE r.status = 'sent'
        GROUP BY r.id ORDER BY r.period_end DESC LIMIT $1`,
      [limit],
    );
    return rows
      .map((r) => ({
        id: Number(r.id),
        periodKey: r.period_key,
        periodEnd: iso(r.period_end),
        totals: sumTotals(jsonValue<Totals[]>(r.totals).map((totals) => ({ totals }))),
      }))
      .reverse();
  }

  async getSettings(): Promise<Partial<ReportSettings> | null> {
    const { rows } = await this.db.query<{ value: unknown }>("SELECT value FROM settings WHERE key = 'report'");
    return rows[0] ? jsonValue<Partial<ReportSettings>>(rows[0].value) : null;
  }

  /** Ayarların panelden en son kaydedildiği an; hiç kaydedilmediyse null */
  async getSettingsChangedAt(): Promise<string | null> {
    const { rows } = await this.db.query<{ updated_at: unknown }>("SELECT updated_at FROM settings WHERE key = 'report'");
    return rows[0] ? iso(rows[0].updated_at) : null;
  }

  /** Genel bakış raporu. withHtml false ise yalnızca zaman ve hata bilgisi okunur (sayfanın yenisini beklerken sorduğu durum). */
  async getPanelReport(withHtml = true): Promise<PanelReport | null> {
    const { rows } = await this.db.query<{ html: string | null; generated_at: unknown; error: string | null; attempted_at: unknown }>(
      `SELECT ${withHtml ? 'html' : 'NULL::text AS html'}, generated_at, error, attempted_at FROM panel_reports WHERE key = 'genel'`,
    );
    const r = rows[0];
    if (!r) return null;
    return { html: r.html, generatedAt: r.generated_at == null ? null : iso(r.generated_at), error: r.error, attemptedAt: iso(r.attempted_at) };
  }

  /** Yeni raporu kaydeder: önceki raporun yerine geçer, hata temizlenir. */
  async savePanelReport(html: string, at: Date): Promise<void> {
    await this.db.query(
      `INSERT INTO panel_reports (key, html, generated_at, error, attempted_at) VALUES ('genel', $1, $2, NULL, $2)
       ON CONFLICT (key) DO UPDATE SET html = EXCLUDED.html, generated_at = EXCLUDED.generated_at, error = NULL, attempted_at = EXCLUDED.attempted_at`,
      [html, at.toISOString()],
    );
  }

  /** Başarısız yenilemeyi kaydeder; önceki rapor (varsa) olduğu gibi kalır. */
  async failPanelReport(error: string, at: Date): Promise<void> {
    await this.db.query(
      `INSERT INTO panel_reports (key, error, attempted_at) VALUES ('genel', $1, $2)
       ON CONFLICT (key) DO UPDATE SET error = EXCLUDED.error, attempted_at = EXCLUDED.attempted_at`,
      [error.slice(0, 1000), at.toISOString()],
    );
  }

  async saveSettings(s: ReportSettings): Promise<void> {
    await this.db.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('report', $1::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify(s)],
    );
  }
}
