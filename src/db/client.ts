import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { log } from '../log.ts';

/** Repository'nin ihtiyaç duyduğu asgari arayüz: pg.Pool ve (testlerde) PGlite ile uyumlu. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<{ rows: T[] }>;
  /** Parametresiz, çok ifadeli SQL (migrasyon). */
  exec(sql: string): Promise<void>;
}

export interface ClosableDb extends Db {
  end(): Promise<void>;
}

const CONNECTION_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNREFUSED', '57P01', '57P03', '08006', '08003', '08001']);

/** Neon'un boşta kalan compute'u askıya alması gibi bağlantı kopmaları geçicidir; SQL hataları değildir. */
function isConnectionError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return CONNECTION_CODES.has(e.code ?? '') || /Connection terminated|connection.*(closed|reset)/i.test(e.message ?? '');
}

async function retryOnConnectionError<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isConnectionError(err) || attempt >= 3) throw err;
      await sleep(500 * attempt);
    }
  }
}

/**
 * pg 8'de sslmode=require sertifikayı da doğrular (verify-full); pg 9'da libpq semantiğine döneceği için doğrulamayı
 * bırakacak. Neon herkese açık bir sertifika sunduğundan her zaman doğrulamalı bağlanıyoruz ve bunu açıkça yazıyoruz
 * (aksi hâlde sürüm yükseltmesi sessizce güvenliği düşürür).
 */
export function withVerifiedTls(connectionString: string): string {
  return connectionString.replace(/([?&]sslmode=)(require|prefer|verify-ca)(?=&|$)/, '$1verify-full');
}

export function createDb(connectionString: string): ClosableDb {
  const pool = new pg.Pool({
    connectionString: withVerifiedTls(connectionString),
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
  });
  // Boştaki bağlantı koparsa süreç çökmesin; havuz bir sonraki sorguda yeniden bağlanır.
  pool.on('error', (err) => log.warn('Postgres havuzunda boşta bağlantı hatası (yeniden bağlanılacak)', err));

  return {
    query: async <T>(sql: string, params?: readonly unknown[]) => {
      const res = await retryOnConnectionError(() => pool.query(sql, params as unknown[] | undefined));
      return { rows: res.rows as T[] };
    },
    exec: async (sql: string) => {
      await retryOnConnectionError(() => pool.query(sql));
    },
    end: () => pool.end(),
  };
}
