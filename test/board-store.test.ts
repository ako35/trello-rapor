import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import type { Db } from '../src/db/client.ts';
import { Repository } from '../src/db/repository.ts';
import { analyze, analyzeOptions, createdAtFromId, snapshotOptions } from '../src/report/analyze.ts';
import { scoreWriters } from '../src/report/writers.ts';
import { runReport } from '../src/run.ts';
import { createSyncHandler } from '../src/serverless.ts';
import { newId } from '../src/store/board-store.ts';
import { compareSources, importFromTrello } from '../src/store/trello-import.ts';
import { demoSnapshot } from './fixture.ts';
import { createTestDb, fakeTrello, sendConfig } from './helpers.ts';

const NOW = new Date('2026-11-07T09:00:00Z');

describe('kendi pano sistemi: temel (aşama 1)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  const snap = demoSnapshot(NOW);
  const config = loadConfig({ DATA_SOURCE: 'internal', TRELLO_BOARD_IDS: snap.board.id });
  const opts = analyzeOptions(config, NOW, 7);

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
  });
  after(() => db.close());

  it('kimlik Trello biçiminde: 24 hane, ilk 8 hane Unix saniyesi (analiz oluşturulma anını buradan okur)', () => {
    const id = newId(new Date('2026-11-07T09:00:00Z'));
    assert.match(id, /^[0-9a-f]{24}$/);
    assert.equal(createdAtFromId(id), Date.parse('2026-11-07T09:00:00Z'));
    assert.notEqual(newId(NOW), newId(NOW), 'her çağrıda farklı');
  });

  it('aktarım: örnek pano tablolara yazılır; tekrar çalıştırmak güvenli (aynı kayıtlar, çoğalma yok)', async () => {
    const a = await repo.importBoard(snap);
    assert.equal(a.cards, snap.cards.length);
    const count = async (t: string): Promise<number> => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`)).rows[0]!.n);
    const before = [await count('board_cards'), await count('card_actions'), await count('card_members')];
    await repo.importBoard(snap);
    assert.deepEqual([await count('board_cards'), await count('card_actions'), await count('card_members')], before);
    assert.equal(before[0], snap.cards.length);
  });

  it('gidiş-dönüş: veritabanından okunan görüntüden çıkan rapor, özgün görüntüden çıkanla birebir aynı', async () => {
    const back = await repo.boardSnapshot(snap.board.id, snapshotOptions(opts));
    // Trello istemcisi gibi veritabanı da hareketlerin okunduğu tarihi (actionsSince) bildirir; örnek görüntüde bu alan yok
    const same = { ...snap, actionsSince: back.actionsSince };
    assert.deepEqual(analyze(back, opts), analyze(same, opts), 'analiz (özet, aşamalar, süreler, makale listesi) aynı');
    const targets = { 'Ayşe Yılmaz': 2, 'Can Öztürk': 2, 'Mehmet Kaya': 2 };
    for (const week of ['current', 'previous'] as const) {
      assert.deepEqual(scoreWriters(back, opts, targets, { week }), scoreWriters(same, opts, targets, { week }), `yazar sayımı (${week}) aynı`);
    }
  });

  it('görüntü sözleşmesi: üyeler, etiketler, listeler ve kart alanları korunur; hareketler en yeniden eskiye', async () => {
    const back = await repo.boardSnapshot(snap.board.id, snapshotOptions(opts));
    assert.deepEqual(back.board, snap.board);
    assert.deepEqual([...back.members].sort((x, y) => x.id.localeCompare(y.id)), [...snap.members].sort((x, y) => x.id.localeCompare(y.id)));
    assert.deepEqual([...back.labels].sort((x, y) => x.id.localeCompare(y.id)), [...snap.labels].sort((x, y) => x.id.localeCompare(y.id)));
    assert.deepEqual(back.lists.map((l) => [l.id, l.name, l.closed, l.pos]), [...snap.lists].sort((a, b) => a.pos - b.pos).map((l) => [l.id, l.name, l.closed, l.pos]));
    const byId = new Map(snap.cards.map((c) => [c.id, c]));
    for (const c of back.cards) {
      const o = byId.get(c.id)!;
      assert.deepEqual([c.name, c.idList, c.closed, c.due, !!c.isTemplate, c.idMembers, c.idLabels], [o.name, o.idList, o.closed, o.due, !!o.isTemplate, o.idMembers, o.idLabels], c.name);
    }
    const dates = back.actions.map((a) => Date.parse(a.date));
    assert.deepEqual(dates, [...dates].sort((x, y) => y - x), 'en yeniden eskiye');
  });

  it('geçmiş penceresi: since öncesi hareketler gelmez; bilinmeyen pano açık bir hatayla durur', async () => {
    const recent = await repo.boardSnapshot(snap.board.id, { since: new Date(NOW.getTime() - 10 * 86_400_000) });
    assert.ok(recent.actions.length > 0 && recent.actions.length < snap.actions.length);
    assert.ok(recent.actions.every((a) => Date.parse(a.date) >= NOW.getTime() - 10 * 86_400_000));
    await assert.rejects(() => repo.boardSnapshot('yok', { since: NOW }), /Pano bulunamadı: yok/);
  });

  it('rapor kaynağı DATA_SOURCE=internal: Trello istemcisi olmadan, veritabanından aynı raporu üretir', async () => {
    assert.equal(config.dataSource, 'internal');
    assert.equal(loadConfig({}).dataSource, 'trello', 'varsayılan Trello');
    const r = await runReport({ config, repo, now: NOW, writeFiles: false });
    assert.equal(r.status, 'generated');
    assert.deepEqual(r.stats[0]!.totals, analyze(snap, opts).totals);
    assert.deepEqual(r.stats[0]!.stageDwell, analyze(snap, opts).stageDwell);
    await assert.rejects(() => runReport({ config, now: NOW, writeFiles: false }), /DATA_SOURCE=internal için DATABASE_URL/);
  });
});

describe('Trello aktarımı ve karşılaştırma (aşama 2)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  const config = sendConfig({ TRELLO_BOARD_IDS: 'KisaKimlik' });
  const client = fakeTrello(() => NOW);
  // Örnek panonun url'si boş: gerçek Trello gibi url'de /b/<kısa kimlik> olsun (TRELLO_BOARD_IDS kısa kimliktir)
  const withUrl = { ...client, fetchSnapshot: async (...a: Parameters<typeof client.fetchSnapshot>) => ({ ...(await client.fetchSnapshot(...a)), board: { id: 'uzunKimlik123', name: 'Pano', url: 'https://trello.com/b/KisaKimlik/pano' } }) } as typeof client;

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
  });
  after(() => db.close());

  it('aktarım: kısa kimlikle tanımlı pano uzun kimlikle saklanır ve kısa kimlikle de bulunur', async () => {
    const r = await importFromTrello({ config, repo, client: withUrl, now: NOW });
    assert.equal(r.length, 1);
    assert.equal(r[0]!.boardName, 'Pano');
    assert.ok(r[0]!.cards > 0 && r[0]!.actions > 0);
    const byShort = await repo.boardSnapshot('KisaKimlik', { since: NOW });
    const byLong = await repo.boardSnapshot('uzunKimlik123', { since: NOW });
    assert.equal(byShort.board.id, 'uzunKimlik123');
    assert.deepEqual(byShort.board, byLong.board);
    const st = await repo.boardStatuses();
    assert.equal(st[0]!.name, 'Pano');
    assert.ok(st[0]!.syncedAt && st[0]!.openCards > 0);
  });

  it('karşılaştırma: iki kaynaktan rapor aynıysa fark yok; kopya bozulursa hangi bölümde olduğunu söyler', async () => {
    const [ok] = await compareSources({ config, repo, client: withUrl, now: NOW });
    assert.deepEqual(ok!.differences, []);
    assert.equal(ok!.equal, true);
    assert.ok(ok!.checked.stages > 0 && ok!.checked.articles > 0);
    // Kopyada bir kartı başka listeye al (hareket kaydı olmadan): özet ve makale listesi farklılaşmalı
    const card = (await db.query<{ id: string; list_id: string }>(`SELECT id, list_id FROM board_cards WHERE NOT closed AND list_id <> (SELECT list_id FROM board_cards WHERE NOT closed LIMIT 1) LIMIT 1`)).rows[0]!;
    const other = (await db.query<{ list_id: string }>(`SELECT list_id FROM board_cards WHERE id <> $1 AND list_id <> $2 AND NOT closed LIMIT 1`, [card.id, card.list_id])).rows[0]!;
    await db.query(`UPDATE board_cards SET list_id = $1 WHERE id = $2`, [other.list_id, card.id]);
    const [bad] = await compareSources({ config, repo, client: withUrl, now: NOW });
    assert.equal(bad!.equal, false);
    assert.ok(bad!.differences.length > 0 && bad!.differences.every((d) => d.section && d.trello && d.internal));
  });

  it('yeniden aktarım güvenli; Trello tarafında artık görünmeyen (arşivlenen) kart kopyada kapanır', async () => {
    const before = await repo.boardStatuses();
    await importFromTrello({ config, repo, client: withUrl, now: NOW });
    const again = await repo.boardStatuses();
    assert.deepEqual([again[0]!.cards, again[0]!.actions, again[0]!.openCards], [before[0]!.cards, before[0]!.actions, before[0]!.openCards]);
    // Trello'dan bir kart kaybolursa (arşivlendi) sonraki aktarımda kopyada kapanır
    const gone = withUrl as unknown as { fetchSnapshot: (...a: unknown[]) => Promise<{ cards: { id: string }[] }> };
    const full = withUrl.fetchSnapshot;
    const trimmed = { ...withUrl, fetchSnapshot: async (...a: Parameters<typeof full>) => { const sn = await full(...a); return { ...sn, cards: sn.cards.slice(1) }; } } as typeof withUrl;
    void gone;
    const open = (await repo.boardStatuses())[0]!.openCards;
    await importFromTrello({ config, repo, client: trimmed, now: NOW });
    assert.equal((await repo.boardStatuses())[0]!.openCards, open - 1);
  });

  it('zamanlanmış görev /api/sync: gizli anahtar olmadan 401; anahtarla aktarır', async () => {
    const rt = { config, repo, client: withUrl, now: () => NOW };
    const handler = createSyncHandler(async () => rt, { CRON_SECRET: 'testGizliAnahtar1234' });
    assert.equal((await handler(new Request('https://x/api/sync'))).status, 401);
    assert.equal((await handler(new Request('https://x/api/sync', { headers: { authorization: 'Bearer yanlis' } }))).status, 401);
    const ok = await handler(new Request('https://x/api/sync', { headers: { authorization: 'Bearer testGizliAnahtar1234' } }));
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as { ok: boolean; boards: { cards: number }[] };
    assert.ok(body.ok && body.boards[0]!.cards > 0);
    assert.equal((await createSyncHandler(async () => rt, {})(new Request('https://x/api/sync'))).status, 401, 'gizli anahtar tanımsızsa uç nokta kapalı');
  });
});
