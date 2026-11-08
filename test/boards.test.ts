import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyze, type AnalyzeOptions } from '../src/report/analyze.ts';
import { MAX_EMAIL_BYTES, renderReport, renderWithinBudget } from '../src/report/html.ts';
import type { BoardSnapshot, TrelloAction, TrelloCard, TrelloList } from '../src/trello/types.ts';

/** Farklı pano biçimleri: gerçek Trello panolarında karşılaşılabilecek uç durumlar. */
const NOW = new Date('2026-11-09T06:00:00Z');
const DAY = 86_400_000;
const at = (days: number): string => new Date(NOW.getTime() + days * DAY).toISOString();
const OPTS: AnalyzeOptions = { now: NOW, periodDays: 7, dueSoonDays: 7, staleDays: 14, doneListNames: ['Done', 'Bitti', 'Tamamlandı'] };
const META = { title: 'Rapor', brandColor: '#1F4ED8', timezone: 'Europe/Istanbul', generatedAt: NOW };

const list = (id: string, name: string, pos: number, closed = false): TrelloList => ({ id, name, pos, closed });
const card = (id: string, idList: string, over: Partial<TrelloCard> = {}): TrelloCard => ({
  id,
  name: `Kart ${id}`,
  idList,
  idLabels: [],
  idMembers: [],
  due: null,
  dateLastActivity: at(-1),
  shortUrl: `https://trello.com/c/${id}`,
  closed: false,
  ...over,
});
const move = (id: string, cardId: string, from: TrelloList, to: TrelloList, daysAgo: number): TrelloAction => ({
  id,
  type: 'updateCard',
  date: at(-daysAgo),
  data: { card: { id: cardId, name: `Kart ${cardId}` }, listBefore: { id: from.id, name: from.name }, listAfter: { id: to.id, name: to.name } },
});
const board = (over: Partial<BoardSnapshot>): BoardSnapshot => ({
  board: { id: 'b1', name: 'Pano', url: 'https://trello.com/b/abc/pano' },
  lists: [],
  labels: [],
  members: [],
  cards: [],
  actions: [],
  fetchedAt: NOW.toISOString(),
  ...over,
});

describe('farklı pano türleri', () => {
  it('boş pano: hata vermez, sıfırlarla rapor üretir', () => {
    const s = analyze(board({}), OPTS);
    assert.equal(s.totals.active, 0);
    assert.equal(s.totals.progressPct, 0);
    assert.deepEqual(s.members, []);
    const html = renderReport([s], META).html;
    assert.match(html, /Panoda açık liste yok/);
    assert.match(html, /Geciken görev yok/);
  });

  it('"tamamlandı" listesi olmayan pano: tamamlanan sıfır ve raporda uyarı', () => {
    const todo = list('l1', 'Backlog', 1);
    const doing = list('l2', 'Sprint', 2);
    const s = analyze(board({ lists: [todo, doing], cards: [card('c1', 'l1'), card('c2', 'l2')], actions: [move('a1', 'c1', doing, todo, 1)] }), OPTS);
    assert.equal(s.totals.completed, 0);
    assert.equal(s.totals.active, 2);
    assert.match(renderReport([s], META).html, /hiçbir liste &quot;tamamlandı&quot; olarak eşleşmedi|hiçbir liste "tamamlandı" olarak eşleşmedi/);
  });

  it('İngilizce ve emojili liste adlarını tanır', () => {
    const doing = list('l1', 'In progress', 1);
    const done = list('l2', '✅ DONE (Q4)', 2);
    const s = analyze(board({ lists: [doing, done], cards: [card('c1', 'l2')], actions: [move('a1', 'c1', doing, done, 2)] }), OPTS);
    assert.equal(s.totals.completed, 1);
    assert.deepEqual(s.doneListNames, ['✅ DONE (Q4)']);
  });

  it('adsız ve silinmiş etiketler: renk adıyla ya da "Etiketsiz" olarak sayılır', () => {
    const l = list('l1', 'Yapılacak', 1);
    const s = analyze(
      board({
        lists: [l],
        labels: [
          { id: 'g', name: '', color: 'green' },
          { id: 'x', name: '', color: null },
        ],
        cards: [card('c1', 'l1', { idLabels: ['g'] }), card('c2', 'l1', { idLabels: ['x'] }), card('c3', 'l1', { idLabels: ['silinmis'] })],
      }),
      OPTS,
    );
    assert.deepEqual(s.labels.map((x) => [x.name, x.open]).sort(), [['Adsız etiket', 1], ['Etiketsiz', 1], ['Yeşil', 1]]);
  });

  it('panodan ayrılmış üye: kartları kaybolmaz', () => {
    const l = list('l1', 'Yapılacak', 1);
    const s = analyze(board({ lists: [l], members: [{ id: 'm1', fullName: 'Ayşe', username: 'ayse' }], cards: [card('c1', 'l1', { idMembers: ['m1', 'eski'] })] }), OPTS);
    assert.deepEqual(s.members.map((m) => m.name).sort(), ['Ayşe', 'Panodan ayrılmış üye']);
  });

  it('arşivlenmiş liste: içindeki kartlar açık iş sayılmaz, arşivlenmiş "Bitti" listesine taşınanlar tamamlanmış sayılır', () => {
    const doing = list('l1', 'Devam', 1);
    const oldDone = list('l2', 'Bitti - Ekim', 2, true);
    const archived = list('l3', 'Eski fikirler', 3, true);
    const s = analyze(
      board({
        lists: [doing, oldDone, archived],
        cards: [card('c1', 'l1'), card('c2', 'l2'), card('c3', 'l3'), card('c4', 'l3')],
        actions: [move('a1', 'c2', doing, oldDone, 3)],
      }),
      OPTS,
    );
    assert.equal(s.totals.active, 1);
    assert.equal(s.totals.completed, 1);
    assert.deepEqual(s.lists.map((x) => x.name), ['Devam'], 'arşivlenmiş listeler dağılımda yok');
  });

  it('bir bitti listesinden diğerine taşınan kart bir kez sayılır', () => {
    const doing = list('l1', 'Devam', 1);
    const done = list('l2', 'Bitti', 2);
    const shipped = list('l3', 'Tamamlandı (yayında)', 3);
    const s = analyze(
      board({ lists: [doing, done, shipped], cards: [card('c1', 'l3')], actions: [move('a1', 'c1', doing, done, 4), move('a2', 'c1', done, shipped, 1)] }),
      OPTS,
    );
    assert.equal(s.totals.completed, 1);
    assert.equal(s.completed[0]!.listName, 'Tamamlandı (yayında)');
  });

  it('bozuk teslim tarihi yok sayılır; bitti işaretli teslim gecikmiş sayılmaz', () => {
    const l = list('l1', 'Yapılacak', 1);
    const s = analyze(
      board({ lists: [l], cards: [card('c1', 'l1', { due: 'tarih-degil' }), card('c2', 'l1', { due: at(-3), dueComplete: true }), card('c3', 'l1', { due: at(-3) })] }),
      OPTS,
    );
    assert.deepEqual(s.overdue.map((c) => c.id), ['c3']);
  });

  it('çok büyük pano (3000 kart, 4000 hareket) hızlı analiz edilir ve e-posta sınırına sığar', () => {
    const lists = [list('l1', 'Yapılacak', 1), list('l2', 'Devam', 2), list('l3', 'Bitti', 3)];
    const members = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, fullName: `Kişi ${i}`, username: `k${i}` }));
    const labels = Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, name: `Etiket ${i}`, color: 'blue' }));
    const cards = Array.from({ length: 3000 }, (_, i) =>
      card(`c${i}`, lists[i % 3]!.id, {
        name: `Görev ${i} — ${'uzun açıklama '.repeat(3)}`,
        idMembers: [`m${i % 40}`],
        idLabels: [`e${i % 30}`],
        due: i % 4 === 0 ? at((i % 20) - 10) : null,
        dateLastActivity: at(-(i % 30)),
      }),
    );
    const actions = Array.from({ length: 4000 }, (_, i) => move(`a${i}`, `c${(i * 3 + 2) % 3000}`, lists[1]!, lists[2]!, (i % 7) + 0.1));
    const t0 = performance.now();
    const s = analyze(board({ lists, members, labels, cards, actions }), OPTS);
    assert.ok(performance.now() - t0 < 2000, 'analiz 2 saniyeden kısa sürmeli');
    assert.equal(s.totals.active + s.totals.done, 3000);
    const r = renderWithinBudget([s], META);
    assert.ok(r.bytes <= MAX_EMAIL_BYTES, `rapor ${r.bytes} bayt`);
    assert.match(r.html, /kart daha/);
  });

  it('çok pano seçildiğinde e-posta özet hâline geçer ve sınıra sığar', () => {
    const l = [list('l1', 'Yapılacak', 1), list('l2', 'Bitti', 2)];
    const boards = Array.from({ length: 25 }, (_, i) =>
      analyze(
        board({
          board: { id: `b${i}`, name: `Departman ${i}`, url: `https://trello.com/b/b${i}/d` },
          lists: l,
          cards: Array.from({ length: 60 }, (_, k) => card(`b${i}c${k}`, l[k % 2]!.id, { due: at(-2) })),
        }),
        OPTS,
      ),
    );
    const r = renderWithinBudget(boards, META);
    assert.ok(r.bytes <= MAX_EMAIL_BYTES, `rapor ${r.bytes} bayt`);
    assert.match(r.html, /Ayrıntılar panoda/);
    assert.match(r.html, /Departman 24/);
    assert.match(r.html, /kısaltıldı/);
  });
});
