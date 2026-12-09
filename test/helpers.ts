import { PGlite } from '@electric-sql/pglite';
import { loadConfig, type Config } from '../src/config.ts';
import type { Db } from '../src/db/client.ts';
import { migrate } from '../src/db/migrate.ts';
import { demoSnapshot } from './fixture.ts';
import type { MailMessage, Mailer } from '../src/mail/resend.ts';
import type { TrelloClient } from '../src/trello/client.ts';

/** Gerçek Postgres (WASM). Neon'a bağlanmadan SQL'i ve şemayı doğrular. */
export async function createTestDb(): Promise<Db & { close(): Promise<void> }> {
  const pg = new PGlite();
  const db = {
    query: (sql: string, params?: readonly unknown[]) => pg.query(sql, params as unknown[] | undefined) as never,
    exec: async (sql: string) => {
      await pg.exec(sql);
    },
    close: () => pg.close(),
  } as Db & { close(): Promise<void> };
  await migrate(db);
  return db;
}

/** Gönderime hazır, eksiksiz ayarlar. */
export function sendConfig(over: Record<string, string> = {}): Config {
  return loadConfig({
    TRELLO_API_KEY: 'k',
    TRELLO_TOKEN: 't',
    TRELLO_BOARD_IDS: 'demo',
    RESEND_API_KEY: 're_test',
    REPORT_FROM: 'Rapor <rapor@ornek.com>',
    REPORT_TO: 'ekip@ornek.com',
    ...over,
  });
}

/** Trello yerine örnek panoyu (çağrı anına göre) döndüren sahte istemci. */
export function fakeTrello(now: () => Date): TrelloClient & { calls: number } {
  const client = {
    calls: 0,
    get: async () => {
      throw new Error('kullanılmamalı');
    },
    myBoards: async () => [],
    fetchCardDetails: async () => ({ descriptions: [], attachments: [], checklists: [], comments: [] }),
    fetchSnapshot: async () => {
      client.calls++;
      return demoSnapshot(now());
    },
  };
  return client as unknown as TrelloClient & { calls: number };
}

export function fakeMailer(fail?: () => Error | null): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return {
    live: true,
    sent,
    send: async (m) => {
      const err = fail?.();
      if (err) throw err;
      sent.push(m);
      return { id: `msg_${sent.length}` };
    },
  };
}
