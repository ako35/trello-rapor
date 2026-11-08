import { loadConfig } from '../config.ts';
import { openRepository } from '../db/open.ts';
import { loadDotEnv } from '../env.ts';
import { log } from '../log.ts';
import { runReport } from '../run.ts';
import { applySettings } from '../settings.ts';

/**
 * Raporu hemen oluşturup gönderir. Panelde kaydedilen ayarlar (panolar, alıcılar…) kullanılır.
 *   npm run send                          -> alıcılara gönderir (DATABASE_URL varsa Neon'a arşivler)
 *   npm run send -- --force               -> bu dönem gönderilmiş olsa da yeniden gönderir
 *   npm run send -- --test ben@ornek.com  -> yalnızca bu adrese, "[Test]" konusuyla; arşivlenmez
 *   npm run send -- --demo                -> örnek veriyle (--test ile birlikte kullanılabilir)
 */
loadDotEnv();
const args = process.argv.slice(2);
const demo = args.includes('--demo');
const testIdx = args.indexOf('--test');
const testTo = testIdx >= 0 ? (args[testIdx + 1] ?? '').split(',').map((s) => s.trim()).filter((s) => s && !s.startsWith('--')) : undefined;
let db: Awaited<ReturnType<typeof openRepository>> = null;

try {
  const env = loadConfig();
  db = demo ? null : await openRepository(env);
  const config = applySettings(env, db ? await db.repo.getSettings() : null);
  if (testIdx >= 0 && !testTo?.length) throw new Error('--test için bir adres yazın: npm run send -- --test ben@ornek.com');
  if (!demo && !db && !testTo) log.warn('DATABASE_URL tanımlı değil: rapor arşivlenmeyecek ve aynı dönemin tekrar gönderimi engellenmeyecek');
  const result = await runReport({ config, demo, send: true, testTo, force: args.includes('--force'), repo: db?.repo });
  if (result.skipped === 'already-sent') console.log(`\nBu dönemin (${result.periodKey}) raporu zaten gönderilmiş. Yeniden göndermek için: npm run send -- --force`);
  else if (result.skipped === 'busy') console.log('\nAynı rapor şu an başka bir yerde hazırlanıyor; birkaç dakika sonra tekrar deneyin.');
  else console.log(`\n${testTo ? `Test e-postası gönderildi (${testTo.join(', ')})` : 'Gönderildi'}: ${result.subject}`);
} catch (err) {
  log.error('Rapor gönderilemedi', err);
  process.exitCode = 1;
} finally {
  await db?.close();
}
