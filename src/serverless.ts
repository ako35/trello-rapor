import { timingSafeEqual } from 'node:crypto';
import { loadConfig, type Config, type Env } from './config.ts';
import { createDb } from './db/client.ts';
import { migrate } from './db/migrate.ts';
import { Repository } from './db/repository.ts';
import { log } from './log.ts';
import type { Mailer } from './mail/resend.ts';
import { runScheduled } from './run.ts';
import { importFromTrello } from './store/trello-import.ts';
import { withTimeout } from './timeout.ts';
import type { TrelloClient } from './trello/client.ts';

/**
 * Vercel (serverless) modu: süreç yerine Vercel Cron'un her gün tetiklediği, durumsuz tek çağrı.
 *   GET /api/report            -> panel ayarlarına göre bugün gönderim günüyse raporu üretir, gönderir, arşivler
 *   GET /api/report?force=1    -> takvime bakmadan, bu dönem gönderilmiş olsa da hemen gönderir
 * Tüm kalıcı durum Neon'dadır; çağrılar arasında bellekten hiçbir şey beklenmez.
 */
export interface Runtime {
  config: Config;
  repo: Repository;
  client?: TrelloClient;
  mailer?: Mailer;
  now: () => Date;
}

export type Handler = (request: Request) => Promise<Response>;

/** Vercel maxDuration (120 sn) altında kalır: süre aşılırsa anlamlı bir hata döner. */
const WORK_TIMEOUT_MS = 110_000;

const json = (status: number, body: Record<string, unknown>): Response => Response.json(body, { status });
const brief = (err: unknown): string => (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 300);

/** Vercel Cron, CRON_SECRET tanımlıysa her isteğe "Authorization: Bearer <CRON_SECRET>" başlığını kendisi ekler. */
function authorized(request: Request, secret: string | undefined): boolean {
  if (!secret) return false; // gizli anahtar tanımlı değilse uç nokta kapalıdır
  const got = Buffer.from(request.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export function createReportHandler(getRuntime: () => Promise<Runtime>, env: Env = process.env): Handler {
  return async (request) => {
    if (!authorized(request, env.CRON_SECRET)) return json(401, { ok: false, error: 'unauthorized' });

    let rt: Runtime;
    try {
      rt = await getRuntime();
    } catch (err) {
      log.error('Çalışma zamanı hazırlanamadı', err);
      return json(500, { ok: false, error: 'runtime-init-failed', detail: brief(err) });
    }

    const force = new URL(request.url).searchParams.get('force') === '1';
    try {
      const r = await withTimeout(
        runScheduled({
          config: rt.config,
          repo: rt.repo,
          force,
          ignoreSchedule: force,
          writeFiles: false,
          now: rt.now(),
          client: rt.client,
          mailer: rt.mailer,
        }),
        WORK_TIMEOUT_MS,
        'Rapor',
      );
      return json(200, {
        ok: true,
        status: r.status,
        skipped: r.skipped,
        periodKey: r.periodKey,
        subject: r.subject,
        compared: r.compared,
        messageId: r.messageId,
        boards: r.stats.map((s) => ({ name: s.board.name, ...s.totals })),
      });
    } catch (err) {
      // 5xx: Vercel Cron günlüklerinde hata olarak görünür; dönem "failed" kaydıyla yeniden denenebilir kalır.
      log.error('Rapor başarısız', err);
      return json(500, { ok: false, error: 'failed', detail: brief(err) });
    }
  };
}

/**
 * Kendi pano sistemi, aşama 2: GET /api/sync (Authorization: Bearer $CRON_SECRET) Trello'daki panoyu ve hareket geçmişini
 * Neon'a aktarır/yeniler (tek yönlü). Vercel Cron günde bir çağırır (vercel.json); panelden de elle tetiklenebilir.
 */
export function createSyncHandler(getRuntime: () => Promise<Runtime>, env: Env = process.env): Handler {
  return async (request) => {
    if (!authorized(request, env.CRON_SECRET)) return json(401, { ok: false, error: 'unauthorized' });
    try {
      const rt = await getRuntime();
      const r = await withTimeout(importFromTrello({ config: rt.config, repo: rt.repo, client: rt.client, now: rt.now() }), WORK_TIMEOUT_MS, 'Aktarım');
      return json(200, { ok: true, boards: r });
    } catch (err) {
      log.error('Trello aktarımı başarısız', err);
      return json(500, { ok: false, error: 'failed', detail: brief(err) });
    }
  };
}

let runtime: Promise<Runtime> | undefined;

/** Instance başına bir kez kurulur (soğuk başlangıç); sıcak çağrılar aynı bağlantı havuzunu kullanır. */
export function getRuntimeFromEnv(): Promise<Runtime> {
  runtime ??= build().catch((err) => {
    runtime = undefined;
    throw err;
  });
  return runtime;
}

async function build(): Promise<Runtime> {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL tanımlı değil (Vercel → Settings → Environment Variables)');
  const db = createDb(config.databaseUrl);
  await migrate(db);
  return { config, repo: new Repository(db), now: () => new Date() };
}

export const handlers = { report: createReportHandler(getRuntimeFromEnv), sync: createSyncHandler(getRuntimeFromEnv) };
