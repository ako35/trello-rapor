import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { demoSnapshot } from '../src/demo/fixture.ts';
import {
  analyze,
  createdAtFromId,
  fold,
  historyDaysFor,
  isSeparator,
  labelName,
  makeDoneMatcher,
  MAX_HISTORY_DAYS,
  snapshotOptions,
  sumTotals,
  type AnalyzeOptions,
} from '../src/report/analyze.ts';
import type { TrelloAction, TrelloCard } from '../src/trello/types.ts';

const NOW = new Date('2026-11-07T09:00:00Z');
const DAY = 86_400_000;
const OPTS: AnalyzeOptions = {
  now: NOW,
  periodDays: 7,
  dueSoonDays: 7,
  staleDays: 14,
  doneListNames: ['Yayında', 'Bitti', 'Tamamlandı'],
  ignoreListNames: ['Onaylanmış Seriler'],
};
const names = (cards: { name: string }[]): string[] => cards.map((c) => c.name);

describe('liste adı eşleştirme', () => {
  it('Türkçe karakter ve büyük/küçük harf farkını önemsemez', () => {
    const isDone = makeDoneMatcher(['Tamamlandı', 'Done']);
    assert.equal(isDone('TAMAMLANDI'), true);
    assert.equal(isDone('tamamlandi ✅'), true);
    assert.equal(isDone('Done this sprint'), true);
    assert.equal(isDone('Devam Eden'), false);
    assert.equal(fold('İNCELEMEDE'), 'incelemede');
  });

  it('"Yayında" yayın listesini eşler, yayından önceki aşamaları eşlemez', () => {
    const isDone = makeDoneMatcher(['Yayında']);
    assert.equal(isDone('Makale Canlı Yayında 🌱'), true);
    assert.equal(isDone('Makale Yayına Hazır🚀'), false);
    assert.equal(isDone('Yayın Öncesi SEO Ayarları'), false);
  });

  it('adı boş etiketi rengiyle adlandırır', () => {
    assert.equal(labelName({ name: '', color: 'green_dark' }), 'Yeşil');
    assert.equal(labelName({ name: '  ', color: null }), 'Adsız etiket');
    assert.equal(labelName({ name: 'Ar-Ge', color: 'purple' }), 'Ar-Ge');
  });
});

describe('analyze (örnek makale panosu)', () => {
  const s = analyze(demoSnapshot(NOW), OPTS);

  it('özet sayıları doğru hesaplar', () => {
    assert.deepEqual(s.totals, {
      active: 30,
      done: 12,
      progressPct: 29,
      created: 3,
      completed: 4,
      overdue: 0,
      dueSoon: 0,
      unassigned: 9,
      stale: 12,
      advanced: 13,
      returned: 3,
    });
  });

  it('seri kataloğunu, şablonu ve bölüm başlığı kartlarını saymaz', () => {
    assert.deepEqual(s.ignoredListNames, ['Onaylanmış Seriler']);
    assert.deepEqual(s.excluded, { templates: 1, separators: 2 });
    assert.ok(!s.stages.some((x) => x.name === 'Onaylanmış Seriler'));
    assert.equal(s.stages[0]!.count, 5, 'transkript listesinde 8 kart var: şablon ve iki başlık sayılmaz');
  });

  it('yayına alınanlar: geri çekileni ve dönem dışını saymaz, arşivleneni sayar, en yeni önce', () => {
    assert.deepEqual(names(s.completed), ['Fıkıh 12', 'Siyer 6 Şemail-i Şerif', 'Fıkıh 9 - Kurban', 'Hastalar Risalesi 22']);
    assert.ok(!names(s.completed).includes('Namaz (9. Söz) 4'), 'yayından geri çekildi');
    assert.ok(!names(s.completed).includes('Fıkıh 3: Zekat'), '10 gün önce: dönem dışında');
  });

  it('revizyona dönenleri nereden nereye gönderildikleriyle verir', () => {
    assert.deepEqual(
      s.returned.map((c) => [c.name, c.returnedFrom, c.listName]),
      [
        ['Namaz (9. Söz) 4', 'Makale Canlı Yayında', 'Yayın Öncesi SEO Ayarları'],
        ['Tesettür Risalesi 7', 'Makale İç Onay', 'Makale Revize'],
        ['Fıkıh 18', 'Uzman Onayı', 'Makale Revize'],
      ],
    );
  });

  it('aşamaları pano sırasıyla, dönemdeki giriş/çıkış ve bekleme ortancasıyla verir', () => {
    assert.deepEqual(
      s.stages.map((x) => [x.name, x.count, x.entered, x.left, x.medianDays, x.stale]),
      [
        ['Transkript ve İçerik Ekleme', 5, 3, 2, 5, 2],
        ['Makaleye Başlananlar', 8, 2, 1, 20, 4],
        ['Makale Revize', 5, 3, 2, 4, 1],
        ['Makale İç Onay', 4, 2, 2, 18, 2],
        ['Görsel Ekleme', 0, 0, 0, null, 0],
        ['SEO Onayı', 0, 0, 0, null, 0],
        ['Uzman Onayı', 4, 1, 2, 35, 3],
        ['Makale Yayına Hazır', 2, 1, 2, 8, 0],
        ['Yayın Öncesi SEO Ayarları', 2, 2, 4, 2, 0],
        // yayın aşamasında giren = yayına alınan (geri çekilen hariç), çıkan = geri çekilen
        ['Makale Canlı Yayında', 12, 4, 1, null, 0],
      ],
    );
    assert.deepEqual(s.stages.filter((x) => x.done).map((x) => x.name), ['Makale Canlı Yayında']);
  });

  it('bekleyenleri yayına en yakın aşamadan başlayarak verir; geçmişten eski girişi alt sınırla gösterir', () => {
    assert.deepEqual(
      s.stale.slice(0, 4).map((c) => [c.name, c.listName, c.daysInStage, !!c.daysInStageAtLeast]),
      [
        ['Kevser Suresi', 'Uzman Onayı', 90, true],
        ['Fıkıh 5', 'Uzman Onayı', 35, false],
        ['Fıkıh 4', 'Uzman Onayı', 15, false],
        ['Evliya Enbiya Asfiya Penceresi', 'Makale İç Onay', 22, false],
      ],
    );
    assert.equal(s.stale.at(-1)!.name, 'Hastalar Risalesi 21', 'şablondan oluşturulduğu günden beri ilk aşamada');
    assert.ok(!names(s.stale).includes('Siyer 16 - Taif'), '12 gün: sınırın altında');
  });

  it('seri bazında yayındaki payı ve en çok biriktiği aşamayı verir', () => {
    assert.deepEqual(
      s.series.map((x) => [x.name, x.done, x.active, x.completed, x.progressPct]),
      [
        ['Fıkıh', 4, 9, 2, 31],
        ['Siyer', 2, 4, 1, 33],
        ['Sureler', 1, 5, 0, 17],
        ['Hastalar Risalesi', 2, 3, 1, 40],
        ['Pencereler', 1, 4, 0, 20],
        ['Namaz', 1, 3, 0, 25],
        ['Tesettür Risalesi', 1, 2, 0, 33],
      ],
    );
    assert.deepEqual(s.series[0]!.topStage, { name: 'Makaleye Başlananlar', count: 3 });
  });

  it('kişi bazında hattaki, ilerleyen, yayınlanan ve bekleyen makaleleri sayar; atanmamışı sona koyar', () => {
    assert.deepEqual(
      s.members.map((m) => [m.name, m.active, m.advanced, m.completed, m.stale]),
      [
        ['Can Öztürk', 11, 7, 3, 3],
        ['Mehmet Kaya', 10, 6, 2, 1],
        ['Ayşe Yılmaz', 7, 3, 1, 4],
        ['Zeynep Demir', 4, 2, 1, 2],
        ['Atanmamış', 9, 2, 0, 5],
      ],
    );
  });

  it('teslim tarihi kullanılmayan panoda geciken ve yaklaşan yoktur', () => {
    assert.equal(s.usesDue, false);
    assert.deepEqual(s.overdue, []);
    assert.deepEqual(s.dueSoon, []);
  });

  it('hiçbir liste eşleşmezse yayına alınan sıfırdır', () => {
    const r = analyze(demoSnapshot(NOW), { ...OPTS, doneListNames: ['Yok böyle liste'] });
    assert.equal(r.totals.completed, 0);
    assert.equal(r.totals.done, 0);
    assert.deepEqual(r.doneListNames, []);
  });

  it('birden çok panonun toplamını alır', () => {
    const t = sumTotals([s, s]);
    assert.equal(t.completed, 8);
    assert.equal(t.advanced, 26);
    assert.equal(t.progressPct, 29);
  });

  it('eski arşiv kayıtlarında olmayan alanları toplamda da vermez (yanlış değişim oku çizilmesin)', () => {
    const old = { totals: { active: 1, done: 1, progressPct: 50, created: 0, completed: 1, overdue: 0, dueSoon: 0, unassigned: 0, stale: 0 } };
    const t = sumTotals([s, old]);
    assert.equal(t.completed, 5);
    assert.equal(t.advanced, undefined);
    assert.equal(t.returned, undefined);
  });
});

describe('sorumluda ve revizede geçen süre', () => {
  const OPTS_REVISE: AnalyzeOptions = { ...OPTS, doneListNames: ['Yayında'], reviseListNames: ['Revize'] };
  const s = analyze(demoSnapshot(NOW), OPTS_REVISE);
  const times = (cards: { name: string; times?: unknown }[], name: string) => cards.find((c) => c.name === name)?.times;

  it('yayına alınan makalede yayın anına kadar: revizedeyken sorumlunun süresi durur, dönünce devam eder', () => {
    assert.deepEqual(s.reviseListNames, ['Makale Revize']);
    // 70 gün önce oluşturuldu, 68 gün önce yazara atandı; 40-36 ve 30-26 gün önce revizede; 1 gün önce yayında
    assert.deepEqual(times(s.completed, 'Fıkıh 12'), { ownerDays: 59, reviseDays: 8, reviseCount: 2, waitDays: 2 });
    assert.deepEqual(times(s.completed, 'Siyer 6 Şemail-i Şerif'), { ownerDays: 30, reviseDays: 0, reviseCount: 0, waitDays: 0 });
  });

  it('hattaki makaleleri sorumluda en uzun kalandan başlayarak verir; kimseye atanmamışları almaz', () => {
    assert.deepEqual(names(s.durations).slice(0, 3), ['Fıkıh 21', 'Fıkıh 5', 'Fıkıh 14']);
    assert.deepEqual(times(s.durations, 'Fıkıh 21'), { ownerDays: 90, reviseDays: 0, reviseCount: 0, waitDays: 0, atLeast: 'owner' });
    assert.deepEqual(times(s.durations, 'Fıkıh 10 / Rüya Çeşitleri'), { ownerDays: 28, reviseDays: 10, reviseCount: 2, waitDays: 2 });
    // Şu an revizede: sorumlunun 30 günü korunur, revize süresi işlemeye devam eder
    assert.deepEqual(times(s.durations, 'Siyer 10 - Nadr bin Haris'), { ownerDays: 30, reviseDays: 16, reviseCount: 1, waitDays: 0 });
    for (const name of ['Kevser Suresi', 'Hastalar Risalesi 9', 'Tesettür Risalesi 3']) assert.ok(!names(s.durations).includes(name), name);
    assert.equal(s.durations.length, 21);
  });

  it('revize listesi tanımlı değilse tüm süre sorumluya yazılır', () => {
    const r = analyze(demoSnapshot(NOW), { ...OPTS_REVISE, reviseListNames: [] });
    assert.deepEqual(r.reviseListNames, []);
    assert.deepEqual(times(r.completed, 'Fıkıh 12'), { ownerDays: 67, reviseDays: 0, reviseCount: 0, waitDays: 2 });
  });

  it('yayından geri çekilince süre devam eder; üye çıkarılınca süre "atanmadan" işler', () => {
    const at = (daysAgo: number): string => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
    const id = Math.floor((NOW.getTime() - 20 * DAY) / 1000).toString(16) + '0000000000000001';
    const L = {
      yazim: { id: 'l1', name: 'Yazım', closed: false, pos: 1 },
      revize: { id: 'l2', name: 'Makale Revize', closed: false, pos: 2 },
      onay: { id: 'l3', name: 'Onay', closed: false, pos: 3 },
      yayinda: { id: 'l4', name: 'Yayında', closed: false, pos: 4 },
    };
    const card = { id, name: 'Makale' };
    const move = (daysAgo: number, from: keyof typeof L, to: keyof typeof L): TrelloAction => ({
      id: `m${daysAgo}`,
      type: 'updateCard',
      date: at(daysAgo),
      data: { card, listBefore: L[from], listAfter: L[to] },
    });
    const member = (daysAgo: number, type: string, who: string): TrelloAction => ({ id: `u${daysAgo}`, type, date: at(daysAgo), data: { card, idMember: who } });
    const r = analyze(
      {
        board: { id: 'b', name: 'Pano', url: '' },
        lists: Object.values(L),
        labels: [],
        members: [{ id: 'm1', fullName: 'Yazar', username: 'yazar' }],
        cards: [{ ...card, idList: 'l3', idLabels: [], idMembers: [], due: null, dateLastActivity: at(0), shortUrl: '', closed: false }],
        actions: [
          { id: 'c', type: 'createCard', date: at(20), data: { card, list: L.yazim } },
          member(18, 'addMemberToCard', 'm1'),
          move(12, 'yazim', 'revize'),
          move(10, 'revize', 'yazim'),
          move(6, 'yazim', 'yayinda'),
          move(4, 'yayinda', 'onay'), // geri çekildi
          member(3, 'addMemberToCard', 'm2'),
          member(2, 'removeMemberFromCard', 'm2'),
          member(1, 'removeMemberFromCard', 'm1'),
        ],
        fetchedAt: at(0),
      },
      OPTS_REVISE,
    );
    // atanmadan: 20-18 ve son gün · sorumluda: 18-12, 10-6, 4-1 · revizede: 12-10 · yayında geçen 6-4 sayılmaz
    assert.deepEqual(r.durations[0]!.times, { ownerDays: 13, reviseDays: 2, reviseCount: 1, waitDays: 3 });
  });

  it('panodan ayrılan üye kayıtsız çıkarılır: süresi panoda en son görüldüğü anda kesilir', () => {
    const at = (daysAgo: number): string => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
    const id = Math.floor((NOW.getTime() - 30 * DAY) / 1000).toString(16) + '0000000000000002';
    const card = { id, name: 'Eski yazarın makalesi' };
    const yazim = { id: 'l1', name: 'Yazım', closed: false, pos: 1 };
    const r = analyze(
      {
        board: { id: 'b', name: 'Pano', url: '' },
        lists: [yazim, { id: 'l9', name: 'Yayında', closed: false, pos: 9 }],
        labels: [],
        members: [], // "eski" artık panoda değil; kart bugün kimseye atanmamış
        cards: [{ ...card, idList: 'l1', idLabels: [], idMembers: [], due: null, dateLastActivity: at(0), shortUrl: '', closed: false }],
        actions: [
          { id: 'c', type: 'createCard', date: at(30), data: { card, list: yazim } },
          { id: 'u', type: 'addMemberToCard', date: at(25), data: { card, idMember: 'eski' } },
          // Panoda en son 10 gün önce başka bir kartta görüldü
          { id: 'x', type: 'updateCard', date: at(10), idMemberCreator: 'eski', data: { card: { id: 'baska' }, listBefore: yazim, listAfter: yazim } },
        ],
        fetchedAt: at(0),
      },
      OPTS_REVISE,
    );
    assert.deepEqual(r.durations[0]!.times, { ownerDays: 15, reviseDays: 0, reviseCount: 0, waitDays: 15 });
  });

  it('geri gönderilen makalede gönderildiği aşamayı ve şu anki aşamasını ayrı verir', () => {
    const snap = demoSnapshot(NOW);
    const card = snap.cards.find((c) => c.name === 'Tesettür Risalesi 7')!;
    const uzman = snap.lists.find((l) => l.name === 'Uzman Onayı')!;
    const revize = snap.lists.find((l) => l.name === 'Makale Revize')!;
    // Revizeye gönderildikten sonra ilerledi
    snap.actions.push({ id: 'ileri', type: 'updateCard', date: new Date(NOW.getTime() - DAY).toISOString(), data: { card: { id: card.id }, listBefore: revize, listAfter: uzman } });
    card.idList = uzman.id;
    const r = analyze(snap, OPTS_REVISE).returned.find((c) => c.name === 'Tesettür Risalesi 7')!;
    assert.deepEqual([r.returnedFrom, r.returnedTo, r.listName], ['Makale İç Onay', 'Makale Revize', 'Uzman Onayı']);
  });

  it('okunan geçmişten eski kartın süresini alt sınır olarak işaretler; geçmiş başlangıcını görüntüden alır', () => {
    const snap = demoSnapshot(NOW);
    snap.actionsSince = new Date(NOW.getTime() - 120 * DAY).toISOString();
    const r = analyze(snap, OPTS_REVISE);
    assert.equal(r.historyDays, 120);
    assert.deepEqual(times(r.durations, 'Fıkıh 21'), { ownerDays: 120, reviseDays: 0, reviseCount: 0, waitDays: 0, atLeast: 'owner' });
  });
});

describe('teslim tarihleri (kullanılıyorsa)', () => {
  const snap = demoSnapshot(NOW);
  const card = (name: string): TrelloCard => snap.cards.find((c) => c.name === name)!;
  const due = (name: string, days: number, complete = false): void => {
    card(name).due = new Date(NOW.getTime() + days * DAY).toISOString();
    card(name).dueComplete = complete;
  };
  due('Fıkıh 14', -6);
  due('Fıkıh 15', -1);
  due('Fıkıh 4', 0.3);
  due('Siyer 16 - Taif', 12);
  due('Fil Suresi', -3, true);
  const s = analyze(snap, OPTS);

  it('gecikenleri en eski önce, yaklaşanları kalan günle verir; teslimi işaretleneni saymaz', () => {
    assert.equal(s.usesDue, true);
    assert.deepEqual(s.overdue.map((c) => [c.name, c.daysLate]), [['Fıkıh 14', 6], ['Fıkıh 15', 1]]);
    assert.deepEqual(s.dueSoon.map((c) => [c.name, c.daysLeft]), [['Fıkıh 4', 0]]);
    assert.equal(s.members.find((m) => m.name === 'Ayşe Yılmaz')!.overdue, 1);
  });

  it('teslim işareti yalnızca badges içinde gelse de geciken sayılmaz', () => {
    card('Fıkıh 15').dueComplete = undefined;
    card('Fıkıh 15').badges = { dueComplete: true };
    assert.ok(!analyze(snap, OPTS).overdue.some((c) => c.name === 'Fıkıh 15'));
  });
});

describe('yardımcılar', () => {
  it('Trello kimliğinden oluşturulma anını okur', () => {
    assert.equal(createdAtFromId('5f0c1e2a0000000000000000'), 0x5f0c1e2a * 1000);
    assert.ok(Number.isNaN(createdAtFromId('c1')));
  });

  it('bölüm başlığı kartı: tam boy kapaklı ve kimseye atanmamış', () => {
    const base = { id: 'x', name: 'FIKIH', idList: 'l', idLabels: [], idMembers: [], due: null, dateLastActivity: '', shortUrl: '', closed: false };
    assert.equal(isSeparator({ ...base, cover: { color: 'yellow', size: 'full' } }), true);
    assert.equal(isSeparator({ ...base, cover: { color: 'yellow', size: 'normal' } }), false);
    assert.equal(isSeparator({ ...base, cover: { color: null, size: 'full' } }), false);
    assert.equal(isSeparator({ ...base, idMembers: ['m1'], cover: { color: 'yellow', size: 'full' } }), false);
  });

  it('hareket geçmişi en az 90 gün, bekleme sınırının iki katı kadar okunur', () => {
    assert.equal(historyDaysFor(7, 14), 90);
    assert.equal(historyDaysFor(30, 60), 120);
    assert.equal(historyDaysFor(7, 365), 400);
  });

  it('arşivlenmiş kartlardan yalnızca dönem içinde yayına alınanları ister', () => {
    const o = snapshotOptions(OPTS);
    assert.equal(o.since.toISOString(), new Date(NOW.getTime() - 90 * DAY).toISOString());
    const move = (daysAgo: number, to: string): TrelloAction => ({
      id: 'a',
      type: 'updateCard',
      date: new Date(NOW.getTime() - daysAgo * DAY).toISOString(),
      data: { card: { id: 'x' }, listAfter: { id: 'l', name: to } },
    });
    assert.equal(o.wantsMissingCard!(move(2, 'Makale Canlı Yayında')), true);
    assert.equal(o.wantsMissingCard!(move(20, 'Makale Canlı Yayında')), false);
    assert.equal(o.wantsMissingCard!(move(2, 'Makale Revize')), false);
  });

  it('süreler için geçmişi hattaki en eski kartın oluşturulduğu güne uzatır (en fazla 2 yıl)', () => {
    const o = snapshotOptions(OPTS);
    const snap = demoSnapshot(NOW);
    // Hattaki en eski kartlar 200 gün önce oluşturuldu; katalog, şablon ve eski yayınlar hesaba girmez
    assert.equal(o.historyFrom!(snap.cards, snap.lists)!.toISOString(), new Date(NOW.getTime() - 201 * DAY).toISOString());
    const old = { ...snap.cards.find((c) => c.name === 'Fıkıh 21')!, id: Math.floor((NOW.getTime() - 900 * DAY) / 1000).toString(16) + '0000000000000099' };
    assert.equal(o.historyFrom!([old], snap.lists)!.toISOString(), new Date(NOW.getTime() - MAX_HISTORY_DAYS * DAY).toISOString());
    const catalog = snap.cards.filter((c) => c.idList === 'l-seriler');
    assert.equal(o.historyFrom!(catalog, snap.lists), null);
  });
});
