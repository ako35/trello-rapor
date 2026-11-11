import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runDiagnostics, orgDomain, senderDomain, type Check, type DnsLookup } from '../src/diagnostics.ts';
import type { FetchLike } from '../src/trello/client.ts';
import { fakeTrello, sendConfig } from './helpers.ts';

const NOW = new Date('2026-11-09T05:00:00Z');
const GOOD_ENV = { ADMIN_PASSWORD: 'cok-uzun-bir-panel-sifresi', CRON_SECRET: 'abcdefghijklmnop1234' };

const resend = (status: number, body: unknown): FetchLike => async () => Response.json(body, { status });
const dnsWith = (records: Record<string, string[]>): DnsLookup => ({
  txt: async (name) => {
    if (records[name]) return records[name]!;
    throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  },
  cname: async () => {
    throw new Error('ENODATA');
  },
});
const find = (checks: Check[], title: string): Check => {
  const c = checks.find((x) => x.title === title || x.title.startsWith(title));
  assert.ok(c, `"${title}" kontrolü yok: ${checks.map((x) => x.title).join(', ')}`);
  return c;
};

describe('kurulum kontrolü', () => {
  it('her şey hazırsa hata vermez; pano ayrıntısını ve rapor boyutunu raporlar', async () => {
    const checks = await runDiagnostics(sendConfig(), {
      env: GOOD_ENV,
      client: fakeTrello(() => NOW),
      fetch: resend(200, { data: [{ name: 'ornek.com', status: 'verified', region: 'eu-west-1' }] }),
      dns: dnsWith({ '_dmarc.ornek.com': ['v=DMARC1; p=none;'] }),
      now: NOW,
    });
    assert.deepEqual(checks.filter((c) => c.status === 'fail').map((c) => c.title), []);
    const board = find(checks, 'Pano: Makale Üretim Panosu').detail;
    assert.match(board, /Yayında sayılan: Makale Canlı Yayında\./);
    assert.match(board, /4 kart yayına alındı, 13 kart aşama ilerledi, 3 kart geri gönderildi/);
    assert.match(board, /Rapor dışı: Onaylanmış Seriler\./);
    assert.match(board, /Revize sayılan: Makale Revize \(sorumlunun süresi burada durur\)\./);
    assert.match(board, /Sayılmayan: 1 şablon, 2 bölüm başlığı kartı\./);
    assert.match(find(checks, 'Rapor boyutu').detail, /KB/);
    assert.match(find(checks, 'Gönderen alan adı').detail, /doğrulanmış/);
    assert.match(find(checks, 'DMARC').detail, /p=none/);
    assert.equal(checks[0]!.group, 'Panel ve güvenlik', 'gruplar sabit sırada');
  });

  it('yalnızca gönderim yetkili Resend anahtarında DNS kayıtlarına bakar', async () => {
    const checks = await runDiagnostics(sendConfig(), {
      env: GOOD_ENV,
      client: fakeTrello(() => NOW),
      fetch: resend(401, { name: 'restricted_api_key', message: 'This API key is restricted to only send emails' }),
      dns: dnsWith({ 'resend._domainkey.ornek.com': ['p=MIGf...'] }),
      now: NOW,
    });
    assert.equal(find(checks, 'Resend anahtarı').status, 'ok');
    assert.equal(find(checks, 'DKIM imzası').status, 'ok');
    assert.equal(find(checks, 'DMARC').status, 'warn');
  });

  it('geçersiz anahtar, doğrulanmamış alan adı ve ücretsiz adresi yakalar', async () => {
    const base = { env: GOOD_ENV, client: fakeTrello(() => NOW), dns: dnsWith({}), now: NOW };
    const invalid = await runDiagnostics(sendConfig(), { ...base, fetch: resend(400, { name: 'validation_error', message: 'API key is invalid' }) });
    assert.equal(find(invalid, 'Resend anahtarı').status, 'fail');

    const pending = await runDiagnostics(sendConfig(), { ...base, fetch: resend(200, { data: [{ name: 'ornek.com', status: 'pending' }] }) });
    assert.equal(find(pending, 'Gönderen alan adı').status, 'fail');
    assert.match(find(pending, 'Gönderen alan adı').detail, /pending/);

    const gmail = await runDiagnostics(sendConfig({ REPORT_FROM: 'Rapor <ekip@gmail.com>' }), { ...base, fetch: resend(200, { data: [] }) });
    assert.equal(find(gmail, 'Gönderen adres').status, 'fail');
  });

  it('eksik ayarları ve zayıf anahtarları bildirir', async () => {
    const checks = await runDiagnostics(sendConfig({ TRELLO_BOARD_IDS: '', REPORT_TO: '', DONE_LIST_NAMES: 'Yok' }), {
      env: { ADMIN_PASSWORD: 'kisa', CRON_SECRET: 'türkçe-karakterli' },
      client: fakeTrello(() => NOW),
      fetch: resend(200, { data: [{ name: 'ornek.com', status: 'verified' }] }),
      dns: dnsWith({}),
      now: NOW,
    });
    assert.equal(find(checks, 'Panel şifresi').status, 'warn');
    assert.equal(find(checks, 'Otomatik gönderim anahtarı').status, 'fail');
    assert.equal(find(checks, 'Pano seçimi').status, 'fail');
    assert.equal(find(checks, 'Alıcılar').status, 'fail');
    assert.equal(find(checks, 'Neon bağlantısı').status, 'warn');
  });

  it('"yayında" listesi bulunamayan panoyu, listelerini sayarak uyarır', async () => {
    const checks = await runDiagnostics(sendConfig({ DONE_LIST_NAMES: 'Kapandı' }), {
      env: GOOD_ENV,
      client: fakeTrello(() => NOW),
      fetch: resend(200, { data: [{ name: 'ornek.com', status: 'verified' }] }),
      dns: dnsWith({}),
      now: NOW,
    });
    const board = find(checks, 'Pano: Makale Üretim Panosu');
    assert.equal(board.status, 'warn');
    assert.match(board.detail, /Makale İç Onay, Görsel Ekleme, .*, Makale Canlı Yayında/);
    assert.match(board.detail, /"Yayında sayılan listeler"/);
  });

  it('gönderen alan adını ve kurumsal alan adını çıkarır', () => {
    assert.equal(senderDomain('Rapor <rapor@Mail.Sirket.com.tr>'), 'mail.sirket.com.tr');
    assert.equal(senderDomain('rapor@ornek.com'), 'ornek.com');
    assert.equal(senderDomain('adres-yok'), null);
    assert.equal(orgDomain('mail.sirket.com.tr'), 'sirket.com.tr');
    assert.equal(orgDomain('updates.ornek.com'), 'ornek.com');
    assert.equal(orgDomain('ornek.io'), 'ornek.io');
  });
});
