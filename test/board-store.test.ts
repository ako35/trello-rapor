import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import type { Db } from '../src/db/client.ts';
import { Repository } from '../src/db/repository.ts';
import { analyze, analyzeOptions, createdAtFromId, snapshotOptions } from '../src/report/analyze.ts';
import { scoreWriters } from '../src/report/writers.ts';
import { runReport } from '../src/run.ts';
import { newId } from '../src/store/board-store.ts';
import { demoSnapshot } from './fixture.ts';
import { createTestDb } from './helpers.ts';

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
