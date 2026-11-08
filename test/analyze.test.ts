import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { demoSnapshot } from '../src/demo/fixture.ts';
import { analyze, fold, labelName, makeDoneMatcher, sumTotals, type AnalyzeOptions } from '../src/report/analyze.ts';

const NOW = new Date('2026-11-07T09:00:00Z');
const OPTS: AnalyzeOptions = {
  now: NOW,
  periodDays: 7,
  dueSoonDays: 7,
  staleDays: 14,
  doneListNames: ['Done', 'Bitti', 'Tamamlandı'],
};

describe('tamamlanan liste eşleştirme', () => {
  it('Türkçe karakter ve büyük/küçük harf farkını önemsemez', () => {
    const isDone = makeDoneMatcher(['Tamamlandı', 'Done']);
    assert.equal(isDone('TAMAMLANDI'), true);
    assert.equal(isDone('tamamlandi ✅'), true);
    assert.equal(isDone('Done this sprint'), true);
    assert.equal(isDone('Devam Eden'), false);
    assert.equal(fold('İNCELEMEDE'), 'incelemede');
  });

  it('adı boş etiketi rengiyle adlandırır', () => {
    assert.equal(labelName({ name: '', color: 'green_dark' }), 'Yeşil');
    assert.equal(labelName({ name: '  ', color: null }), 'Adsız etiket');
    assert.equal(labelName({ name: 'Ar-Ge', color: 'purple' }), 'Ar-Ge');
  });
});

describe('analyze (örnek pano)', () => {
  const s = analyze(demoSnapshot(NOW), OPTS);

  it('özet sayıları doğru hesaplar', () => {
    assert.deepEqual(s.totals, {
      active: 14,
      done: 6,
      progressPct: 30,
      created: 6,
      completed: 5,
      overdue: 3,
      dueSoon: 6,
      unassigned: 2,
      stale: 3,
    });
  });

  it('tamamlandıktan sonra geri açılan kartı saymaz, arşivlenen tamamlanmış kartı sayar', () => {
    const ids = s.completed.map((c) => c.id);
    assert.ok(!ids.includes('c21'), 'geri açılan kart sayılmamalı');
    assert.ok(ids.includes('c20'), 'arşivlenen kart sayılmalı');
    assert.ok(!ids.includes('c18'), 'dönem dışında tamamlanan sayılmamalı');
    assert.deepEqual(ids, ['c17', 'c14', 'c20', 'c15', 'c16']); // en yeni önce
  });

  it('gecikenleri en eski teslim tarihi önce, gün sayısıyla sıralar', () => {
    assert.deepEqual(
      s.overdue.map((c) => [c.id, c.daysLate]),
      [
        ['c10', 6],
        ['c3', 3],
        ['c7', 1],
      ],
    );
    assert.deepEqual(s.overdue[0]!.members, ['Can Öztürk']);
    assert.deepEqual(s.overdue[2]!.labels.map((l) => l.name), ['Yazılım', 'Acil']);
  });

  it('yaklaşan teslimleri ve bugün olanı işaretler', () => {
    assert.equal(s.dueSoon[0]!.id, 'c12');
    assert.equal(s.dueSoon[0]!.daysLeft, 0);
    assert.ok(!s.dueSoon.some((c) => c.id === 'c4'), '12 gün sonrası pencere dışında');
  });

  it('kişi bazlı iş yükünü hesaplar, atanmamışı sona koyar', () => {
    const byName = Object.fromEntries(s.members.map((m) => [m.name, [m.open, m.overdue, m.completed]]));
    assert.deepEqual(byName['Ayşe Yılmaz'], [4, 0, 1]);
    assert.deepEqual(byName['Mehmet Kaya'], [3, 1, 2]);
    assert.deepEqual(byName['Can Öztürk'], [3, 2, 1]);
    assert.deepEqual(byName['Atanmamış'], [2, 0, 0]);
    assert.equal(s.members.at(-1)!.name, 'Atanmamış');
  });

  it('etiket dağılımında etiketsiz kartları ayrı sayar', () => {
    const byName = Object.fromEntries(s.labels.map((l) => [l.name, [l.open, l.completed]]));
    assert.deepEqual(byName['Yazılım'], [6, 3]);
    assert.deepEqual(byName['Etiketsiz'], [1, 0]);
    assert.equal(s.labels[0]!.name, 'Yazılım');
  });

  it('listeleri pano sırasıyla verir ve tamamlanan listeyi işaretler', () => {
    assert.deepEqual(
      s.lists.map((l) => [l.name, l.count, l.done]),
      [
        ['Yapılacaklar', 6, false],
        ['Devam Eden', 6, false],
        ['İncelemede', 2, false],
        ['Tamamlandı', 6, true],
      ],
    );
  });

  it('teslimi işaretlenmiş (dueComplete) kartı geciken saymaz', () => {
    const snap = demoSnapshot(NOW);
    snap.cards.find((c) => c.id === 'c3')!.dueComplete = undefined;
    snap.cards.find((c) => c.id === 'c3')!.badges = { dueComplete: true };
    assert.ok(!analyze(snap, OPTS).overdue.some((c) => c.id === 'c3'));
  });

  it('hiçbir liste eşleşmezse tamamlanan sıfırdır', () => {
    const r = analyze(demoSnapshot(NOW), { ...OPTS, doneListNames: ['Yok böyle liste'] });
    assert.equal(r.totals.completed, 0);
    assert.equal(r.totals.done, 0);
    assert.deepEqual(r.doneListNames, []);
  });

  it('birden çok panonun toplamını alır', () => {
    const t = sumTotals([s, s]);
    assert.equal(t.completed, 10);
    assert.equal(t.progressPct, 30);
  });
});
