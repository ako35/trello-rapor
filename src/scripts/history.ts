import { loadConfig } from '../config.ts';
import { openRepository } from '../db/open.ts';
import { loadDotEnv } from '../env.ts';
import { log } from '../log.ts';

/** Neon arşivindeki son rapor gönderimlerini listeler. */
loadDotEnv();

const STATUS: Record<string, string> = { sent: 'gönderildi', failed: 'HATA', running: 'hazırlanıyor' };

try {
  const config = loadConfig();
  const db = await openRepository(config);
  if (!db) throw new Error('DATABASE_URL tanımlı değil.');
  const runs = await db.repo.recentRuns(20);
  await db.close();
  if (!runs.length) console.log('Henüz rapor gönderilmemiş.');
  const when = new Intl.DateTimeFormat('tr-TR', { timeZone: config.timezone, dateStyle: 'medium', timeStyle: 'short' });
  for (const r of runs) {
    console.log(`${when.format(new Date(r.createdAt)).padEnd(22)} ${r.periodKey.padEnd(16)} ${(STATUS[r.status] ?? r.status).padEnd(13)} ${r.subject ?? r.error ?? ''}`);
  }
} catch (err) {
  log.error('Geçmiş okunamadı', err);
  process.exitCode = 1;
}
