import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Db } from '../src/db/client.ts';
import { Repository } from '../src/db/repository.ts';
import { runReport } from '../src/run.ts';
import { createReportHandler, type Runtime } from '../src/serverless.ts';
import { createTestDb, fakeMailer, fakeTrello, sendConfig } from './helpers.ts';

const DAY = 86_400_000;
const MONDAY = new Date('2026-11-09T06:00:00Z'); // Pazartesi 09:00 İstanbul
const SECRET = 'testGizliAnahtar1234';

describe('Neon arşivi', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
  });
  after(() => db.close());
  beforeEach(async () => {
    await db.exec('TRUNCATE report_runs, board_stats, job_locks RESTART IDENTITY CASCADE');
  });

  const send = (now: Date, over: { force?: boolean; mailer?: ReturnType<typeof fakeMailer> } = {}) =>
    runReport({
      config: sendConfig(),
      repo,
      send: true,
      writeFiles: false,
      now,
      client: fakeTrello(() => now),
      mailer: over.mailer ?? fakeMailer(),
      force: over.force,
    });

  it('gönderilen raporu istatistikleriyle arşivler', async () => {
    const r = await send(MONDAY);
    assert.equal(r.status, 'sent');
    assert.equal(r.periodKey, '2026-11-09~7g');
    assert.equal(r.compared, false, 'ilk raporda karşılaştırma yok');

    const runs = await repo.recentRuns();
    assert.equal(runs.length, 1);
    assert.equal(runs[0]!.status, 'sent');
    assert.deepEqual(runs[0]!.recipients, ['ekip@ornek.com']);
    const { rows } = await db.query<{ board_id: string; totals: { completed: number } }>('SELECT board_id, totals FROM board_stats');
    assert.deepEqual(rows.map((x) => [x.board_id, x.totals.completed]), [['demo-board', 4]]);
  });

  it('aynı dönemi ikinci kez göndermez; --force ile gönderir', async () => {
    const mailer = fakeMailer();
    await send(MONDAY, { mailer });
    const again = await send(new Date(MONDAY.getTime() + 3_600_000), { mailer }); // aynı gün, bir saat sonra
    assert.equal(again.status, 'skipped');
    assert.equal(again.skipped, 'already-sent');
    assert.equal(mailer.sent.length, 1);

    const forced = await send(new Date(MONDAY.getTime() + 7_200_000), { mailer, force: true });
    assert.equal(forced.status, 'sent');
    assert.equal(mailer.sent.length, 2);
    assert.equal((await repo.recentRuns()).length, 1, 'aynı dönem kaydı yeniden kullanılır');
  });

  it('bir hafta sonraki rapor geçen haftayla karşılaştırılır', async () => {
    await send(MONDAY);
    const next = await send(new Date(MONDAY.getTime() + 7 * DAY));
    assert.equal(next.compared, true);
    const mailer = fakeMailer();
    await send(new Date(MONDAY.getTime() + 14 * DAY), { mailer });
    // Karşılaştırma arşive yazılır; Özet'teki değişim okları kullanıcı isteğiyle kaldırıldı
    assert.ok(!mailer.sent[0]!.html.includes('Oklar') && !mailer.sent[0]!.html.includes('▲'));
  });

  it('aynı gün yapılan deneme gönderimini "geçen hafta" saymaz', async () => {
    await send(new Date(MONDAY.getTime() - 2 * DAY)); // cumartesi deneme
    const r = await send(MONDAY);
    assert.equal(r.compared, false);
  });

  it('gönderim hatasını kaydeder, aynı dönem sonra yeniden denenebilir', async () => {
    const failing = fakeMailer(() => new Error('E-posta gönderilemedi (503)'));
    await assert.rejects(send(MONDAY, { mailer: failing }), /503/);
    const failed = await repo.recentRuns();
    assert.equal(failed[0]!.status, 'failed');
    assert.match(failed[0]!.error ?? '', /503/);

    const retry = await send(new Date(MONDAY.getTime() + 600_000));
    assert.equal(retry.status, 'sent');
    assert.equal((await repo.recentRuns())[0]!.status, 'sent');
  });

  it('aynı rapor başka bir çağrıda hazırlanıyorsa atlar', async () => {
    assert.equal(await repo.tryAcquireLock('report:2026-11-09~7g', 60), true);
    const mailer = fakeMailer();
    const r = await send(MONDAY, { mailer });
    assert.equal(r.skipped, 'busy');
    assert.equal(mailer.sent.length, 0);
    await repo.releaseLock('report:2026-11-09~7g');
    assert.equal((await send(MONDAY, { mailer })).status, 'sent');
  });

  it('test e-postası yalnızca verilen adrese "[Test]" konusuyla gider, arşive ve korumaya dokunmaz', async () => {
    const mailer = fakeMailer();
    const r = await runReport({ config: sendConfig({ REPORT_TO: '' }), repo, testTo: ['ben@ornek.com'], writeFiles: false, now: MONDAY, client: fakeTrello(() => MONDAY), mailer });
    assert.equal(r.status, 'sent');
    assert.deepEqual(mailer.sent[0]!.to, ['ben@ornek.com']);
    assert.match(mailer.sent[0]!.subject, /^\[Test\] /);
    assert.equal((await repo.recentRuns()).length, 0);
    assert.equal((await send(MONDAY)).status, 'sent', 'gerçek gönderim engellenmez');
    await assert.rejects(
      runReport({ config: sendConfig(), repo, testTo: ['adres-degil'], writeFiles: false, now: MONDAY, client: fakeTrello(() => MONDAY), mailer }),
      /adres-degil/,
    );
  });

  it('önizleme ve test gönderimi arşive yazmaz', async () => {
    await runReport({ config: sendConfig(), repo, writeFiles: false, now: MONDAY, client: fakeTrello(() => MONDAY) });
    await runReport({ config: sendConfig(), repo, testTo: ['ben@ornek.com'], writeFiles: false, now: MONDAY, client: fakeTrello(() => MONDAY), mailer: fakeMailer() });
    assert.equal((await repo.recentRuns()).length, 0);
  });
});

describe('Vercel uç noktası (/api/report)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
  });
  after(() => db.close());
  beforeEach(async () => {
    await db.exec('TRUNCATE report_runs, board_stats, job_locks RESTART IDENTITY CASCADE');
  });

  const runtime = (mailer = fakeMailer()): Runtime => ({
    config: sendConfig(),
    repo,
    client: fakeTrello(() => MONDAY),
    mailer,
    now: () => MONDAY,
  });
  const call = (handler: ReturnType<typeof createReportHandler>, auth?: string, query = ''): Promise<Response> =>
    handler(new Request(`https://ornek.vercel.app/api/report${query}`, { headers: auth ? { authorization: auth } : {} }));

  it('gizli anahtar yoksa ya da yanlışsa 401 döner', async () => {
    const mailer = fakeMailer();
    const handler = createReportHandler(async () => runtime(mailer), { CRON_SECRET: SECRET });
    assert.equal((await call(handler)).status, 401);
    assert.equal((await call(handler, 'Bearer yanlis')).status, 401);
    const closed = createReportHandler(async () => runtime(mailer), {});
    assert.equal((await call(closed, 'Bearer ')).status, 401, 'CRON_SECRET tanımsızsa uç nokta kapalı');
    assert.equal(mailer.sent.length, 0);
  });

  it('raporu gönderir, Cron tekrarında ikinciyi atlar, force=1 ile yeniden gönderir', async () => {
    const mailer = fakeMailer();
    const handler = createReportHandler(async () => runtime(mailer), { CRON_SECRET: SECRET });

    const first = await call(handler, `Bearer ${SECRET}`);
    assert.equal(first.status, 200);
    const body = (await first.json()) as { status: string; boards: { name: string; completed: number }[] };
    assert.equal(body.status, 'sent');
    assert.deepEqual(body.boards.map((b) => [b.name, b.completed]), [['Makale Üretim Panosu', 4]]);

    const dup = (await (await call(handler, `Bearer ${SECRET}`)).json()) as { skipped: string };
    assert.equal(dup.skipped, 'already-sent');
    assert.equal(mailer.sent.length, 1);

    const forced = (await (await call(handler, `Bearer ${SECRET}`, '?force=1')).json()) as { status: string };
    assert.equal(forced.status, 'sent');
    assert.equal(mailer.sent.length, 2);
  });

  it('hata durumunda 500 ve kısa açıklama döner', async () => {
    const handler = createReportHandler(async () => runtime(fakeMailer(() => new Error('E-posta gönderilemedi (403): The domain is not verified.'))), {
      CRON_SECRET: SECRET,
    });
    const res = await call(handler, `Bearer ${SECRET}`);
    assert.equal(res.status, 500);
    assert.match(((await res.json()) as { detail: string }).detail, /domain is not verified/);

    const broken = createReportHandler(async () => {
      throw new Error('DATABASE_URL tanımlı değil');
    }, { CRON_SECRET: SECRET });
    const res2 = await call(broken, `Bearer ${SECRET}`);
    assert.equal(res2.status, 500);
    assert.equal(((await res2.json()) as { error: string }).error, 'runtime-init-failed');
  });
});
