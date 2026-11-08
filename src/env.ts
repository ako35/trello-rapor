import { existsSync } from 'node:fs';

/** Proje kökündeki .env dosyasını (varsa) ortam değişkenlerine yükler. */
export function loadDotEnv(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}
