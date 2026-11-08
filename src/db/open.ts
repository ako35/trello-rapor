import type { Config } from '../config.ts';
import { createDb } from './client.ts';
import { migrate } from './migrate.ts';
import { Repository } from './repository.ts';

/** DATABASE_URL tanımlıysa Neon'a bağlanır ve şemayı kurar; tanımlı değilse null (arşivsiz çalışma). */
export async function openRepository(config: Config): Promise<{ repo: Repository; close: () => Promise<void> } | null> {
  if (!config.databaseUrl) return null;
  const db = createDb(config.databaseUrl);
  try {
    await migrate(db);
  } catch (err) {
    await db.end().catch(() => undefined);
    throw err;
  }
  return { repo: new Repository(db), close: () => db.end() };
}
