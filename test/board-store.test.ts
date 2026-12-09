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

describe('pano ekranı görünümü (aşama 3, salt okunur)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  const snap = {
    board: { id: 'uzun1', name: 'Pano', url: 'https://trello.com/b/Kisa1/pano' },
    lists: [
      { id: 'l1', name: 'Yazım', closed: false, pos: 2 },
      { id: 'l0', name: 'Transkript', closed: false, pos: 1 },
      { id: 'lx', name: 'Kapalı liste', closed: true, pos: 3 },
    ],
    labels: [{ id: 'e1', name: 'Seri', color: 'green_dark' }],
    members: [{ id: 'm1', fullName: 'Ali Veli', username: 'ali' }, { id: 'm2', fullName: 'Ayşe Kaya', username: 'ayse' }],
    cards: [
      { id: 'c2', name: 'İkinci', idList: 'l1', idLabels: ['e1'], idMembers: ['m2', 'm1'], due: '2026-12-20T09:00:00.000Z', dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: 'https://trello.com/c/c2', closed: false, pos: 2048 },
      { id: 'c1', name: 'Birinci', idList: 'l1', idLabels: [], idMembers: [], due: null, dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: 'https://trello.com/c/c1', closed: false, pos: 1024 },
      { id: 'c3', name: 'Başlık', idList: 'l1', idLabels: [], idMembers: [], due: null, dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: '', closed: false, pos: 3072, cover: { size: 'full' } },
      { id: 'c4', name: 'Arşivde', idList: 'l1', idLabels: [], idMembers: [], due: null, dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: '', closed: true, pos: 1 },
      { id: 'c5', name: 'Şablon', idList: 'l1', idLabels: [], idMembers: [], due: null, dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: '', closed: false, pos: 2, isTemplate: true },
      { id: 'c6', name: 'Kapalı listedeki', idList: 'lx', idLabels: [], idMembers: [], due: null, dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: '', closed: false, pos: 1 },
      { id: 'c7', name: 'Transkriptte', idList: 'l0', idLabels: [], idMembers: ['m1'], due: null, dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: '', closed: false, pos: 5 },
    ],
    actions: [],
    fetchedAt: '2026-12-10T00:00:00.000Z',
  };

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
    await repo.importBoard(snap);
  });
  after(() => db.close());

  it('listeler sıralı ve yalnızca açık; kartlar listede pos sırasıyla; arşivli, şablon ve kapalı listedeki kart yok', async () => {
    const v = (await repo.boardView('Kisa1'))!; // kısa kimlikle de bulunur
    assert.deepEqual(v.lists.map((l) => l.name), ['Transkript', 'Yazım']);
    assert.deepEqual(v.cards.filter((c) => c.listId === 'l1').map((c) => c.id), ['c1', 'c2', 'c3']);
    assert.ok(!v.cards.some((c) => ['c4', 'c5', 'c6'].includes(c.id)));
    assert.equal(v.name, 'Pano');
    assert.ok(v.syncedAt);
  });

  it('kart alanları: üyeler eklenme sırasıyla, etiket, teslim tarihi; bölüm başlığı kartı ayraç sayılır', async () => {
    const v = (await repo.boardView('uzun1'))!;
    const c2 = v.cards.find((c) => c.id === 'c2')!;
    assert.deepEqual([c2.members, c2.labels, c2.due, c2.dueComplete, c2.url, c2.separator], [['m2', 'm1'], ['e1'], '2026-12-20T09:00:00.000Z', false, 'https://trello.com/c/c2', false]);
    assert.equal(v.cards.find((c) => c.id === 'c3')!.separator, true);
    assert.equal(v.cards.find((c) => c.id === 'c1')!.separator, false);
    assert.deepEqual(v.members.map((m) => m.name), ['Ali Veli', 'Ayşe Kaya']);
    assert.deepEqual(v.labels, [{ id: 'e1', name: 'Seri', color: 'green_dark' }]);
  });

  it('aktarılmamış pano null döner', async () => {
    assert.equal(await repo.boardView('yok'), null);
  });
});

describe('kart detayı (aşama 4, salt okunur)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  const mk = (id: string, listId: string, pos: number) => ({ id, name: `Kart ${id}`, idList: listId, idLabels: [], idMembers: ['m1'], due: null, dateLastActivity: '2026-12-01T00:00:00.000Z', shortUrl: `https://trello.com/c/${id}`, closed: false, pos });
  const snap = {
    board: { id: 'uzunD', name: 'Pano', url: 'https://trello.com/b/KisaD/pano' },
    lists: [{ id: 'l1', name: 'Yazım', closed: false, pos: 1 }],
    labels: [],
    members: [{ id: 'm1', fullName: 'Ali Veli', username: 'ali' }],
    cards: [mk('c1', 'l1', 1), mk('c2', 'l1', 2)],
    actions: [],
    fetchedAt: '2026-12-10T00:00:00.000Z',
  };
  const details = {
    descriptions: [{ id: 'c1', desc: 'Makale taslağı\nikinci satır' }],
    attachments: [{ id: 'e1', cardId: 'c1', name: 'ek.pdf', url: 'https://x/ek.pdf', mimeType: 'application/pdf', bytes: 4096, date: '2026-12-02T10:00:00.000Z', isUpload: true }],
    checklists: [{ id: 'k1', cardId: 'c1', name: 'Adımlar', pos: 1, items: [{ id: 'i1', name: 'Yaz', done: true, pos: 1 }, { id: 'i2', name: 'Gönder', done: false, pos: 2 }] }],
    comments: [
      { id: 'y1', cardId: 'c1', memberId: 'm1', author: 'Ali Veli', text: 'ilk', date: '2026-12-03T10:00:00.000Z' },
      { id: 'y2', cardId: 'c1', memberId: 'ayrilan', author: 'Ayrılmış Kişi', text: 'ikinci', date: '2026-12-04T10:00:00.000Z' },
      { id: 'y3', cardId: 'yok', memberId: 'm1', author: null, text: 'başka panodaki kart', date: '2026-12-04T10:00:00.000Z' },
    ],
  };

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
    await repo.importBoard(snap);
  });
  after(() => db.close());

  it('yazılır ve okunur: açıklama, kontrol listesi ilerlemesi, ek, yorumlar yeniden eskiye; panoda olmayan karta ait yorum atılır', async () => {
    const r = await repo.importCardDetails('uzunD', details);
    assert.deepEqual(r, { comments: 2, checklists: 1, attachments: 1 });
    const d = (await repo.cardDetail('c1'))!;
    assert.equal(d.description, 'Makale taslağı\nikinci satır');
    assert.deepEqual(d.checklists, [{ id: 'k1', name: 'Adımlar', items: [{ id: 'i1', name: 'Yaz', done: true }, { id: 'i2', name: 'Gönder', done: false }] }]);
    assert.deepEqual(d.attachments.map((a) => [a.name, a.bytes, a.isUpload]), [['ek.pdf', 4096, true]]);
    assert.deepEqual(d.comments.map((c) => c.text), ['ikinci', 'ilk']);
    assert.deepEqual(d.comments.map((c) => c.author), ['Ayrılmış Kişi', 'Ali Veli'], 'panodan ayrılmış üyenin adı da görünür');
    assert.equal(await repo.cardDetail('yok'), null);
    const empty = (await repo.cardDetail('c2'))!;
    assert.deepEqual([empty.description, empty.checklists, empty.attachments, empty.comments], ['', [], [], []]);
  });

  it('pano görünümünde kart üstü sayılar: yorum, kontrol listesi, ek, açıklama', async () => {
    const v = (await repo.boardView('KisaD'))!;
    const c1 = v.cards.find((c) => c.id === 'c1')!;
    assert.deepEqual([c1.comments, c1.checkDone, c1.checkTotal, c1.attachments, c1.hasDescription], [2, 1, 2, 1, true]);
    const c2 = v.cards.find((c) => c.id === 'c2')!;
    assert.deepEqual([c2.comments, c2.checkTotal, c2.attachments, c2.hasDescription], [0, 0, 0, false]);
  });

  it('yeniden aktarım yenileme gibi çalışır: silinen yorum ve ek kopyadan da gider, çoğalma olmaz', async () => {
    await repo.importCardDetails('uzunD', { ...details, comments: [details.comments[0]!], attachments: [], descriptions: [] });
    const d = (await repo.cardDetail('c1'))!;
    assert.deepEqual([d.comments.map((c) => c.text), d.attachments.length, d.description], [['ilk'], 0, '']);
    await repo.importCardDetails('uzunD', details);
    assert.equal((await repo.cardDetail('c1'))!.comments.length, 2);
  });
});
