import { loadConfig } from '../config.ts';
import { openRepository } from '../db/open.ts';
import { loadDotEnv } from '../env.ts';
import { log } from '../log.ts';
import { runReport } from '../run.ts';
import { applySettings } from '../settings.ts';

/**
 * Raporu oluşturur ve dosyaya yazar, e-posta GÖNDERMEZ ve arşive yazmaz.
 *   npm run preview        -> gerçek Trello verisiyle (DATABASE_URL varsa önceki dönemle karşılaştırır)
 *   npm run demo           -> örnek veriyle (Trello bilgisi gerekmez)
 */
loadDotEnv();
const demo = process.argv.includes('--demo');
let db: Awaited<ReturnType<typeof openRepository>> = null;

try {
  const env = loadConfig();
  db = demo ? null : await openRepository(env);
  const config = applySettings(env, db ? await db.repo.getSettings() : null);
  const result = await runReport({ config, demo, repo: db?.repo });
  const t = result.stats.reduce(
    (acc, s) => ({ completed: acc.completed + s.totals.completed, advanced: acc.advanced + (s.totals.advanced ?? 0), stale: acc.stale + s.totals.stale }),
    { completed: 0, advanced: 0, stale: 0 },
  );
  console.log(`\nKonu: ${result.subject}`);
  console.log(`Yayına alınan: ${t.completed} · İlerleyen: ${t.advanced} · Uzun süredir bekleyen: ${t.stale} · Önceki dönemle karşılaştırma: ${result.compared ? 'var' : 'yok'}`);
  console.log(`Tarayıcıda açın: ${result.htmlPath}`);
} catch (err) {
  log.error('Rapor oluşturulamadı', err);
  process.exitCode = 1;
} finally {
  await db?.close();
}
