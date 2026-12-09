import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Db } from '../src/db/client.ts';
import { Repository } from '../src/db/repository.ts';
import type { CardDetails } from '../src/trello/client.ts';
import type { BoardSnapshot, TrelloCard } from '../src/trello/types.ts';
import { createTestDb } from './helpers.ts';

const NOW = new Date('2026-12-10T10:00:00Z');
const H = 3_600_000;
const members = [
  { id: 'm1', fullName: 'Ali Veli', username: 'aliveli' },
  { id: 'm2', fullName: 'Ayşe Kaya', username: 'ayse' },
  { id: 'm3', fullName: 'Can Öz', username: 'canoz' },
];
const card = (id: string, name: string, idMembers: string[], due: string | null = null, extra: Partial<TrelloCard> = {}): TrelloCard => ({
  id, name, idList: 'l1', idLabels: [], idMembers, due, dateLastActivity: NOW.toISOString(), shortUrl: `https://trello.com/c/${id}`, closed: false, pos: 1, ...extra,
});
const board = (cards: TrelloCard[]): BoardSnapshot => ({
  board: { id: 'uzunN', name: 'Pano', url: 'https://trello.com/b/KisaN/pano' },
  lists: [{ id: 'l1', name: 'Yazım', closed: false, pos: 1 }],
  labels: [],
  members,
  cards,
  actions: [],
  fetchedAt: NOW.toISOString(),
});
const comment = (id: string, cardId: string, memberId: string | null, author: string | null, text: string) => ({ id, cardId, memberId, author, text, date: NOW.toISOString() });
const details = (comments: CardDetails['comments']): CardDetails => ({ descriptions: [], attachments: [], checklists: [], comments });

describe('bildirim üretimi (aşama 5)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  /** Bir aktarım turu: önce durum, sonra yazma, sonra bildirim üretimi (importFromTrello'nun yaptığı sıra) */
  const round = async (snap: BoardSnapshot, d: CardDetails, at = NOW): Promise<number> => {
    const before = await repo.notificationsBefore(snap.board.id);
    await repo.importBoard(snap);
    await repo.importCardDetails(snap.board.id, d);
    return repo.generateNotifications(snap.board.id, before, at);
  };
  const texts = async (m: string): Promise<string[]> => (await repo.listNotifications(m)).map((n) => `${n.kind}: ${n.text}`).sort();

  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
  });
  after(() => db.close());

  it('ilk aktarımda yorum ve atama bildirimi üretilmez (geçmiş boğmasın); teslim tarihi bildirimi üretilir', async () => {
    const n = await round(
      board([card('c1', 'Makale 1', ['m1'], new Date(NOW.getTime() + 20 * H).toISOString()), card('c2', 'Makale 2', ['m2'])]),
      details([comment('y1', 'c2', 'm1', 'Ali Veli', '@ayse bak')]),
    );
    assert.equal(n, 1);
    assert.deepEqual(await texts('m1'), ['due_soon: "Makale 1" kartının teslim tarihi yaklaşıyor (11 Aralık)']);
    assert.deepEqual(await texts('m2'), [], 'eski yorumdaki anma bildirim olmaz');
  });

  it('yeni yorum: @anma anılana; kartın diğer kişilerine "yorum"; anılan ayrıca yorum bildirimi almaz; kendini anma ve @card sayılmaz', async () => {
    const cards = [card('c1', 'Makale 1', ['m1', 'm3']), card('c2', 'Makale 2', ['m2'])];
    const n = await round(
      board(cards),
      details([
        comment('y1', 'c2', 'm1', 'Ali Veli', '@ayse bak'),
        comment('y2', 'c1', 'm2', 'Ayşe Kaya', '@aliveli kontrol eder misin? @ayse @card @herkes'),
      ]),
    );
    assert.equal(n, 3, 'iki anma ya da yorum, bir de m3 için yeni atama');
    assert.deepEqual(await texts('m1'), ['due_soon: "Makale 1" kartının teslim tarihi yaklaşıyor (11 Aralık)', 'mention: Ayşe Kaya seni "Makale 1" kartındaki bir yorumda andı: "@aliveli kontrol eder misin? @ayse @card @herkes"']);
    assert.deepEqual(await texts('m3'), ['assigned: "Makale 1" kartına atandın', 'comment: Ayşe Kaya, "Makale 1" kartına yorum yazdı: "@aliveli kontrol eder misin? @ayse @card @herkes"']);
    assert.deepEqual(await texts('m2'), [], 'kendini anma ve yazar bildirim almaz');
  });

  it('aynı turu tekrarlamak çoğaltmaz; yeni atama "atandın" üretir; kapalı kart ve tamamlanmış teslim bildirmez', async () => {
    const d = details([comment('y1', 'c2', 'm1', 'Ali Veli', '@ayse bak'), comment('y2', 'c1', 'm2', 'Ayşe Kaya', '@aliveli kontrol eder misin? @ayse @card @herkes')]);
    assert.equal(await round(board([card('c1', 'Makale 1', ['m1', 'm3']), card('c2', 'Makale 2', ['m2'])]), d), 0, 'tekrar: yeni bir şey yok');
    const n = await round(
      board([
        card('c1', 'Makale 1', ['m1', 'm3', 'm2']),
        card('c2', 'Makale 2', ['m2']),
        card('c4', 'Tamam', ['m3'], new Date(NOW.getTime() + 5 * H).toISOString(), { dueComplete: true }),
        card('c5', 'Kapalı', ['m3'], new Date(NOW.getTime() + 5 * H).toISOString(), { closed: true }),
      ]),
      d,
    );
    assert.equal(n, 2, 'm2 Makale 1 kartına atandı, m3 yeni açık karta (Tamam) atandı, kapalı karta bildirim yok');
    assert.deepEqual(await texts('m2'), ['assigned: "Makale 1" kartına atandın']);
    assert.ok((await texts('m3')).includes('assigned: "Tamam" kartına atandın') && !(await texts('m3')).some((t) => t.includes('Kapalı')));
    assert.deepEqual((await texts('m3')).filter((t) => t.startsWith('due')), [], 'tamamlanmış ve kapalı kart için teslim bildirimi yok');
  });

  it('teslim tarihi geçmiş kart (son 14 gün) "geçti" bildirimi alır; çok eski olan almaz; aynı teslim bir kez bildirilir', async () => {
    const snap = board([
      card('c1', 'Makale 1', ['m1', 'm3', 'm2']),
      card('c2', 'Makale 2', ['m2']),
      card('c6', 'Gecikmiş', ['m3'], new Date(NOW.getTime() - 3 * 86_400_000).toISOString()),
      card('c7', 'Çok eski', ['m3'], new Date(NOW.getTime() - 40 * 86_400_000).toISOString()),
    ]);
    const d = details([comment('y1', 'c2', 'm1', 'Ali Veli', '@ayse bak'), comment('y2', 'c1', 'm2', 'Ayşe Kaya', '@aliveli kontrol eder misin? @ayse @card @herkes')]);
    assert.equal(await round(snap, d), 3, 'Gecikmiş ve Çok eski için atandın + Gecikmiş için geçti');
    assert.equal(await round(snap, d, new Date(NOW.getTime() + H)), 0);
    assert.deepEqual((await texts('m3')).filter((t) => t.startsWith('overdue')), ['overdue: "Gecikmiş" kartının teslim tarihi geçti (7 Aralık)']);
  });

  it('okundu işaretleme ve okunmamış sayısı kişiye özeldir', async () => {
    const m1 = await repo.unreadCount('m1');
    assert.ok(m1 > 0);
    const other = await repo.unreadCount('m3');
    await repo.markAllRead('m1');
    assert.equal(await repo.unreadCount('m1'), 0);
    assert.equal(await repo.unreadCount('m3'), other, 'başkasının okunmamışı değişmez');
    assert.ok((await repo.listNotifications('m1')).every((n) => n.read));
  });
});
