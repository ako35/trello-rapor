import { handlers } from '../../../src/serverless.ts';

/**
 * Kendi pano sistemi, aşama 2: Trello'daki panoyu ve hareket geçmişini Neon'a aktarır/yeniler (tek yönlü).
 * GET /api/sync (Authorization: Bearer $CRON_SECRET); Vercel Cron günde bir çağırır (vercel.json).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
export const GET = handlers.sync;
