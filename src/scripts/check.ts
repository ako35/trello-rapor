import { loadConfig } from '../config.ts';
import { openRepository } from '../db/open.ts';
import { runDiagnostics, type CheckStatus } from '../diagnostics.ts';
import { loadDotEnv } from '../env.ts';
import { applySettings } from '../settings.ts';

/**
 * Kurulum kontrolü: Trello, Resend (alan adı + DKIM/DMARC), Neon, şifreler ve takvim.
 * Hiçbir şey göndermez, hiçbir şey yazmaz. Bir hata varsa çıkış kodu 1 olur.
 *   npm run check
 */
loadDotEnv();
const ICON: Record<CheckStatus, string> = { ok: '✓', warn: '!', fail: '✗' };

let close: (() => Promise<void>) | undefined;
try {
  const env = loadConfig();
  let dbError: string | null = null;
  let db = null;
  try {
    db = await openRepository(env);
    close = db?.close;
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
  }
  const config = applySettings(env, db ? await db.repo.getSettings() : null);
  const checks = await runDiagnostics(config, { env: process.env, repo: db?.repo ?? null, dbError });

  let group = '';
  for (const c of checks) {
    if (c.group !== group) {
      group = c.group;
      console.log(`\n${group}`);
    }
    console.log(`  ${ICON[c.status]} ${c.title} — ${c.detail}`);
  }
  const fails = checks.filter((c) => c.status === 'fail').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  console.log(`\n${fails ? `${fails} hata` : 'Hata yok'}${warns ? `, ${warns} uyarı` : ''}.`);
  if (fails) process.exitCode = 1;
} catch (err) {
  console.error(`Kontrol yapılamadı: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await close?.();
}
