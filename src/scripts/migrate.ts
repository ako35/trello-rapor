import { loadConfig } from '../config.ts';
import { openRepository } from '../db/open.ts';
import { loadDotEnv } from '../env.ts';
import { log } from '../log.ts';

/** Şemayı Neon'a uygular ve bağlantıyı doğrular (uygulama açılışta da kendiliğinden yapar). */
loadDotEnv();

try {
  const db = await openRepository(loadConfig());
  if (!db) throw new Error('DATABASE_URL tanımlı değil. Neon konsolundan bağlantı dizesini alıp .env dosyasına ekleyin.');
  const runs = await db.repo.recentRuns(1);
  await db.close();
  console.log(`Şema hazır. Bağlantı çalışıyor${runs.length ? `; son rapor: ${runs[0]!.periodKey} (${runs[0]!.status})` : '; henüz rapor kaydı yok'}.`);
} catch (err) {
  log.error('Migrasyon başarısız', err);
  process.exitCode = 1;
}
