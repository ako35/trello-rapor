import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import type { Db } from '../src/db/client.ts';
import { Repository } from '../src/db/repository.ts';
import { runScheduled } from '../src/run.ts';
import { describeSchedule, isDue, localDate, periodDaysFor, upcomingSends } from '../src/schedule.ts';
import { applySettings, parseSettingsForm, settingsFromConfig } from '../src/settings.ts';
import { createToken, passwordMatches, sessionKey, verifyToken } from '../src/web/session.ts';
import { createTestDb, fakeMailer, fakeTrello, sendConfig } from './helpers.ts';

const MONDAY_9 = new Date('2026-11-09T06:00:00Z'); // Pazartesi 09:00 İstanbul
const DAY = 86_400_000;

describe('panel oturumu', () => {
  const env = { ADMIN_PASSWORD: 'uzun-bir-sifre-123' };

  it('şifreyi doğrular, tanımsızsa hiçbir şifreyi kabul etmez', () => {
    assert.equal(passwordMatches('uzun-bir-sifre-123', env), true);
    assert.equal(passwordMatches('yanlis', env), false);
    assert.equal(passwordMatches('', {}), false);
    assert.equal(sessionKey({}), null);
  });

  it('imzalı oturum: süre dolunca, imza bozulunca ya da şifre değişince geçersiz', () => {
    const key = sessionKey(env)!;
    const now = Date.now();
    const token = createToken(key, now);
    assert.equal(verifyToken(token, key, now + 1000), true);
    assert.equal(verifyToken(token, key, now + 8 * DAY), false, '7 gün sonra düşer');
    assert.equal(verifyToken(`${token}x`, key, now), false);
    assert.equal(verifyToken(token.replace(/^\d+/, String(now + 30 * DAY)), key, now), false, 'süre uzatılamaz');
    assert.equal(verifyToken(token, sessionKey({ ADMIN_PASSWORD: 'yeni-sifre' }), now), false, 'şifre değişince çıkış');
    assert.equal(verifyToken(undefined, key, now), false);
  });
});

describe('zamanlama', () => {
  const weekly = loadConfig({});
  const monthly = loadConfig({ REPORT_FREQUENCY: 'monthly', REPORT_MONTH_DAY: '1' });

  it('İstanbul saatine göre gün hesaplar', () => {
    assert.deepEqual(localDate(new Date('2026-11-08T22:30:00Z'), 'Europe/Istanbul'), { year: 2026, month: 11, day: 9, hour: 1, weekday: 1 });
  });

  it('haftalık: yalnızca seçilen günde, kapalıysa hiç', () => {
    assert.equal(isDue(weekly, MONDAY_9), true);
    assert.equal(isDue(weekly, new Date(MONDAY_9.getTime() + DAY)), false);
    assert.equal(isDue({ ...weekly, weekday: 2 }, new Date(MONDAY_9.getTime() + DAY)), true);
    assert.equal(isDue({ ...weekly, enabled: false }, MONDAY_9), false);
  });

  it('aylık: ayın seçilen günü; dönem geçen ayın aynı gününden bugüne', () => {
    assert.equal(isDue(monthly, new Date('2026-12-01T06:00:00Z')), true);
    assert.equal(isDue(monthly, MONDAY_9), false);
    assert.equal(periodDaysFor(monthly, new Date('2026-12-01T06:00:00Z')), 30); // 1 Kas – 1 Ara
    assert.equal(periodDaysFor(monthly, new Date('2026-03-01T06:00:00Z')), 28); // Şubat
    assert.equal(periodDaysFor(weekly, MONDAY_9), 7);
  });

  it('sonraki gönderim günlerini verir; bugün saat geçtiyse ya da gönderildiyse bugünü atlar', () => {
    const before9 = new Date('2026-11-09T05:00:00Z'); // 08:00
    assert.deepEqual(upcomingSends(weekly, before9, 2).map((d) => d.day), [9, 16]);
    assert.deepEqual(upcomingSends(weekly, before9, 1, true).map((d) => d.day), [16]);
    assert.deepEqual(upcomingSends(weekly, new Date('2026-11-09T07:00:00Z'), 1).map((d) => d.day), [16]);
    assert.deepEqual(upcomingSends(monthly, MONDAY_9, 2).map((d) => [d.month, d.day]), [[12, 1], [1, 1]]);
    assert.deepEqual(upcomingSends({ ...weekly, enabled: false }, MONDAY_9), []);
  });

  it('takvimi Türkçe anlatır', () => {
    assert.equal(describeSchedule(weekly), 'Her pazartesi 09:00');
    assert.equal(describeSchedule({ ...monthly, monthDay: 15 }), 'Her ayın 15. günü 09:00');
    assert.equal(describeSchedule({ ...weekly, enabled: false }), 'Otomatik gönderim kapalı');
  });
});

describe('panel ayarları', () => {
  const base = settingsFromConfig(sendConfig());
  const form = (over: Record<string, string>): FormData => {
    const f = new FormData();
    const values: Record<string, string> = {
      enabled: 'on',
      frequency: 'weekly',
      weekday: '3',
      monthDay: '1',
      recipients: 'a@ornek.com\nb@ornek.com, a@ornek.com',
      reportTitle: 'Ekip Raporu',
      brandColor: '#0f766e',
      doneListNames: 'Bitti, Yayında',
      ignoreListNames: 'Onaylanmış Seriler\nFikirler',
      reviseListNames: 'Revize, Düzeltme',
      dueSoonDays: '5',
      staleDays: '10',
      ...over,
    };
    for (const [k, v] of Object.entries(values)) if (v !== '__yok__') f.set(k, v);
    return f;
  };

  it('geçerli formu ayarlara çevirir (yinelenen adresleri ayıklar)', () => {
    const { value, errors } = parseSettingsForm(form({}), base);
    assert.deepEqual(errors, {});
    assert.deepEqual(value.recipients, ['a@ornek.com', 'b@ornek.com']);
    assert.deepEqual(value.doneListNames, ['Bitti', 'Yayında']);
    assert.deepEqual(value.ignoreListNames, ['Onaylanmış Seriler', 'Fikirler']);
    assert.deepEqual(parseSettingsForm(form({ ignoreListNames: '' }), base).value.ignoreListNames, [], 'rapor dışı liste boş bırakılabilir');
    assert.deepEqual(value.reviseListNames, ['Revize', 'Düzeltme']);
    assert.deepEqual(parseSettingsForm(form({ reviseListNames: '' }), base).value.reviseListNames, [], 'revize listesi boş bırakılabilir');
    assert.equal(value.weekday, 3);
    assert.equal(value.enabled, true);
    assert.ok(!('boardIds' in value), 'pano seçimi panelde saklanmaz (TRELLO_BOARD_IDS)');
  });

  it('hatalı alanları ayrı ayrı bildirir', () => {
    const { errors } = parseSettingsForm(form({ recipients: 'yanlis-adres', brandColor: 'mavi', weekday: '9', reportTitle: ' ' }), base);
    assert.deepEqual(Object.keys(errors).sort(), ['brandColor', 'recipients', 'reportTitle', 'weekday']);
    assert.match(errors.recipients!, /yanlis-adres/);
  });

  it('işaretsiz kutu otomatik gönderimi kapatır', () => {
    assert.equal(parseSettingsForm(form({ enabled: '__yok__' }), base).value.enabled, false);
  });

  it('kayıtlı ayarlar .env değerlerinin üzerine uygulanır; pano yalnızca TRELLO_BOARD_IDS ortam değişkeninden gelir', () => {
    const env = sendConfig();
    // Eski kayıtlarda Panolar sayfasından kalmış (boş) pano seçimi bulunabilir: yok sayılır
    const saved = JSON.parse('{"boardIds":[],"recipients":["x@ornek.com"],"frequency":"monthly"}');
    const c = applySettings(env, saved);
    assert.deepEqual(c.boardIds, ['demo']);
    assert.deepEqual(c.mailTo, ['x@ornek.com']);
    assert.equal(c.frequency, 'monthly');
    assert.equal(c.reportTitle, env.reportTitle);
    assert.equal(applySettings(env, null), env);
  });
});

describe('zamanlanmış gönderim (panel ayarlarıyla)', () => {
  let db: Db & { close(): Promise<void> };
  let repo: Repository;
  before(async () => {
    db = await createTestDb();
    repo = new Repository(db);
  });
  after(() => db.close());
  beforeEach(async () => {
    await db.exec('TRUNCATE report_runs, board_stats, job_locks, settings RESTART IDENTITY CASCADE');
  });

  const run = (now: Date, mailer = fakeMailer(), ignoreSchedule = false) =>
    runScheduled({ config: sendConfig(), repo, now, client: fakeTrello(() => now), mailer, writeFiles: false, ignoreSchedule });

  it('panelde seçilen gün ve alıcılarla gönderir', async () => {
    await repo.saveSettings({ ...settingsFromConfig(sendConfig()), weekday: 2, recipients: ['panel@ornek.com'] });
    const mailer = fakeMailer();
    assert.equal((await run(MONDAY_9, mailer)).skipped, 'not-due', 'pazartesi artık gönderim günü değil');
    const tuesday = await run(new Date(MONDAY_9.getTime() + DAY), mailer);
    assert.equal(tuesday.status, 'sent');
    assert.deepEqual(mailer.sent[0]!.to, ['panel@ornek.com']);
  });

  it('panelden duraklatılınca göndermez; elle tetikleme takvimi atlar', async () => {
    await repo.saveSettings({ ...settingsFromConfig(sendConfig()), enabled: false });
    assert.equal((await run(MONDAY_9)).skipped, 'disabled');
    assert.equal((await run(MONDAY_9, fakeMailer(), true)).status, 'sent');
  });

  it('ayarları ve arşivi okur: gidişat ve tek rapor ayrıntısı', async () => {
    await run(MONDAY_9);
    await run(new Date(MONDAY_9.getTime() + 7 * DAY));
    const trend = await repo.trend(8);
    assert.equal(trend.length, 2);
    assert.ok(trend[0]!.periodEnd < trend[1]!.periodEnd, 'eskiden yeniye');
    assert.equal(trend[1]!.totals.completed, 4);

    const [latest] = await repo.recentRuns(1);
    const detail = await repo.getRun(latest!.id);
    assert.equal(detail?.status, 'sent');
    assert.match(detail?.html ?? '', /<html lang="tr">/);
    assert.deepEqual(detail?.boards.map((b) => b.boardName), ['Makale Üretim Panosu']);
    assert.equal(await repo.getRun(9999), null);
  });
});
