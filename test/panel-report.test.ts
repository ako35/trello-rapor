import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Db } from '../src/db/client.ts';
import { Repository } from '../src/db/repository.ts';
import { needsRefresh, PANEL_REFRESH_AFTER_MS, refreshPanelReport } from '../src/panel-report.ts';
import type { TrelloClient } from '../src/trello/client.ts';
import { createTestDb, fakeTrello, sendConfig } from './helpers.ts';

const NOW = new Date('2026-11-09T06:00:00Z');
const MIN = 60_000;

describe('Genel bakış raporu (önceki rapor korunur, yenisi hazır olunca yerine geçer)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
  });
  after(() => db.close());
  beforeEach(async () => {
    await db.exec('TRUNCATE panel_reports, job_locks');
  });

  const failingTrello = { fetchSnapshot: async () => Promise.reject(new Error('Trello yanıt vermedi')) } as unknown as TrelloClient;

  it('kaydeder; başarısız yenileme hatayı yazar ama önceki raporu silmez; başarılı yenileme hatayı temizler', async () => {
    assert.equal(await repo.getPanelReport(), null);
    await repo.savePanelReport('<div>eski</div>', NOW);
    await repo.failPanelReport('Trello yanıt vermedi', new Date(NOW.getTime() + MIN));
    let r = await repo.getPanelReport();
    assert.equal(r?.html, '<div>eski</div>');
    assert.equal(r?.generatedAt, NOW.toISOString());
    assert.equal(r?.error, 'Trello yanıt vermedi');
    assert.ok(Date.parse(r!.attemptedAt) > Date.parse(r!.generatedAt!));
    assert.equal((await repo.getPanelReport(false))?.html, null, 'durum sorgusu raporu taşımaz');

    await repo.savePanelReport('<div>yeni</div>', new Date(NOW.getTime() + 2 * MIN));
    r = await repo.getPanelReport();
    assert.equal(r?.html, '<div>yeni</div>');
    assert.equal(r?.error, null);
  });

  it('rapor yoksa ya da son deneme birkaç dakikadan eskiyse yenilenir', () => {
    assert.equal(needsRefresh(null, NOW), true);
    const at = (msAgo: number) => ({ html: '<div/>', attemptedAt: new Date(NOW.getTime() - msAgo).toISOString() });
    assert.equal(needsRefresh(at(MIN), NOW), false, 'az önce denendi');
    assert.equal(needsRefresh(at(PANEL_REFRESH_AFTER_MS), NOW), true);
  });

  it('ayarlar son denemeden sonra kaydedildiyse beklemeden yenilenir; değişiklikten sonraki deneme yeterlidir', () => {
    const at = (msAgo: number) => ({ html: '<div/>', attemptedAt: new Date(NOW.getTime() - msAgo).toISOString() });
    const changed = new Date(NOW.getTime() - 30_000).toISOString();
    assert.equal(needsRefresh(at(MIN), NOW, changed), true, 'rapor ayar değişikliğinden önce hazırlanmış');
    assert.equal(needsRefresh(at(10_000), NOW, changed), false, 'değişiklikten sonra denendi');
    assert.equal(needsRefresh(at(MIN), NOW, null), false, 'ayar hiç kaydedilmemiş');
  });

  it('ayarların kaydedildiği anı verir', async () => {
    await db.exec("DELETE FROM settings WHERE key = 'report'");
    assert.equal(await repo.getSettingsChangedAt(), null);
    const before = Date.now();
    await repo.saveSettings({ enabled: true, recipients: ['a@b.com'], frequency: 'weekly', weekday: 1, monthDay: 1 });
    const at = await repo.getSettingsChangedAt();
    assert.ok(at && Date.parse(at) >= before - 5_000);
  });

  it('yenileme raporu Trello verisinden hazırlayıp kaydeder; aynı anda ikinci yenileme beklemez', async () => {
    const result = await refreshPanelReport({ config: sendConfig(), repo, now: () => NOW, client: fakeTrello(() => NOW) });
    assert.equal(result, 'refreshed');
    const r = await repo.getPanelReport();
    assert.match(r?.html ?? '', /^<div class="tr-rapor"/);
    assert.match(r?.html ?? '', /Makaleler nerede\?/);
    assert.equal(r?.generatedAt, NOW.toISOString());

    // Başka bir yenileme sürerken (kilit tutuluyor) hiçbir şey yapmaz
    assert.equal(await repo.tryAcquireLock('panel-report', 60), true);
    assert.equal(await refreshPanelReport({ config: sendConfig(), repo, now: () => NOW, client: fakeTrello(() => NOW) }), 'busy');
    await repo.releaseLock('panel-report');
  });

  it('Trello hata verirse önceki rapor kalır, hata kaydedilir ve kilit bırakılır', async () => {
    await repo.savePanelReport('<div>önceki</div>', NOW);
    const later = new Date(NOW.getTime() + 10 * MIN);
    assert.equal(await refreshPanelReport({ config: sendConfig(), repo, now: () => later, client: failingTrello }), 'failed');
    const r = await repo.getPanelReport();
    assert.equal(r?.html, '<div>önceki</div>');
    assert.match(r?.error ?? '', /Trello yanıt vermedi/);
    assert.equal(r?.attemptedAt, later.toISOString());
    assert.equal(await repo.tryAcquireLock('panel-report', 60), true, 'kilit serbest');
  });
});
