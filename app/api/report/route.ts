import { handlers } from '../../../src/serverless.ts';

/**
 * Otomatik gönderim: GET /api/report (Authorization: Bearer $CRON_SECRET).
 * Vercel Cron her gün çağırır (vercel.json); panel ayarlarındaki gün değilse hiçbir şey yapmaz.
 * GET /api/report?force=1 -> takvime bakmadan hemen gönderir.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
export const GET = handlers.report;
