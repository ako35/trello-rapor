import type { Config } from '../../src/config.ts';
import { openRepository } from '../../src/db/open.ts';
import type { Repository } from '../../src/db/repository.ts';

let db: ReturnType<typeof openRepository> | undefined;

/** Sunucu örneği başına tek bağlantı havuzu; hata olursa bir sonraki istekte yeniden denenir. DATABASE_URL yoksa null. */
export async function repositoryFor(config: Config): Promise<Repository | null> {
  if (!config.databaseUrl) return null;
  db ??= openRepository(config).catch((err) => {
    db = undefined;
    throw err;
  });
  return (await db)?.repo ?? null;
}
