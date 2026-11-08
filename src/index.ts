import cron from 'node-cron';
import { loadConfig } from './config.ts';
import { openRepository } from './db/open.ts';
import { loadDotEnv } from './env.ts';
import { log } from './log.ts';
import { mailSettings, runScheduled } from './run.ts';
import { describeSchedule } from './schedule.ts';
import { applySettings } from './settings.ts';

/**
 * Sürekli çalışan mod (yerel bilgisayar / sunucu). Her gün REPORT_HOUR'da uyanır; panel ayarlarına
 * (ya da .env'e) göre bugün gönderim günüyse raporu üretip gönderir. Vercel'de bu dosya kullanılmaz.
 *   npm run dev            -> geliştirme (dosya değişince yeniden başlar)
 *   npm run build && npm start
 */
async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const db = await openRepository(config);
  const effective = applySettings(config, db ? await db.repo.getSettings() : null);

  try {
    mailSettings(effective);
  } catch (err) {
    log.warn('E-posta ayarları eksik: gönderim günü geldiğinde rapor gönderilemeyecek', err);
  }

  const job = async (ignoreSchedule = false): Promise<void> => {
    try {
      const r = await runScheduled({ config, repo: db?.repo, ignoreSchedule });
      if (r.skipped) log.info(`Rapor atlandı: ${r.skipped} (${r.periodKey})`);
    } catch (err) {
      log.error('Zamanlanmış rapor başarısız', err);
    }
  };

  const task = cron.schedule(`0 ${config.sendHour} * * *`, () => job(), {
    timezone: config.timezone,
    name: 'trello-report',
    noOverlap: true,
  });

  const shutdown = (signal: string): void => {
    log.info(`${signal} alındı, kapatılıyor...`);
    void task.stop();
    void (db?.close() ?? Promise.resolve()).finally(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  log.info(
    `Trello raporu çalışıyor | ${describeSchedule(effective)} (${config.timezone}) | panolar: ${effective.boardIds.join(', ') || '(seçilmemiş)'} | arşiv ve panel ayarları: ${db ? 'Neon' : 'yok (.env)'}`,
  );

  if (process.argv.includes('--now')) await job(true);
}

main().catch((err) => {
  log.error('Başlatılamadı', err);
  process.exit(1);
});
