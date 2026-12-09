import { loadConfig, type Config } from '../../src/config.ts';
import type { Repository } from '../../src/db/repository.ts';
import { applySettings, settingsFromConfig, type ReportSettings } from '../../src/settings.ts';
import { repositoryFor } from './db.ts';
import { requireLogin } from './auth.ts';

export type Panel =
  | { ok: false; error: string }
  | {
      ok: true;
      /** Yalnızca ortam değişkenlerinden okunan ayarlar */
      env: Config;
      /** Panelde kaydedilen ayarlar uygulanmış hâli: rapor bununla üretilir */
      config: Config;
      settings: ReportSettings;
      repo: Repository | null;
      /** Neon tanımlı ama bağlanılamadıysa nedeni */
      dbError: string | null;
    };


const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Oturumu denetler; ayarları ve (varsa) Neon bağlantısını hazırlar. */
export async function panel(): Promise<Panel> {
  await requireLogin();
  let env: Config;
  try {
    env = loadConfig();
  } catch (err) {
    return { ok: false, error: message(err) };
  }
  let repo: Repository | null = null;
  let dbError: string | null = null;
  try {
    repo = await repositoryFor(env);
  } catch (err) {
    dbError = message(err);
  }
  let saved = null;
  if (repo) {
    try {
      saved = await repo.getSettings();
    } catch (err) {
      dbError = message(err);
      repo = null;
    }
  }
  const config = applySettings(env, saved);
  return { ok: true, env, config, settings: settingsFromConfig(config), repo, dbError };
}
