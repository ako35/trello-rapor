import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { demoSnapshot } from './fixture.ts';
import {
  analyze,
  createdAtFromId,
  DWELL_WINDOW_DAYS,
  fold,
  historyDaysFor,
  isSeparator,
  labelName,
  makeDoneMatcher,
  MAX_HISTORY_DAYS,
  snapshotOptions,
  sumTotals,
  type AnalyzeOptions,
  type CardTimes,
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

  it('kişi bazında hattaki, ilerleyen, yayınlanan ve sınırı aşan makaleleri sayar: her makale bir kez, en son kimdeyse ona', () => {
    // Kullanıcı kararı ("3. bölüm ile 4. bölüm tutarlı olsun"): ortak atanan Can Öztürk artık her kartta sayılmaz;
    // toplamlar panonun toplamlarıyla aynı (30 hatta, 13 ilerleyen, 4 yayınlanan). Kimsesiz kartın sayacı işlemez.
    assert.deepEqual(
      s.members.map((m) => [m.name, m.active, m.advanced, m.completed, m.stale]),
      [
        ['Mehmet Kaya', 10, 5, 1, 1],
        ['Ayşe Yılmaz', 6, 2, 1, 4],
        ['Zeynep Demir', 3, 2, 1, 1],
        ['Can Öztürk', 2, 2, 1, 1],
        ['Atanmamış', 9, 2, 0, 0],
      ],
    );
    const sum = (k: 'active' | 'advanced' | 'completed') => s.members.reduce((a, m) => a + m[k], 0);
    assert.deepEqual([sum('active'), sum('advanced'), sum('completed')], [s.totals.active, s.totals.advanced, s.totals.completed]);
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

describe('aşama süreleri ve yazarın gerçek süresi', () => {
  const OPTS_REVISE: AnalyzeOptions = { ...OPTS, doneListNames: ['Yayında'], reviseListNames: ['Revize'], writerListNames: ['Başlanan'] };
  const s = analyze(demoSnapshot(NOW), OPTS_REVISE);
  /** Karşılaştırma için süre kalemleri (aşama dökümü ayrı denetlenir) */
  const times = (cards: { name: string; times?: CardTimes }[], name: string) => {
    const t = cards.find((c) => c.name === name)?.times;
    if (!t) return undefined;
    const { stages: _stages, ...rest } = t;
    return rest;
  };

  it('yazarın süresi yalnızca yazım aşamasında işler; revize ve diğer aşamalar ayrı, aşama aşama tutulur', () => {
    assert.deepEqual(s.reviseListNames, ['Makale Revize']);
    assert.deepEqual(s.writerListNames, ['Makaleye Başlananlar']);
    // 70 gün önce transkriptte oluşturuldu; 60-40 ve 36-30 gün önce yazımda; 40-36 ve 30-26 gün önce revizede;
    // sonra onay, görsel, SEO, uzman onayı, yayına hazır ve SEO ayarları; 1 gün önce yayında
    assert.deepEqual(times(s.completed, 'Fıkıh 12'), { writerDays: 26, reviseDays: 8, reviseCount: 2, otherDays: 35, waitDays: 0 });
    assert.deepEqual(
      s.completed[0]!.times!.stages.map((x) => [x.name, x.days]),
      [
        ['Transkript ve İçerik Ekleme', 10],
        ['Makaleye Başlananlar', 26],
        ['Makale Revize', 8],
        ['Makale İç Onay', 4],
        ['Görsel Ekleme', 2],
        ['SEO Onayı', 2],
        ['Uzman Onayı', 8],
        ['Makale Yayına Hazır', 2],
        ['Yayın Öncesi SEO Ayarları', 7],
      ],
    );
    // Yalnızca SEO ayarlarında beklemiş makale: yazarda süre yok
    assert.deepEqual(times(s.completed, 'Siyer 6 Şemail-i Şerif'), { writerDays: 0, reviseDays: 0, reviseCount: 0, otherDays: 30, waitDays: 0 });
  });

  it('yazar süreleri listesi: yazımda en uzun kalandan başlar; yazım aşamasına hiç girmemiş ya da atanmamış olanlar yok', () => {
    assert.deepEqual(names(s.durations).slice(0, 4), ['Fıkıh 21', 'Siyer 10 - Nadr bin Haris', 'Dua Penceresi', 'Namaza Başla 7']);
    assert.deepEqual(times(s.durations, 'Fıkıh 21'), { writerDays: 90, reviseDays: 0, reviseCount: 0, otherDays: 0, waitDays: 0, atLeast: 'writer' });
    assert.deepEqual(times(s.durations, 'Fıkıh 10 / Rüya Çeşitleri'), { writerDays: 22, reviseDays: 10, reviseCount: 2, otherDays: 8, waitDays: 0 });
    // Şu an revizede: yazarın 30 günü korunur, revize süresi işlemeye devam eder
    assert.deepEqual(times(s.durations, 'Siyer 10 - Nadr bin Haris'), { writerDays: 30, reviseDays: 16, reviseCount: 1, otherDays: 0, waitDays: 0 });
    for (const name of ['Fıkıh 5', 'Kevser Suresi', 'Tesettür Risalesi 3']) assert.ok(!names(s.durations).includes(name), name);
    assert.equal(s.durations.length, 11);
  });

  it('aşama başına ortalama süreyi pano sırasıyla verir; geçmişten eski süre alt sınır olarak işaretlenir', () => {
    assert.deepEqual(
      s.stageTimes.map((x) => [x.name, x.avgDays, x.atLeast, x.cards]),
      [
        ['Transkript ve İçerik Ekleme', 25.9, true, 14],
        ['Makaleye Başlananlar', 25.7, true, 13],
        ['Makale Revize', 14.1, false, 10],
        ['Makale İç Onay', 19.1, false, 9],
        ['Görsel Ekleme', 2, false, 1],
        ['SEO Onayı', 2, false, 1],
        ['Uzman Onayı', 30, true, 8],
        ['Makale Yayına Hazır', 15.2, false, 5],
        ['Yayın Öncesi SEO Ayarları', 19.4, false, 5],
      ],
    );
  });

  it('yazım aşaması panoda yoksa revize ve yayın dışındaki tüm süre yazara yazılır', () => {
    const r = analyze(demoSnapshot(NOW), { ...OPTS_REVISE, writerListNames: ['Böyle liste yok'] });
    assert.deepEqual(r.writerListNames, []);
    assert.deepEqual(times(r.completed, 'Fıkıh 12'), { writerDays: 59, reviseDays: 8, reviseCount: 2, otherDays: 0, waitDays: 2 });
  });

  it('revize listesi tanımlı değilse revizede geçen süre de diğer aşamalara yazılır', () => {
    const r = analyze(demoSnapshot(NOW), { ...OPTS_REVISE, reviseListNames: [] });
    assert.deepEqual(r.reviseListNames, []);
    assert.deepEqual(times(r.completed, 'Fıkıh 12'), { writerDays: 26, reviseDays: 0, reviseCount: 0, otherDays: 43, waitDays: 0 });
  });

  it('yayından geri çekilince süre devam eder; yazımda atanmamışken geçen süre yazara yazılmaz', () => {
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
      { ...OPTS_REVISE, writerListNames: ['Yazım'] },
    );
    // yazarda: 18-12, 10-6 · atanmadan (yazımda): 20-18 · revizede: 12-10 · diğer (onay): 4-0 · yayında geçen 6-4 sayılmaz
    assert.deepEqual(times(r.durations, 'Makale'), { writerDays: 10, reviseDays: 2, reviseCount: 1, otherDays: 4, waitDays: 2 });
    assert.deepEqual(r.durations[0]!.times!.stages.map((x) => [x.name, x.days]), [['Yazım', 12], ['Makale Revize', 2], ['Onay', 4]]);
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
      { ...OPTS_REVISE, writerListNames: ['Yazım'] },
    );
    assert.deepEqual(times(r.durations, 'Eski yazarın makalesi'), { writerDays: 15, reviseDays: 0, reviseCount: 0, otherDays: 0, waitDays: 15 });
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
    assert.deepEqual(times(r.durations, 'Fıkıh 21'), { writerDays: 120, reviseDays: 0, reviseCount: 0, otherDays: 0, waitDays: 0, atLeast: 'writer' });
  });
});

describe('aşamalarda ortalama kalma süresi (kullanıcı isteği 2026-11-29)', () => {
  const at = (daysAgo: number, plusMs = 0): string => new Date(NOW.getTime() - daysAgo * DAY + plusMs).toISOString();
  const idAt = (daysAgo: number, seq: number): string => Math.floor((NOW.getTime() - daysAgo * DAY) / 1000).toString(16) + seq.toString(16).padStart(16, '0');
  const L = {
    transkript: { id: 'l0', name: 'Transkript', closed: false, pos: 0 },
    yazim: { id: 'l1', name: 'Makaleye Başlananlar', closed: false, pos: 1 },
    revize: { id: 'l2', name: 'Makale Revize', closed: false, pos: 2 },
    onay: { id: 'l3', name: 'Makale İç Onay', closed: false, pos: 3 },
    seriler: { id: 'l8', name: 'Onaylanmış Seriler', closed: false, pos: 8 },
    yayinda: { id: 'l9', name: 'Yayında', closed: false, pos: 9 },
  };
  type ListKey = keyof typeof L;
  const cardOf = (seq: number, name: string, list: ListKey, createdDaysAgo: number, extra: Partial<TrelloCard> = {}): TrelloCard => ({
    id: idAt(createdDaysAgo, seq),
    name,
    idList: L[list].id,
    idLabels: [],
    idMembers: [],
    due: null,
    dateLastActivity: at(0),
    shortUrl: `https://trello.com/c/d${seq}`,
    closed: false,
    ...extra,
  });
  const move = (card: TrelloCard, daysAgo: number, from: ListKey, to: ListKey, plusMs = 0): TrelloAction => ({
    id: `m-${card.id}-${daysAgo}-${plusMs}`,
    type: 'updateCard',
    date: at(daysAgo, plusMs),
    data: { card: { id: card.id, name: card.name }, listBefore: L[from], listAfter: L[to] },
  });
  const create = (card: TrelloCard, daysAgo: number, list: ListKey): TrelloAction => ({
    id: `c-${card.id}`,
    type: 'createCard',
    date: at(daysAgo),
    data: { card: { id: card.id, name: card.name }, list: L[list] },
  });
  // A: her aşamadan geçti, İç Onay'a iki kez girdi (iki geçiş), yayına alındı
  const a = cardOf(1, 'A', 'yayinda', 50, { idMembers: ['y'] });
  // B: transkriptten 100 gün önce çıktı (pencere dışı), yazımdan 60 gün önce
  const b = cardOf(2, 'B', 'onay', 200, { idMembers: ['y'] });
  // C: okunan geçmişten eski; transkripte ne zaman girdiği bilinmez
  const c = cardOf(3, 'C', 'onay', 800, { idMembers: ['y'] });
  // D: revizeye yanlışlıkla taşındı, 30 saniye sonra geri alındı
  const d = cardOf(4, 'D', 'yazim', 25, { idMembers: ['y'] });
  // E: şablon kart sayılmaz
  const e = cardOf(5, 'E', 'onay', 20, { isTemplate: true });
  // F: arşivlenmiş makale de sayılır
  const f = cardOf(6, 'F', 'yayinda', 20, { closed: true, idMembers: ['y'] });
  // G: seri kataloğunda (rapor dışı) geçen süre sayılmaz
  const g = cardOf(7, 'G', 'transkript', 30);
  // H: yayından geri çekildi; yayında geçen süre sayılmaz
  const h = cardOf(8, 'H', 'onay', 18);
  const snap = {
    board: { id: 'b', name: 'Pano', url: 'https://trello.com/b/x' },
    lists: Object.values(L),
    labels: [],
    members: [{ id: 'y', fullName: 'Yazar', username: 'y' }],
    cards: [a, b, c, d, e, f, g, h],
    actions: [
      create(a, 50, 'transkript'),
      move(a, 40, 'transkript', 'yazim'), // transkript 10
      move(a, 30, 'yazim', 'onay'), // yazım 10
      move(a, 20, 'onay', 'revize'), // onay 10
      move(a, 15, 'revize', 'onay'), // revize 5
      move(a, 5, 'onay', 'yayinda'), // onay 10
      create(b, 200, 'transkript'),
      move(b, 100, 'transkript', 'yazim'), // pencere dışı
      move(b, 60, 'yazim', 'onay'), // yazım 40
      move(c, 30, 'transkript', 'yazim'), // giriş bilinmiyor
      move(c, 10, 'yazim', 'onay'), // yazım 20
      create(d, 25, 'yazim'),
      move(d, 12, 'yazim', 'revize'), // yazım 13
      move(d, 12, 'revize', 'yazim', 30_000), // 30 saniye: yanlış taşıma
      create(e, 20, 'yazim'),
      move(e, 10, 'yazim', 'onay'),
      create(f, 20, 'onay'),
      move(f, 10, 'onay', 'yayinda'), // onay 10
      create(g, 30, 'seriler'),
      move(g, 20, 'seriler', 'transkript'),
      create(h, 18, 'yayinda'),
      move(h, 8, 'yayinda', 'onay'),
    ].reverse(), // Trello en yeniden eskiye verir
    fetchedAt: at(0),
    actionsSince: at(400),
  };
  const s = analyze(snap, { ...OPTS, doneListNames: ['Yayında'], reviseListNames: ['Revize'], writerListNames: ['Başlanan'] });

  it('son bir ayda (30 gün) aşamadan çıkışları ortalar: her geçiş ayrı; girişi bilinmeyen, yanlış taşıma, şablon, yayın ve rapor dışı liste sayılmaz', () => {
    // Kullanıcı kararı 2026-11-30: son bir ay (önce 90 gün)
    assert.equal(DWELL_WINDOW_DAYS, 30);
    assert.equal(s.stageDwell?.windowDays, 30);
    assert.deepEqual(s.stageDwell?.stages, [
      // Transkript: A 40 gün önce çıktı (bir aydan eski), G hâlâ orada: aşama listede yok
      // Yazım: A 10 (tam 30 gün önce çıktı, dahil), C 20, D 13 gün; B 60 gün önce çıktı (dahil değil)
      { name: 'Makaleye Başlananlar', avgDays: 14.3, passes: 3, cards: 3, phase: 'writer' },
      { name: 'Makale Revize', avgDays: 5, passes: 1, cards: 1, phase: 'revise' },
      // A iki kez (10 + 10), F 10
      { name: 'Makale İç Onay', avgDays: 10, passes: 3, cards: 2, phase: 'review' },
    ]);
  });

  it('hiç çıkış yoksa aşama listesi boştur (0\'a bölme yok)', () => {
    const quiet = analyze({ ...snap, actions: [] }, OPTS);
    assert.deepEqual(quiet.stageDwell, { windowDays: 30, stages: [] });
  });

  it('geri dönüş yeni iş gibi sıfırdan sayılır (her aşamada), eski sürenin üstüne eklenmez; atama süreye eklenmez (kullanıcı kararı 2026-11-30)', () => {
    const r = cardOf(9, 'R', 'yayinda', 29, { idMembers: ['yazar', 'kontrol', 'editor'] });
    const assign = (daysAgo: number, who: string): TrelloAction => ({
      id: `u-${daysAgo}-${who}`,
      type: 'addMemberToCard',
      date: at(daysAgo),
      data: { card: { id: r.id, name: r.name }, idMember: who },
    });
    const only = {
      ...snap,
      cards: [r],
      actions: [
        create(r, 29, 'yazim'),
        assign(28, 'yazar'), // yazım sırasında atama: süreye bir şey eklemez, sayacı bölmez
        move(r, 24, 'yazim', 'revize'), // yazım 1. iş: 5 gün
        move(r, 22, 'revize', 'yazim'), // revize 1. iş: 2 gün
        assign(21, 'kontrol'),
        move(r, 19, 'yazim', 'revize'), // yazım 2. iş: 3 gün (22 gün önceki dönüşten; 5 + 3 değil)
        move(r, 18, 'revize', 'onay'), // revize 2. iş: 1 gün
        assign(15, 'editor'),
        move(r, 12, 'onay', 'revize'), // onay 1. iş: 6 gün
        move(r, 11, 'revize', 'onay'), // revize 3. iş: 1 gün
        move(r, 7, 'onay', 'yayinda'), // onay 2. iş: 4 gün (dönüşten; 6 + 4 değil)
      ].reverse(),
    };
    const x = analyze(only, { ...OPTS, doneListNames: ['Yayında'], reviseListNames: ['Revize'], writerListNames: ['Başlanan'] });
    // Ortalama işlerin ortalaması: toplanmış süre (yazım 8, revize 4, onay 10 gün) değil
    assert.deepEqual(
      x.stageDwell?.stages.map((st) => [st.name, st.avgDays, st.passes, st.cards]),
      [
        // Yazım aşamasında süre yazarın eklendiği andan başlar (kullanıcı kararı 2026-12-09): 5 → 4 gün, 3 → 2 gün
        ['Makaleye Başlananlar', 3, 2, 1],
        ['Makale Revize', 1.3, 3, 1],
        ['Makale İç Onay', 3.5, 2, 1], // onayda editor 15 gün önce eklendi: 6 → 3 gün, 2. kalış 4 gün (2026-12-09: bütün aşamalar atamadan)
      ],
    );
  });
});

describe('yazım aşamasında süre yazarın atanmasından başlar (kullanıcı kararı 2026-12-09)', () => {
  const at = (d: number): string => new Date(NOW.getTime() - d * DAY).toISOString();
  const L = [
    { id: 'l1', name: 'Makaleye Başlananlar', closed: false, pos: 1 },
    { id: 'l3', name: 'Makale İç Onay', closed: false, pos: 3 },
    { id: 'l9', name: 'Yayında', closed: false, pos: 9 },
  ];
  const card = (seq: number, name: string, members: string[]): TrelloCard => ({ id: Math.floor((NOW.getTime() - 40 * DAY) / 1000).toString(16) + seq.toString(16).padStart(16, '0'), name, idList: 'l3', idLabels: [], idMembers: members, due: null, dateLastActivity: at(0), shortUrl: 'https://trello.com/c/x' + seq, closed: false });
  const mv = (c: TrelloCard, d: number, from: string, to: string): TrelloAction => ({ id: `m${c.name}${d}`, type: 'updateCard', date: at(d), data: { card: { id: c.id, name: c.name }, listBefore: { id: from, name: '' }, listAfter: { id: to, name: '' } } });
  const add = (c: TrelloCard, d: number, who: string): TrelloAction => ({ id: `u${c.name}${d}${who}`, type: 'addMemberToCard', date: at(d), data: { card: { id: c.id, name: c.name }, idMember: who } });
  const cr = (c: TrelloCard, d: number): TrelloAction => ({ id: 'c' + c.name, type: 'createCard', date: at(d), data: { card: { id: c.id, name: c.name }, list: { id: 'l1', name: '' } } });
  // A: toplu taşındı (30 gün önce), yazar 4 gün önce eklendi, 2 gün önce teslim: 2 gün. B: yazar baştan var: 5 gün.
  // C: Kontrol Seo (yazar değil) teslimde eklendi: sayılmaz, yazar atamasından 3 gün. D: çıkışta yazar yok: kalış girmez
  const A = card(1, 'A', ['y1']); const B = card(2, 'B', ['y1']); const C = card(3, 'C', ['y1', 'kontrol']); const D = card(4, 'D', ['kontrol']);
  const snap = {
    board: { id: 'b', name: 'Pano', url: '' }, lists: L, labels: [],
    members: [{ id: 'y1', fullName: 'Yazar Bir', username: 'y1' }, { id: 'kontrol', fullName: 'Kontrol Seo', username: 'k' }],
    cards: [A, B, C, D],
    actions: [cr(A, 30), add(A, 4, 'y1'), mv(A, 2, 'l1', 'l3'), cr(B, 5), add(B, 5, 'y1'), mv(B, 0.01, 'l1', 'l3'),
      cr(C, 30), add(C, 6, 'y1'), add(C, 3, 'kontrol'), mv(C, 3, 'l1', 'l3'), cr(D, 30), add(D, 3, 'kontrol'), mv(D, 1, 'l1', 'l3')].reverse(),
    fetchedAt: at(0), actionsSince: at(400),
  };
  it('kalış yazarın eklendiği andan başlar; Kontrol Seo ve yazarsız kalış sayılmaz; seçili yazarlarla', () => {
    const o = { ...OPTS, doneListNames: ['Yayında'], writerListNames: ['Başlanan'], writerIds: ['y1'] };
    const st = analyze(snap, o).stageDwell!.stages;
    // A 2 gün, B 5 gün (cr(B,5) ile ekleme aynı an), C 3 gün (6 gün önce eklendi, 3 gün önce teslim); D elendi
    assert.deepEqual(st.map((x) => [x.name, x.avgDays, x.passes]), [['Makaleye Başlananlar', 3.3, 3]]);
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

describe('makale listesi (projeler)', () => {
  const at = (daysAgo: number): string => new Date(NOW.getTime() - daysAgo * DAY).toISOString();
  const idAt = (daysAgo: number, seq: number): string => Math.floor((NOW.getTime() - daysAgo * DAY) / 1000).toString(16) + seq.toString(16).padStart(16, '0');
  const L = {
    transkript: { id: 'l0', name: 'Transkript', closed: false, pos: 0 },
    yazim: { id: 'l1', name: 'Makaleye Başlananlar', closed: false, pos: 1 },
    revize: { id: 'l2', name: 'Makale Revize', closed: false, pos: 2 },
    onay: { id: 'l3', name: 'Makale İç Onay', closed: false, pos: 3 },
    seo: { id: 'l4', name: 'SEO', closed: false, pos: 4 },
    yayinda: { id: 'l9', name: 'Yayında', closed: false, pos: 9 },
  };
  type ListKey = keyof typeof L;
  const OPTS_A: AnalyzeOptions = { ...OPTS, doneListNames: ['Yayında'], reviseListNames: ['Revize'], writerListNames: ['Başlanan'] };
  const members = [
    { id: 'yazar', fullName: 'Yazar Bir', username: 'yazar' },
    { id: 'kontrol', fullName: 'Kontrol Seo', username: 'kontrol' },
  ];
  const cardOf = (seq: number, name: string, list: ListKey, idMembers: string[], idLabels: string[] = []): TrelloCard => ({
    id: idAt(40, seq),
    name,
    idList: L[list].id,
    idLabels,
    idMembers,
    due: null,
    dateLastActivity: at(0),
    shortUrl: `https://trello.com/c/k${seq}`,
    closed: false,
  });
  const move = (card: TrelloCard, daysAgo: number, from: ListKey, to: ListKey): TrelloAction => ({
    id: `m-${card.id}-${daysAgo}`,
    type: 'updateCard',
    date: at(daysAgo),
    data: { card: { id: card.id, name: card.name }, listBefore: L[from], listAfter: L[to] },
  });
  const member = (card: TrelloCard, daysAgo: number, type: string, who: string): TrelloAction => ({
    id: `u-${card.id}-${daysAgo}-${who}`,
    type,
    date: at(daysAgo),
    data: { card: { id: card.id, name: card.name }, idMember: who },
  });
  const create = (card: TrelloCard, daysAgo: number, list: ListKey): TrelloAction => ({
    id: `c-${card.id}`,
    type: 'createCard',
    date: at(daysAgo),
    data: { card: { id: card.id, name: card.name }, list: L[list] },
  });

  // Seri 10: yazar 20 gün, kontrol hesabı 5 gün yazımda; teslim, onaydan revizeye ve revizeden yazıma dönüş
  const seri10 = cardOf(1, 'Seri 10', 'onay', ['yazar', 'kontrol'], ['lab-seri']);
  // Seri 2: yalnızca kontrol hesabı atanmış, hiç geri gönderilmemiş
  const seri2 = cardOf(2, 'Seri 2', 'yazim', ['kontrol'], ['lab-seri']);
  // Yayındaki makale listeye girmez
  const yayinda = cardOf(3, 'Seri 1', 'yayinda', ['yazar'], ['lab-seri']);
  const snap = {
    board: { id: 'b', name: 'Pano', url: 'https://trello.com/b/x' },
    lists: Object.values(L),
    labels: [{ id: 'lab-seri', name: 'SERİ', color: 'green' }],
    members,
    cards: [seri10, seri2, yayinda],
    actions: [
      create(seri10, 40, 'transkript'),
      move(seri10, 38, 'transkript', 'yazim'),
      member(seri10, 36, 'addMemberToCard', 'yazar'),
      member(seri10, 21, 'addMemberToCard', 'kontrol'),
      move(seri10, 16, 'yazim', 'revize'), // teslim: sayılmaz
      move(seri10, 14, 'revize', 'onay'),
      move(seri10, 12, 'onay', 'revize'), // 1. geri gönderilme
      move(seri10, 10, 'revize', 'yazim'), // 2. geri gönderilme
      move(seri10, 8, 'yazim', 'revize'),
      move(seri10, 6, 'revize', 'onay'),
      move(seri10, 5, 'onay', 'seo'),
      move(seri10, 4, 'seo', 'onay'), // onaylar arasında geri: revizeye/yazıma değil, sayılmaz
      create(seri2, 30, 'yazim'),
      member(seri2, 29, 'addMemberToCard', 'kontrol'),
      create(yayinda, 40, 'yazim'),
      move(yayinda, 20, 'yazim', 'yayinda'),
    ],
    fetchedAt: at(0),
  };

  it('yalnızca hattaki makaleleri, ada göre (sayılar doğal sırada) listeler', () => {
    const s = analyze(snap, OPTS_A);
    assert.deepEqual(names(s.articles ?? []), ['Seri 2', 'Seri 10']);
    assert.equal(s.articles![1]!.listName, 'Makale İç Onay');
  });

  it('bekleme sayacı son aşama değişikliğinden başlar: revizeden yazıma geri dönüşte baştan sayar', () => {
    const s = analyze(snap, OPTS_A);
    const seri10 = s.articles!.find((c) => c.name === 'Seri 10')!;
    // Son hareket 4 gün önce SEO → İç Onay (geri dönüş): sayaç oradan başlar, ilk İç Onay girişinden (14 gün önce) değil
    assert.equal(seri10.daysInStage, 4);
    assert.deepEqual([seri10.stageSince, seri10.stageFrom], [at(4), 'SEO']);
    // 10 gün önce revizeden yazıma döndüğü anda kesilmiş geçmiş: yazıma ilk girişi 38 gün önce, sayaç 10 gün
    const cut = { ...snap, cards: snap.cards.map((c) => (c.id === seri10.id ? { ...c, idList: L.yazim.id } : c)), actions: snap.actions.filter((a) => a.data.card?.id !== seri10.id || Date.parse(a.date) <= Date.parse(at(10))) };
    const back = analyze(cut, OPTS_A).articles!.find((c) => c.name === 'Seri 10')!;
    assert.equal(back.listName, 'Makaleye Başlananlar');
    assert.equal(back.daysInStage, 10, 'revizeden geri döndüğü günden beri');
    assert.equal(back.stageFrom, 'Makale Revize');
    // Bu aşamada oluşturulup hiç taşınmamış makale: aşamada 30 gündür, nereden geldiği yok. Kart kimsesiz açıldı, Kontrol
    // Seo 29 gün önce atandı: kart birine atanmadan sayaç işlemez (kullanıcı kararı), sayaç 29 gün
    const seri2 = analyze(snap, { ...OPTS_A, writerIds: ['yazar'] }).articles!.find((c) => c.name === 'Seri 2')!;
    assert.equal(seri2.daysInStage, 29);
    assert.deepEqual([seri2.stageSince, seri2.stageFrom, seri2.assignedAt, seri2.assignedTo], [at(30), undefined, at(29), 'Kontrol Seo']);
  });

  it('bekleme sayacı aşama süresiyle aynı yuvarlanır: etiket ile alttaki süre aynı günü gösterir', () => {
    const seri2 = snap.cards[1]!;
    const enteredAgo = (days: number) =>
      analyze(
        { ...snap, actions: [...snap.actions.filter((x) => x.data.card?.id !== seri2.id), create(seri2, days, 'yazim')] },
        { ...OPTS_A, writerIds: ['yazar'] },
      ).articles!.find((c) => c.name === 'Seri 2')!;
    // 40,6 gün: önceden etiket 40 (tam gün), alttaki süre 41 (yuvarlanmış) yazıyordu; şimdi ikisi de 41
    const a = enteredAgo(40.6);
    const stage = a.times!.stages.find((x) => x.name === 'Makaleye Başlananlar')!;
    assert.equal(a.daysInStage, 41);
    assert.equal(Math.round(stage.days), 41);
    assert.equal(enteredAgo(40.4).daysInStage, 40);
    // 14 günlük sınır gösterilen sayıya bakar: 13,6 gün "14 gün" görünür ve sınırı doldurur, 13,4 gün doldurmaz
    assert.equal(enteredAgo(13.6).daysInStage, 14);
    assert.equal(enteredAgo(13.4).daysInStage, 13);
  });

  it('bekleme sayacı en son atamadan başlar (aşamaya girişten yeniyse): hazırlık, yazım ve onay aşamalarında', () => {
    const seri2 = snap.cards[1]!;
    const withWriter = (idMembers: string[], extra: TrelloAction[]) => ({
      ...snap,
      cards: snap.cards.map((c) => (c.id === seri2.id ? { ...c, idMembers } : c)),
      actions: [...snap.actions, ...extra],
    });
    const opts = { ...OPTS_A, writerIds: ['yazar'] };
    // 30 gündür yazımda bekleyen makaleyi yazar 2 gün önce aldı: sayaç 2 gün, aşamada kalış (ortanca) yine 30 gün
    const s = analyze(withWriter(['kontrol', 'yazar'], [member(seri2, 2, 'addMemberToCard', 'yazar')]), opts);
    const a = s.articles!.find((c) => c.name === 'Seri 2')!;
    assert.equal(a.daysInStage, 2);
    assert.deepEqual([a.assignedAt, a.assignedTo, a.stageSince], [at(2), 'Yazar Bir', at(30)]);
    assert.equal(s.stages.find((x) => x.name === 'Makaleye Başlananlar')!.medianDays, 30);
    // Yazar atanıp sonra çıkarıldıysa (bugün kartta değil) onun ataması sayılmaz: sayaç kartın ilk atamasından (Kontrol
    // Seo, 29 gün önce); kart arada kimsesiz kalmadı
    const gone = analyze(withWriter(['kontrol'], [member(seri2, 9, 'addMemberToCard', 'yazar'), member(seri2, 3, 'removeMemberFromCard', 'yazar')]), opts);
    assert.equal(gone.articles!.find((c) => c.name === 'Seri 2')!.daysInStage, 29);
    // Yazar seçilmediyse karta atanan herkes yazar sayılır: Kontrol Seo 29 gün önce atandı
    const all = analyze(snap, OPTS_A).articles!.find((c) => c.name === 'Seri 2')!;
    assert.deepEqual([all.daysInStage, all.assignedTo], [29, 'Kontrol Seo']);
    // Hazırlık aşamasında (Transkript) bekleyen makaleyi yazar 3 gün önce aldı: sayaç 3 gün
    const prep = analyze({
      ...snap,
      cards: snap.cards.map((c) => (c.id === seri2.id ? { ...c, idList: L.transkript.id, idMembers: ['yazar'] } : c)),
      actions: [...snap.actions.filter((x) => x.data.card?.id !== seri2.id), create(seri2, 30, 'transkript'), member(seri2, 3, 'addMemberToCard', 'yazar')],
    }, opts).articles!.find((c) => c.name === 'Seri 2')!;
    assert.deepEqual([prep.listName, prep.daysInStage, prep.assignedTo], ['Transkript', 3, 'Yazar Bir']);
    // Onay aşamasında da en son atamadan sayar (kullanıcı kararı 2026-11-26: en son kime atandıysa, öncesi sayılmaz):
    // Seri 10 4 gün önce İç Onay'a döndü, yazar 1 gün önce yeniden eklendi: sayaç 1 gün, makale yazarda
    const seri10 = snap.cards[0]!;
    const late = analyze({ ...snap, actions: [...snap.actions, member(seri10, 1, 'addMemberToCard', 'yazar')] }, opts).articles!.find((c) => c.name === 'Seri 10')!;
    assert.deepEqual([late.daysInStage, late.assignedAt, late.assignedTo, late.holder], [1, at(1), 'Yazar Bir', 'Yazar Bir']);
    // Atama aşamaya girişten eskiyse sayaç aşamaya girişten (öncesi sayılmaz): Kontrol Seo 21 gün önce eklendi
    assert.deepEqual([analyze(snap, opts).articles!.find((c) => c.name === 'Seri 10')!.daysInStage], [4]);
  });

  it('kart birine atanmadan sayaç işlemez: kimsesiz geçen süre sayılmaz, atamadan sonra sayar (her aşamada)', () => {
    const seri10 = snap.cards[0]!;
    // Seri 10: 4 gün önce İç Onay'a döndü. Herkes 6 gün önce çıktı, kart kimsesiz kaldı, 2 gün önce Kontrol Seo atandı
    const leftAlone = {
      ...snap,
      cards: snap.cards.map((c) => (c.id === seri10.id ? { ...c, idMembers: ['kontrol'] } : c)),
      actions: [
        ...snap.actions,
        member(seri10, 6, 'removeMemberFromCard', 'yazar'),
        { ...member(seri10, 6, 'removeMemberFromCard', 'kontrol'), id: 'rm-kontrol' },
        { ...member(seri10, 2, 'addMemberToCard', 'kontrol'), id: 'add-kontrol' },
      ],
    };
    const a = analyze(leftAlone, OPTS_A).articles!.find((c) => c.name === 'Seri 10')!;
    assert.deepEqual([a.listName, a.daysInStage, a.assignedAt, a.assignedTo], ['Makale İç Onay', 2, at(2), 'Kontrol Seo']);
    // Aşamada kalış (ortanca bekleme) değişmez: aşamaya girişten 4 gün
    assert.equal(a.stageSince, at(4));
    // Karttan yalnızca biri çıkarılırsa yeni atama yok (kalan Kontrol Seo aşamadan önce eklenmişti): sayaç aşamaya girişten
    const removed = {
      ...snap,
      cards: snap.cards.map((c) => (c.id === seri10.id ? { ...c, idMembers: ['kontrol'] } : c)),
      actions: [...snap.actions, member(seri10, 3, 'removeMemberFromCard', 'yazar')],
    };
    const h = analyze(removed, OPTS_A).articles!.find((c) => c.name === 'Seri 10')!;
    assert.deepEqual([h.daysInStage, h.assignedAt], [4, undefined]);
    // Kart başkasına devredilirse (kart kimsesiz kalmasa da) en son atanan o: sayaç devirden
    const handover = {
      ...snap,
      cards: snap.cards.map((c) => (c.id === seri10.id ? { ...c, idMembers: ['kontrol', 'yazar'] } : c)),
      actions: [...snap.actions, member(seri10, 3, 'removeMemberFromCard', 'yazar'), { ...member(seri10, 3, 'addMemberToCard', 'yazar'), id: 'readd', date: at(2.6) }],
    };
    const ho = analyze(handover, OPTS_A).articles!.find((c) => c.name === 'Seri 10')!;
    assert.deepEqual([ho.daysInStage, ho.holder], [3, 'Yazar Bir']);
    // Kart aşamaya girmeden önce kimsesiz kalıp atandıysa sayaç aşamaya girişten (atama daha eski)
    const before = { ...leftAlone, actions: leftAlone.actions.map((x) => (x.id === 'add-kontrol' ? { ...x, date: at(5) } : x)) };
    assert.equal(analyze(before, OPTS_A).articles!.find((c) => c.name === 'Seri 10')!.daysInStage, 4);
  });

  it('makalenin aşama aşama süresini (aşamanın hattaki yeriyle) ve yazar başına yazım süresini verir', () => {
    const seri10 = analyze(snap, OPTS_A).articles![1]!;
    // 40→38 transkript · 38→16 ve 10→8 yazım · 16→14, 12→10, 8→6 revize · 14→12, 6→5, 4→0 onay · 5→4 SEO
    assert.deepEqual(
      seri10.times!.stages.map((x) => [x.name, x.days, x.phase]),
      [
        ['Transkript', 2, 'prep'],
        ['Makaleye Başlananlar', 24, 'writer'],
        ['Makale Revize', 6, 'revise'],
        ['Makale İç Onay', 7, 'review'],
        ['SEO', 1, 'review'],
      ],
    );
    // Yazım aşamasında karta atanmışken: yazar 36→16 ve 10→8, kontrol hesabı 21→16 ve 10→8
    assert.deepEqual(seri10.writerTimes, [{ name: 'Yazar Bir', days: 22 }, { name: 'Kontrol Seo', days: 7 }]);
    const picked = analyze(snap, { ...OPTS_A, writerIds: ['yazar'] }).articles![1]!;
    assert.deepEqual(picked.writerTimes, [{ name: 'Yazar Bir', days: 22 }], 'yalnızca panelde seçilen yazarlar');
  });

  it('teslimden sonra onaydan revizeye ya da revizeden yazıma her dönüşü sayar; ilk teslim ve onaylar arası dönüş sayılmaz', () => {
    const s = analyze(snap, OPTS_A);
    const byName = new Map((s.articles ?? []).map((c) => [c.name, c]));
    assert.equal(byName.get('Seri 10')!.sentBack, 2);
    assert.equal(byName.get('Seri 2')!.sentBack, 0);
    // Yazarda geçen süre: yazımda atanmışken (36→16 ve 10→8)
    assert.equal(byName.get('Seri 10')!.times!.writerDays, 22);
  });

  it('yazar: yazımda en uzun atanmış kişi önce; panelde yazar seçildiyse yalnızca seçilenler', () => {
    const all = new Map((analyze(snap, OPTS_A).articles ?? []).map((c) => [c.name, c]));
    assert.deepEqual(all.get('Seri 10')!.writers, ['Yazar Bir', 'Kontrol Seo']);
    assert.deepEqual(all.get('Seri 2')!.writers, ['Kontrol Seo']);
    const picked = new Map((analyze(snap, { ...OPTS_A, writerIds: ['yazar'] }).articles ?? []).map((c) => [c.name, c]));
    assert.deepEqual(picked.get('Seri 10')!.writers, ['Yazar Bir']);
    assert.deepEqual(picked.get('Seri 2')!.writers, [], 'kontrol hesabı yazar sayılmaz');
  });
});
