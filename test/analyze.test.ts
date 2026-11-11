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
});
