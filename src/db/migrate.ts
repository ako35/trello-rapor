import type { Db } from './client.ts';
import { SCHEMA_SQL } from './schema.ts';

/** Şema idempotent olduğundan her açılışta/soğuk başlangıçta çalıştırmak güvenlidir. */
export async function migrate(db: Db): Promise<void> {
  await db.exec(SCHEMA_SQL);
}
