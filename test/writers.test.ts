import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig, parseWriterTargets } from '../src/config.ts';
import { applySettings, parseSettingsForm, settingsFromConfig, TARGET_FIELD_PREFIX, WRITER_FIELD, WRITER_SECTION_FIELD } from '../src/settings.ts';
import { RETURN_PENALTY, SCORE_CAP, SCORE_WINDOW_DAYS, scoreFor, scoreWriters } from '../src/report/writers.ts';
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
  const r = scoreWriters(board(), OPTS, { 'onur yilmaz': 2, m2: 2, 'Olmayan Kişi': 3, 'Kontrol Seo': 0 });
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
    const yeni = scoreWriters(snap, OPTS, { 'Yeni Yazar': 3 }).writers[0]!;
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

  it('rapor sıklığından bağımsız olarak her zaman son 7 güne bakar; hedef haftalık kalır', () => {
    // Rapor aylık olsa bile (28 günlük dönem) puan son 7 günün işine bakar
    const monthly = { ...OPTS, periodDays: 28 } as typeof OPTS;
    const m = scoreWriters(board(), monthly, { 'Onur Yılmaz': 2 });
    assert.equal(m.windowEnd, NOW.toISOString());
    assert.equal(m.windowStart, ago(SCORE_WINDOW_DAYS));
    assert.equal(m.writers[0]!.target, 2, 'hedef çarpılmaz');

    // 8 gün önceki teslim pencerenin dışında kalır
    const snap = board();
    snap.actions.push(move('c11', L.yaz!, L.onay!, 8));
    snap.cards.push(card('c11', L.onay!, ['m1']));
    const ids = scoreWriters(snap, monthly, { 'Onur Yılmaz': 2 }).writers[0]!.deliveredCards.map((c) => c.id);
    assert.deepEqual(ids, ['c1']);
  });

  it('hedef yoksa hiç kimseyi puanlamaz', () => {
    assert.deepEqual(scoreWriters(board(), OPTS, {}).writers, []);
  });

  it('yazım aşaması bulunamazsa teslim saymaz ama hedefleri gösterir', () => {
    const s = scoreWriters(board(), { ...OPTS, writerListNames: ['Böyle bir liste yok'] }, { 'Onur Yılmaz': 2 });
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
