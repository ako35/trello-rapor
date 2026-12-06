import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig, parseWriterTargets } from '../src/config.ts';
import { applySettings, parseSettingsForm, settingsFromConfig, TARGET_FIELD_PREFIX, WRITER_FIELD, WRITER_SECTION_FIELD } from '../src/settings.ts';
import { LATE_ASSIGN_MS, RETURN_PENALTY, SCORE_CAP, scoreFor, scoreWriters } from '../src/report/writers.ts';
import { writerWeek } from '../src/schedule.ts';
import type { BoardSnapshot, TrelloAction, TrelloCard, TrelloList } from '../src/trello/types.ts';

const NOW = new Date('2026-11-16T06:00:00Z'); // Pazartesi 09:00 İstanbul
const DAY = 86_400_000;
const ago = (days: number): string => new Date(NOW.getTime() - days * DAY).toISOString();
const OPTS = {
  now: NOW,
  periodDays: 7,
  doneListNames: ['Yayında'],
  ignoreListNames: ['Onaylanmış Seriler'],
  reviseListNames: ['Revize'],
  writerListNames: ['Başlanan'],
};

/** Biten hafta (önceki Pazartesi 00:00 – bu Pazartesi 00:00, İstanbul): NOW Pazartesi 09:00 olduğu için 1–5 gün önceki teslimler içinde */
const scoreLastWeek = (snap: BoardSnapshot, o: typeof OPTS, targets: Record<string, number>) => scoreWriters(snap, o, targets, { week: 'previous' });

const L: Record<string, TrelloList> = {
  seri: { id: 'seri', name: 'Onaylanmış Seriler', pos: 0, closed: false },
  tr: { id: 'tr', name: 'Transkript ve İçerik Ekleme', pos: 1, closed: false },
  yaz: { id: 'yaz', name: 'Makaleye Başlananlar', pos: 2, closed: false },
  rev: { id: 'rev', name: 'Makale Revize', pos: 3, closed: false },
  onay: { id: 'onay', name: 'Makale İç Onay', pos: 4, closed: false },
  hazir: { id: 'hazir', name: 'Makale Yayına Hazır', pos: 5, closed: false },
  yayin: { id: 'yayin', name: 'Makale Canlı Yayında', pos: 6, closed: false },
  kisisel: { id: 'kisisel', name: 'Furkan 369', pos: 7, closed: false },
};
const MEMBERS = [
  { id: 'm1', fullName: 'Onur Yılmaz', username: 'onuryilmaz' },
  { id: 'm2', fullName: 'Eren Aksu', username: 'erenaksu' },
  { id: 'm3', fullName: 'Kontrol Seo', username: 'kontrolseo' },
];

let seq = 0;
const move = (card: string, from: TrelloList, to: TrelloList, daysAgo: number): TrelloAction => ({
  id: `a${++seq}`,
  type: 'updateCard',
  date: ago(daysAgo),
  data: { card: { id: card, name: `Kart ${card}`, shortLink: card }, listBefore: { id: from.id, name: from.name }, listAfter: { id: to.id, name: to.name } },
});
const member = (card: string, type: 'addMemberToCard' | 'removeMemberFromCard', id: string, daysAgo: number): TrelloAction => ({
  id: `a${++seq}`,
  type,
  date: ago(daysAgo),
  data: { card: { id: card, name: `Kart ${card}` }, idMember: id },
});
const card = (id: string, list: TrelloList, idMembers: string[], over: Partial<TrelloCard> = {}): TrelloCard => ({
  id,
  name: `Kart ${id}`,
  idList: list.id,
  idLabels: [],
  idMembers,
  due: null,
  dateLastActivity: ago(1),
  shortUrl: `https://trello.com/c/${id}`,
  closed: false,
  ...over,
});

function board(): BoardSnapshot {
  const cards = [
    card('c1', L.onay!, ['m1', 'm3']),
    card('c2', L.onay!, ['m1']),
    card('c3', L.onay!, ['m2']),
    card('c4', L.onay!, ['m1']),
    card('c5', L.kisisel!, ['m1']),
    card('c6', L.onay!, ['m1'], { isTemplate: true }),
    card('c8', L.yaz!, ['m2']),
    card('c9', L.onay!, ['m1']),
    card('c10', L.onay!, ['m2']),
    card('c12', L.rev!, ['m1']),
  ];
  // Trello hareketleri yeniden eskiye döndürür: sıra karışık verilir, hesap kendisi sıralar
  const actions = [
    move('c1', L.yaz!, L.onay!, 2), // m1 (+ Kontrol Seo) teslim
    move('c2', L.yaz!, L.onay!, 10), // dönem öncesi teslim
    move('c2', L.onay!, L.rev!, 3), // onaydan revizeye: ceza değil
    move('c2', L.rev!, L.onay!, 1), // yeniden teslim: ikinci kez sayılmaz
    move('c3', L.tr!, L.onay!, 1), // transkriptten doğrudan teslim: m2
    member('c4', 'addMemberToCard', 'm2', 5),
    move('c4', L.yaz!, L.onay!, 3), // teslim anında m2 atalı
    member('c4', 'removeMemberFromCard', 'm2', 1),
    member('c4', 'addMemberToCard', 'm1', 1),
    move('c5', L.yaz!, L.kisisel!, 1), // yayından sonraki kişisel liste: teslim değil
    move('c6', L.yaz!, L.onay!, 1), // şablon: sayılmaz
    member('c7', 'addMemberToCard', 'm2', 4), // c7 arşivlenmiş (kartlarda yok)
    move('c7', L.yaz!, L.onay!, 2),
    move('c8', L.yaz!, L.onay!, 20),
    move('c8', L.onay!, L.yaz!, 2), // onaydan yazara geri: m2 cezası
    move('c9', L.rev!, L.onay!, 1), // revizede bekleyen eski makale onaya geçti: zaten teslim edilmiş, sayılmaz
    move('c10', L.yaz!, L.rev!, 4), // yazımdan revizeye: teslim (m2); sonra onaya geçmesi ikinci kez sayılmaz
    move('c10', L.rev!, L.onay!, 2),
    move('c12', L.rev!, L.yaz!, 2), // revizeden yazara geri: m1 cezası (ilk teslimi okunan geçmişten önce)
    move('c12', L.yaz!, L.rev!, 1), // yeniden teslim: sayılmaz
  ].reverse();
  return { board: { id: 'b', name: 'Pano', url: '' }, lists: Object.values(L), labels: [], members: MEMBERS, cards, actions, fetchedAt: NOW.toISOString() };
}

describe('yazar hedefleri ve puan', () => {
  const r = scoreLastWeek(board(), OPTS, { 'onur yilmaz': 2, m2: 2, 'Olmayan Kişi': 3, 'Kontrol Seo': 0 });
  const by = Object.fromEntries(r.writers.map((w) => [w.name, w]));

  it('onay aşamasını yazım listesinden sonraki ilk listeden bulur', () => {
    assert.equal(r.approvalStage, 'Makale İç Onay');
  });

  it('yalnızca hedefi olanları puanlar; adı, kullanıcı adını ya da kimliği tanır', () => {
    assert.deepEqual(r.writers.map((w) => w.name), ['Eren Aksu', 'Onur Yılmaz']);
    assert.deepEqual(r.unknownTargets, ['Olmayan Kişi']);
  });

  it('onaya ilk girişi teslim sayar; yeniden teslim, şablon ve yayın sonrası liste sayılmaz', () => {
    assert.deepEqual(by['Onur Yılmaz']!.deliveredCards.map((c) => c.id), ['c1']);
  });

  it('revizeye ilk gidişi de teslim sayar; revizeden onaya geçişi ikinci kez saymaz', () => {
    const c10 = by['Eren Aksu']!.deliveredCards.filter((c) => c.id === 'c10');
    assert.equal(c10.length, 1);
    assert.equal(c10[0]!.at, ago(4), 'yazımdan revizeye geçtiği an sayılır');
    assert.equal(r.reviseStages?.[0], 'Makale Revize');
  });

  it('zaten revizede olan makalenin ilerlemesini ve geri gönderildikten sonraki yeniden teslimi saymaz', () => {
    const ids = r.writers.flatMap((w) => w.deliveredCards.map((c) => c.id));
    assert.ok(!ids.includes('c9'), 'revizede bekleyen eski makale onaya geçti');
    assert.ok(!ids.includes('c12'), 'revizeden yazara dönüp yeniden revizeye giden makale');
  });

  it('hedef 3, üç makale de revizeye gittiyse hedef tutar ve tam puan alır', () => {
    const snap = { ...board(), members: [...MEMBERS, { id: 'm4', fullName: 'Yeni Yazar', username: 'yeniyazar' }] };
    for (const id of ['r1', 'r2', 'r3']) {
      snap.cards.push(card(id, L.rev!, ['m4']));
      snap.actions.push(move(id, L.yaz!, L.rev!, 2));
    }
    const yeni = scoreLastWeek(snap, OPTS, { 'Yeni Yazar': 3 }).writers[0]!;
    assert.deepEqual([yeni.delivered, yeni.returned, yeni.ratioPct, yeni.score, yeni.met], [3, 0, 100, 100, true]);
  });

  it('makaleyi teslim anında atanmış kişiye sayar (sonradan el değiştirse de); arşivlenmiş kartı da sayar', () => {
    assert.deepEqual(by['Eren Aksu']!.deliveredCards.map((c) => c.id).sort(), ['c10', 'c3', 'c4', 'c7']);
  });

  it('teslimden sonra yazım listesine geri gönderileni cezalandırır; onaydan revizeye gitmek ceza değil', () => {
    assert.deepEqual(by['Onur Yılmaz']!.returnedCards.map((c) => c.id), ['c12']);
    assert.deepEqual(by['Eren Aksu']!.returnedCards.map((c) => c.id), ['c8']);
  });

  it('puanı orana göre hesaplar, üst sınır ve ceza uygular', () => {
    const onur = by['Onur Yılmaz']!;
    assert.deepEqual([onur.target, onur.delivered, onur.returned, onur.ratioPct, onur.score, onur.met], [2, 1, 1, 50, 50 - RETURN_PENALTY, false]);
    const eren = by['Eren Aksu']!;
    assert.deepEqual([eren.target, eren.delivered, eren.returned, eren.ratioPct, eren.score, eren.met], [2, 4, 1, 200, SCORE_CAP - RETURN_PENALTY, true]);
  });

  it('rapor sıklığından bağımsız olarak takvim haftasına bakar; hedef haftalık kalır', () => {
    // Rapor aylık olsa bile (28 günlük dönem) puan haftanın işine bakar: biten hafta 9 Kasım Pazartesi 00:00 – 16 Kasım
    // Pazartesi 00:00 (İstanbul, UTC+3)
    const monthly = { ...OPTS, periodDays: 28 } as typeof OPTS;
    const m = scoreLastWeek(board(), monthly, { 'Onur Yılmaz': 2 });
    assert.equal(m.windowStart, '2026-11-08T21:00:00.000Z');
    assert.equal(m.windowEnd, '2026-11-15T21:00:00.000Z');
    assert.equal(m.week, 'previous');
    assert.equal(m.writers[0]!.target, 2, 'hedef çarpılmaz');

    // 8 gün önceki (8 Kasım Pazar) teslim haftanın dışında kalır
    const snap = board();
    snap.actions.push(move('c11', L.yaz!, L.onay!, 8));
    snap.cards.push(card('c11', L.onay!, ['m1']));
    const ids = scoreLastWeek(snap, monthly, { 'Onur Yılmaz': 2 }).writers[0]!.deliveredCards.map((c) => c.id);
    assert.deepEqual(ids, ['c1']);
  });

  it('hedef yoksa hiç kimseyi puanlamaz', () => {
    assert.deepEqual(scoreLastWeek(board(), OPTS, {}).writers, []);
  });

  it('yazım aşaması bulunamazsa teslim saymaz ama hedefleri gösterir', () => {
    const s = scoreLastWeek(board(), { ...OPTS, writerListNames: ['Böyle bir liste yok'] }, { 'Onur Yılmaz': 2 });
    assert.equal(s.approvalStage, null);
    assert.equal(s.writers[0]!.delivered, 0);
  });

  it('puan formülü: tam hedef 100, üst sınır, sıfırın altına inmez', () => {
    assert.equal(scoreFor(0, 4, 0), 0);
    assert.equal(scoreFor(4, 4, 0), 100);
    assert.equal(scoreFor(3, 4, 0), 75);
    assert.equal(scoreFor(10, 4, 0), SCORE_CAP);
    assert.equal(scoreFor(1, 4, 10), 0);
  });
});

describe('hedef ayarları', () => {
  it('WRITER_TARGETS biçimini okur, hatalıyı açıkça reddeder', () => {
    assert.deepEqual(parseWriterTargets('Onur Yılmaz=4, Eren Aksu=3; Kontrol Seo=0'), { 'Onur Yılmaz': 4, 'Eren Aksu': 3 });
    assert.deepEqual(parseWriterTargets(''), {});
    assert.throws(() => parseWriterTargets('Onur=dört'), /WRITER_TARGETS/);
    assert.throws(() => parseWriterTargets('=4'), /WRITER_TARGETS/);
    assert.equal(loadConfig({ WRITER_TARGETS: 'Onur Yılmaz=4' }).writerTargets['Onur Yılmaz'], 4);
  });

  it('panel formundan kişi başına hedefi kaydeder; boş ve 0 hedefsiz sayılır', () => {
    const current = settingsFromConfig(loadConfig({ REPORT_TO: 'a@b.com' }));
    const f = new FormData();
    f.set('recipients', 'a@b.com');
    f.set('frequency', 'weekly');
    f.set('weekday', '1');
    f.set('monthDay', '1');
    f.set(`${TARGET_FIELD_PREFIX}m1`, '4');
    f.set(`${TARGET_FIELD_PREFIX}m2`, '0');
    f.set(`${TARGET_FIELD_PREFIX}m3`, '');
    const { value, errors } = parseSettingsForm(f, current);
    assert.deepEqual(errors, {});
    assert.deepEqual(value.writerTargets, { m1: 4 });

    f.set(`${TARGET_FIELD_PREFIX}m1`, '-2');
    assert.match(parseSettingsForm(f, current).errors.writerTargets ?? '', /-2/);
  });

  it('formda hedef bölümü yoksa kayıtlı hedefleri korur', () => {
    const current = { ...settingsFromConfig(loadConfig({ REPORT_TO: 'a@b.com' })), writerTargets: { m1: 3 } };
    const f = new FormData();
    f.set('recipients', 'a@b.com');
    f.set('frequency', 'weekly');
    f.set('weekday', '1');
    f.set('monthDay', '1');
    assert.deepEqual(parseSettingsForm(f, current).value.writerTargets, { m1: 3 });
  });

  const settingsForm = (): FormData => {
    const f = new FormData();
    f.set('recipients', 'a@b.com');
    f.set('frequency', 'weekly');
    f.set('weekday', '1');
    f.set('monthDay', '1');
    return f;
  };

  it('yalnızca yazar olarak işaretlenenleri kaydeder; yazar olmayanın hedefi atılır', () => {
    const current = settingsFromConfig(loadConfig({ REPORT_TO: 'a@b.com' }));
    const f = settingsForm();
    f.set(WRITER_SECTION_FIELD, '1');
    f.append(WRITER_FIELD, 'm1');
    f.append(WRITER_FIELD, 'm2');
    f.append(WRITER_FIELD, 'm1');
    f.set(`${TARGET_FIELD_PREFIX}m1`, '3');
    f.set(`${TARGET_FIELD_PREFIX}m3`, '3'); // yazar değil (gizli satırda kalmış hedef)
    const { value, errors } = parseSettingsForm(f, current);
    assert.deepEqual(errors, {});
    assert.deepEqual(value.writers, ['m1', 'm2']);
    assert.deepEqual(value.writerTargets, { m1: 3 });
  });

  it('hiç yazar işaretlenmezse yazar listesi boş kaydedilir; bölüm yoksa kayıtlı seçim korunur', () => {
    const current = { ...settingsFromConfig(loadConfig({ REPORT_TO: 'a@b.com' })), writers: ['m1'], writerTargets: { m1: 3 } };
    const empty = settingsForm();
    empty.set(WRITER_SECTION_FIELD, '1');
    empty.set(`${TARGET_FIELD_PREFIX}m1`, '3');
    assert.deepEqual(parseSettingsForm(empty, current).value.writers, []);
    assert.deepEqual(parseSettingsForm(empty, current).value.writerTargets, {});

    const kept = parseSettingsForm(settingsForm(), current).value;
    assert.deepEqual([kept.writers, kept.writerTargets], [['m1'], { m1: 3 }]);
  });

  it('rapora yalnızca yazarların hedefi geçer (eski kayıtta yazar dışı hedef kalmışsa yok sayılır)', () => {
    const env = loadConfig({ REPORT_TO: 'a@b.com', WRITER_TARGETS: 'Onur Yılmaz=4' });
    assert.deepEqual(applySettings(env, { writers: ['m1'], writerTargets: { m1: 3, m3: 3 } }).writerTargets, { m1: 3 });
    // Yazar seçimi hiç kaydedilmemişse kayıtlı hedeflerin hepsi geçerli
    assert.deepEqual(applySettings(env, { writerTargets: { m1: 3, m3: 3 } }).writerTargets, { m1: 3, m3: 3 });
    // Panelde hedef yoksa .env hedefleri kullanılır
    assert.deepEqual(applySettings(env, { recipients: ['x@y.com'] }).writerTargets, { 'Onur Yılmaz': 4 });
  });
});

describe('takvim haftası ve teslim kuralları (kullanıcı kararı 2026-12-01)', () => {
  const at = (ms: number): number => ms / DAY; // ago() için gün cinsinden
  const create = (cardId: string, list: TrelloList, daysAgo: number, by = 'm1'): TrelloAction => ({
    id: `a${++seq}`,
    type: 'createCard',
    date: ago(daysAgo),
    idMemberCreator: by,
    data: { card: { id: cardId, name: `Kart ${cardId}` }, list: { id: list.id, name: list.name } },
  });
  const snapOf = (cards: TrelloCard[], actions: TrelloAction[]): BoardSnapshot => ({
    board: { id: 'b', name: 'Pano', url: '' },
    lists: Object.values(L),
    labels: [],
    members: MEMBERS,
    cards,
    actions: [...actions].reverse(),
    fetchedAt: NOW.toISOString(),
  });
  const ids = (r: ReturnType<typeof scoreWriters>, name: string): string[] =>
    (r.writers.find((w) => w.name === name)?.deliveredCards.map((c) => c.id) ?? []).sort();

  it('hafta Pazartesi 00:00 – Pazar 24:00 (İstanbul): bu hafta ve biten hafta', () => {
    // Pazartesi 09:00
    assert.deepEqual(writerWeek(NOW, 'Europe/Istanbul', 'current'), { start: Date.parse('2026-11-15T21:00:00Z'), end: NOW.getTime() });
    assert.deepEqual(writerWeek(NOW, 'Europe/Istanbul', 'previous'), { start: Date.parse('2026-11-08T21:00:00Z'), end: Date.parse('2026-11-15T21:00:00Z') });
    // Çarşamba ve Pazar 23:30: hafta yine Pazartesi başlar; Pazartesi 00:00'da yeni hafta
    assert.equal(writerWeek(new Date('2026-11-18T12:00:00Z'), 'Europe/Istanbul', 'current').start, Date.parse('2026-11-15T21:00:00Z'));
    assert.equal(writerWeek(new Date('2026-11-22T20:30:00Z'), 'Europe/Istanbul', 'current').start, Date.parse('2026-11-15T21:00:00Z'));
    assert.equal(writerWeek(new Date('2026-11-22T21:00:00Z'), 'Europe/Istanbul', 'current').start, Date.parse('2026-11-22T21:00:00Z'));
  });

  it('panel (bu hafta) Pazartesi sıfırlanır: Pazar teslimi sayılmaz, Pazartesi 00:00 ve sonrası sayılır', () => {
    const snap = snapOf(
      [card('p1', L.onay!, ['m1']), card('p2', L.onay!, ['m1']), card('p3', L.onay!, ['m1'])],
      [
        move('p1', L.yaz!, L.onay!, at(9 * 3_600_000 + 60_000)), // Pazar 23:59: biten hafta
        move('p2', L.yaz!, L.onay!, at(9 * 3_600_000)), // Pazartesi 00:00: bu hafta
        move('p3', L.yaz!, L.onay!, at(2 * 3_600_000)), // Pazartesi 07:00: bu hafta
      ],
    );
    const current = scoreWriters(snap, OPTS, { 'Onur Yılmaz': 3 });
    assert.equal(current.week, 'current');
    assert.deepEqual(ids(current, 'Onur Yılmaz'), ['p2', 'p3']);
    assert.deepEqual(ids(scoreLastWeek(snap, OPTS, { 'Onur Yılmaz': 3 }), 'Onur Yılmaz'), ['p1']);
  });

  it('teslim anında kartta kimse yoksa sonradan (24 saat içinde) kendini ekleyen yazara sayılır', () => {
    assert.equal(LATE_ASSIGN_MS, 24 * 3_600_000);
    const t = 3; // 3 gün önce teslim
    const snap = snapOf(
      [card('k1', L.onay!, ['m2', 'm3']), card('k2', L.onay!, ['m2']), card('k3', L.onay!, ['m1', 'm2'])],
      [
        // Mehmet Dulkadir örneği: taşıdı, 7 dakika sonra kendini ve Kontrol Seo'yu ekledi
        move('k1', L.yaz!, L.onay!, t),
        member('k1', 'addMemberToCard', 'm2', t - at(7 * 60_000)),
        member('k1', 'addMemberToCard', 'm3', t - at(8 * 60_000)),
        // 25 saat sonra eklenen sayılmaz
        move('k2', L.yaz!, L.onay!, t),
        member('k2', 'addMemberToCard', 'm2', t - at(25 * 3_600_000)),
        // Teslim anında atanmış biri varsa sonradan eklenen sayılmaz
        member('k3', 'addMemberToCard', 'm1', t + 1),
        move('k3', L.yaz!, L.onay!, t),
        member('k3', 'addMemberToCard', 'm2', t - at(5 * 60_000)),
      ],
    );
    const r = scoreLastWeek(snap, OPTS, { 'Onur Yılmaz': 3, 'Eren Aksu': 3 });
    assert.deepEqual(ids(r, 'Eren Aksu'), ['k1']);
    assert.deepEqual(ids(r, 'Onur Yılmaz'), ['k3']);
  });

  it('kart doğrudan İç Onay ya da Revize\'de açılırsa açıldığı an teslim sayılır; kartı açana değil, karttaki yazara', () => {
    const snap = snapOf(
      [
        card('d1', L.onay!, ['m1']),
        card('d2', L.rev!, []),
        card('d3', L.hazir!, ['m2']),
        card('d4', L.onay!, ['m2']),
        card('d5', L.onay!, ['m1']),
      ],
      [
        // Yazar kartı İç Onay'da açtı ve kendini ekledi
        create('d1', L.onay!, 2, 'm1'),
        member('d1', 'addMemberToCard', 'm1', 2 - at(30_000)),
        // Kontrol Seo kimseyi atamadan Revize'de açtı: kimseye sayılmaz
        create('d2', L.rev!, 2, 'm3'),
        // Kartta üye açılışla birlikte (ayrı ekleme hareketi yok); sonra onaylar arasında ilerlemesi ikinci kez sayılmaz
        create('d3', L.onay!, 4, 'm3'),
        move('d3', L.onay!, L.hazir!, 1),
        // Yazım listesinde açılıp sonra taşınan: taşındığı an sayılır (bugünkü kural)
        create('d4', L.yaz!, 4, 'm2'),
        move('d4', L.yaz!, L.onay!, 3),
        // Biten haftadan önce açılan: sayılmaz
        create('d5', L.onay!, 10, 'm1'),
      ],
    );
    const r = scoreLastWeek(snap, OPTS, { 'Onur Yılmaz': 3, 'Eren Aksu': 3, 'Kontrol Seo': 3 });
    assert.deepEqual(ids(r, 'Onur Yılmaz'), ['d1']);
    assert.deepEqual(ids(r, 'Eren Aksu'), ['d3', 'd4']);
    assert.deepEqual(ids(r, 'Kontrol Seo'), [], 'kartı açan sayılmaz');
    const d4 = r.writers.find((w) => w.name === 'Eren Aksu')!.deliveredCards.find((c) => c.id === 'd4')!;
    assert.equal(d4.at, ago(3), 'yazım listesinden taşındığı an');
  });

  it('yazdığı makale bir kez sayılır: revizyondan sonra onaya dönüş yeni iş değil (kullanıcı kararı 2026-12-01)', () => {
    // Mehmet Dulkadir örneği: makaleyi geçen hafta teslim etti, bu hafta revizyondan sonra İç Onay'a geri taşıdı
    const snap = snapOf(
      [card('y1', L.onay!, ['m2'])],
      [move('y1', L.yaz!, L.onay!, 4), move('y1', L.onay!, L.rev!, 2), move('y1', L.rev!, L.onay!, at(2 * 3_600_000))],
    );
    const targets = { 'Eren Aksu': 3 };
    assert.deepEqual(ids(scoreLastWeek(snap, OPTS, targets), 'Eren Aksu'), ['y1'], 'yazdığı hafta sayılır');
    assert.deepEqual(ids(scoreWriters(snap, OPTS, targets), 'Eren Aksu'), [], 'revizyondan dönüş bu hafta sayılmaz');
  });
});

describe('devreden hedef (kullanıcı kararı 2026-12-06)', () => {
  // NOW Pazartesi 16 Kasım 09:00. Devir 2 Kasım haftasından: 1. hafta 2–8 Kasım, 2. hafta 9–15 Kasım, bu hafta 16 Kasım
  const FROM = '2026-11-02';
  const delivered = (id: string, member: string, daysAgo: number): { c: TrelloCard; a: TrelloAction } => ({
    c: card(id, L.rev!, [member]),
    a: move(id, L.yaz!, L.rev!, daysAgo),
  });
  const snapWith = (items: { c: TrelloCard; a: TrelloAction }[]): BoardSnapshot => ({
    board: { id: 'b', name: 'Pano', url: '' },
    lists: Object.values(L),
    labels: [],
    members: MEMBERS,
    cards: items.map((x) => x.c),
    actions: items.map((x) => x.a),
    fetchedAt: NOW.toISOString(),
  });
  // Onur (m1, hedef 2): 1. hafta 1, 2. hafta 1 yazdı. Eren (m2, hedef 1): 1. hafta 3 yazdı, 2. hafta hiç
  const snap = snapWith([delivered('k1', 'm1', 12), delivered('k2', 'm1', 5), delivered('k3', 'm2', 10), delivered('k4', 'm2', 11), delivered('k5', 'm2', 13)]);
  const targets = { m1: 2, m2: 1 };
  const by = (r: ReturnType<typeof scoreWriters>) => Object.fromEntries(r.writers.map((w) => [w.id, w]));

  it('eksik kalan birikerek devreder: hedefi 2 olan yazar iki hafta 1 yazınca bu haftanın hedefi 2 + 2', () => {
    const r = by(scoreWriters(snap, OPTS, targets, { carryFrom: FROM }));
    // 1. hafta: hedef 2, yazılan 1 → 1 devreder; 2. hafta: hedef 2 + 1 = 3, yazılan 1 → 2 devreder
    assert.deepEqual([r.m1!.weeklyTarget, r.m1!.carried, r.m1!.target], [2, 2, 4]);
  });

  it('fazla yazılan devretmez; sonraki haftanın eksiği yine eklenir', () => {
    const r = by(scoreWriters(snap, OPTS, targets, { carryFrom: FROM }));
    // Eren: 1. hafta hedef 1, yazılan 3 → devreden 0 (eksiye düşmez); 2. hafta hedef 1, yazılan 0 → 1 devreder
    assert.deepEqual([r.m2!.carried, r.m2!.target], [1, 2]);
  });

  it('e-posta (biten hafta) kendi haftasına kadarki devri kullanır; oran ve "hedef tuttu" devredenle', () => {
    const r = by(scoreWriters(snap, OPTS, targets, { carryFrom: FROM, week: 'previous' }));
    // Biten hafta 9–15 Kasım: Onur'un hedefi 2 + 1 (1. haftadan), yazılan 1
    assert.deepEqual([r.m1!.carried, r.m1!.target, r.m1!.delivered, r.m1!.met, r.m1!.ratioPct], [1, 3, 1, false, 33]);
  });

  it('devir başlangıç haftasından önceki haftalar sayılmaz', () => {
    const r = by(scoreWriters(snap, OPTS, targets, { carryFrom: '2026-11-09' }));
    assert.deepEqual([r.m1!.carried, r.m2!.carried], [1, 1], 'yalnızca 9–15 Kasım haftası');
    const first = by(scoreWriters(snap, OPTS, targets, { carryFrom: '2026-11-16' }));
    assert.deepEqual([first.m1!.carried, first.m1!.target], [0, 2], 'devrin ilk haftasında devreden yok');
    // Varsayılan başlangıç 30 Kasım 2026 haftası: bu testin haftasından sonra
    assert.equal(by(scoreWriters(snap, OPTS, targets)).m1!.carried, 0);
  });

  it('geçmiş haftalar o haftada geçerli hedefle hesaplanır (hedef değişince geriye dönük değişmez)', () => {
    const week2 = new Date(writerWeek(new Date(ago(5)), 'Europe/Istanbul', 'current').start).toISOString();
    const history = [
      { from: new Date(0).toISOString(), targets: { m1: 2 } },
      { from: week2, targets: { m1: 5 } },
    ];
    // 1. hafta hedef 2, yazılan 1 → 1; 2. hafta hedef 5 + 1, yazılan 1 → 5; bu hafta 5 + 5
    const r = by(scoreWriters(snap, OPTS, { m1: 5 }, { carryFrom: FROM, history }));
    assert.deepEqual([r.m1!.carried, r.m1!.target], [5, 10]);
    // Geçmiş olmasaydı bugünkü hedef (5) bütün haftalara uygulanırdı: 4, sonra 8
    assert.equal(by(scoreWriters(snap, OPTS, { m1: 5 }, { carryFrom: FROM })).m1!.carried, 8);
    // O hafta hedefi olmayan yazarın devredeni sıfırlanır
    const off: { from: string; targets: Record<string, number> }[] = [
      { from: new Date(0).toISOString(), targets: {} },
      { from: week2, targets: { m1: 2 } },
    ];
    assert.equal(by(scoreWriters(snap, OPTS, { m1: 2 }, { carryFrom: FROM, history: off })).m1!.carried, 1);
  });

  it('panelde hedef değişince geçmişe o haftadan geçerli kayıt eklenir; rapora yalnızca yazarlarınki geçer', () => {
    const current = { ...settingsFromConfig(loadConfig({ REPORT_TO: 'a@b.com' })), writers: ['m1'], writerTargets: { m1: 2 } };
    const f = new FormData();
    f.set('recipients', 'a@b.com');
    f.set('frequency', 'weekly');
    f.set('weekday', '1');
    f.set('monthDay', '1');
    f.set(WRITER_SECTION_FIELD, '1');
    f.append(WRITER_FIELD, 'm1');
    f.set(`${TARGET_FIELD_PREFIX}m1`, '3');
    const now = new Date('2026-12-09T10:00:00Z'); // Çarşamba; hafta Pazartesi 7 Aralık 00:00 İstanbul
    const { value, errors } = parseSettingsForm(f, current, { now });
    assert.deepEqual(errors, {});
    assert.deepEqual(value.writerTargetHistory, [
      { from: new Date(0).toISOString(), targets: { m1: 2 } },
      { from: '2026-12-06T21:00:00.000Z', targets: { m1: 3 } },
    ]);
    // Aynı hafta yeniden değişirse o haftanın kaydı yenilenir; hedef değişmezse geçmiş aynen kalır
    f.set(`${TARGET_FIELD_PREFIX}m1`, '4');
    const again = parseSettingsForm(f, value, { now }).value;
    assert.deepEqual(again.writerTargetHistory?.map((e) => e.targets.m1), [2, 4]);
    assert.deepEqual(parseSettingsForm(f, again, { now }).value.writerTargetHistory, again.writerTargetHistory);
    // Yazar seçimi dışında kalan kişinin hedef geçmişi rapora geçmez
    const env = loadConfig({ REPORT_TO: 'a@b.com' });
    const applied = applySettings(env, { writers: ['m1'], writerTargetHistory: [{ from: 'x', targets: { m1: 2, m3: 9 } }] });
    assert.deepEqual(applied.writerTargetHistory, [{ from: 'x', targets: { m1: 2 } }]);
  });
});
