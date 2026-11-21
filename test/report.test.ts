import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { demoSnapshot } from './fixture.ts';
import { createResendMailer, MailError, type MailMessage, type Mailer } from '../src/mail/resend.ts';
import { analyze, analyzeOptions, membersOnlyWriters, UNASSIGNED } from '../src/report/analyze.ts';
import { listedArticles, changeBadge, compareLabel, daysText, durationText, esc, MAX_EMAIL_BYTES, projectGroups, renderPanelHtml, renderReport, textOn } from '../src/report/html.ts';
import { fileStamp, runReport } from '../src/run.ts';
import { fakeTrello } from './helpers.ts';

const NOW = new Date('2026-11-07T09:00:00Z');
/** Varsayılan ayarlarla (Yayında = hattın sonu, Onaylanmış Seriler rapor dışı) örnek panonun analizi */
const demoStats = (snap = demoSnapshot(NOW)) => [analyze(snap, analyzeOptions(loadConfig({}), NOW, 7))];

describe('ayarlar', () => {
  it('varsayılanları uygular', () => {
    const c = loadConfig({});
    assert.equal(c.frequency, 'weekly');
    assert.equal(c.weekday, 1);
    assert.equal(c.sendHour, 9);
    assert.equal(c.enabled, true);
    assert.equal(c.timezone, 'Europe/Istanbul');
    assert.deepEqual(c.boardIds, []);
    assert.ok(c.doneListNames.includes('Tamamlandı'));
    assert.ok(c.doneListNames.includes('Yayında'));
    assert.deepEqual(c.ignoreListNames, ['Onaylanmış Seriler']);
    assert.deepEqual(c.reviseListNames, ['Revize', 'Revizyon', 'Düzeltme']);
  });

  it('hatalı değerleri anlaşılır biçimde reddeder', () => {
    assert.throws(() => loadConfig({ REPORT_BRAND_COLOR: 'mavi' }), /REPORT_BRAND_COLOR/);
    assert.throws(() => loadConfig({ REPORT_TO: 'a@b.com, yanlis-adres' }), /yanlis-adres/);
    assert.throws(() => loadConfig({ REPORT_TIMEZONE: 'Ay/Istanbul' }), /REPORT_TIMEZONE/);
    assert.throws(() => loadConfig({ REPORT_WEEKDAY: '8' }), /REPORT_WEEKDAY/);
    assert.throws(() => loadConfig({ REPORT_FREQUENCY: 'günlük' }), /REPORT_FREQUENCY/);
    assert.equal(loadConfig({ REPORT_FREQUENCY: 'Aylık' }).frequency, 'monthly');
  });

  it('virgüllü listeleri ayırır', () => {
    const c = loadConfig({ TRELLO_BOARD_IDS: ' abc , def,', REPORT_TO: 'a@b.com,c@d.org' });
    assert.deepEqual(c.boardIds, ['abc', 'def']);
    assert.deepEqual(c.mailTo, ['a@b.com', 'c@d.org']);
  });
});

describe('HTML rapor', () => {
  const meta = { title: 'Haftalık Trello Raporu', brandColor: '#1F4ED8', timezone: 'Europe/Istanbul', generatedAt: NOW };

  it('konu satırında dönem ve özet sayılar bulunur', () => {
    const r = renderReport(demoStats(), meta);
    assert.equal(r.subject, 'Haftalık Trello Raporu: 31 Eki – 7 Kas 2026 · 4 makale yayına alındı, 13 makale ilerledi');
    assert.match(r.html, /<html lang="tr">/);
    assert.match(r.text, /1\. ÖZET\nYayına alındı: 4/);
    assert.match(r.text, /2\. MAKALELER NEREDE\?\nYazımda ya da revizede olan ve revizeden geçmiş, yazar atanmış makaleler projeye göre/);
    assert.ok(!r.text.includes('genelde 35 gündür burada'), 'aşama satırları kaldırıldı');
  });

  it('raporu sırasıyla numaralı bölümlere ayırır; içindekiler satırı ve Dikkat gerekenler bölümü yok', () => {
    const r = renderReport(demoStats(), meta);
    const html = r.html;
    const titles = ['Özet', 'Makaleler nerede?', 'Kişiler', 'Seriler'];
    // Kullanıcı isteğiyle kaldırıldı: "Yayına alınanlar" listesi (sayısı Özet'te kalır) ve "Bu raporda:" içindekiler satırı
    assert.ok(!html.includes('Yayına alınanlar') && !html.includes('#yayinlananlar'), 'Yayına alınanlar bölümü yok');
    // Kullanıcı isteğiyle kaldırıldı: "Dikkat gerekenler" (bekleyen ve geri gönderilen listeleri); sayıları Özet'te kalır
    for (const gone of ['Dikkat gerekenler', 'Uzun süredir bekleyenler', 'Geri gönderilenler', 'Makale İç Onay → Makale Revize']) {
      assert.ok(!html.includes(gone) && !r.text.includes(gone), gone);
    }
    assert.ok(!r.text.includes('DİKKAT GEREKENLER'));
    assert.match(html, /Uzun süredir bekliyor[\s\S]{0,400}>12<\/div>/, 'Özet kutusunda bekleyen sayısı kalır');
    assert.match(html, /Geri gönderildi[\s\S]{0,400}>3<\/div>/, 'Özet kutusunda geri gönderilen sayısı kalır');
    assert.ok(!html.includes('Bu raporda') && !html.includes('href="#'), 'içindekiler satırı yok');
    let last = html.indexOf('class="hero"');
    assert.ok(last > 0, 'başlık bandı');
    titles.forEach((title, i) => {
      const at = html.indexOf(`>${i + 1}</div>`, last);
      assert.ok(at > last, `${i + 1}. bölüm numarası sırada değil`);
      assert.ok(html.slice(at, at + 400).includes(`>${title}</div>`), `${i + 1}. bölüm: ${title}`);
      last = at;
    });
    assert.ok(html.includes('Öne çıkanlar'));
    // "Makaleler nerede?" bölümünde aşama çubukları yok (kullanıcı isteği); aşama bilgisi Özet'teki öne çıkanlarda
    assert.ok(!html.includes('✓ Makale Canlı Yayında') && !html.includes('gündür burada'), 'aşama çubukları kaldırıldı');
    assert.match(html, /En çok makale <strong[^>]*>Makaleye Başlananlar<\/strong> aşamasında: 8 makale\./);
    assert.match(html, /En uzun bekleme <strong[^>]*>Uzman Onayı<\/strong> aşamasında: makaleler genelde <strong[^>]*>35 gündür<\/strong> orada\./);
    // "Bu rapor nasıl hazırlandı?" bölümü yok; e-postanın altında yalnızca oluşturulma satırı
    assert.ok(!html.includes('Bu rapor nasıl hazırlandı') && !html.includes('Rapora alınmayanlar'));
    assert.match(html, /tarihinde Trello verilerinden otomatik oluşturuldu\.\s*</);
    for (const jargon of ['ortanca', 'bu dönem +', 'Hatta ']) assert.ok(!html.includes(jargon), `teknik ifade kalmamalı: ${jargon}`);
    assert.ok(!html.includes('Teslim tarihi geçenler') && !html.includes('Yaklaşan teslimler'));
    assert.ok(!html.includes('ONAYLANMIŞ') && !html.includes('ŞABLON'), 'katalog ve şablon kartları listelenmez');
  });

  it('kart adlarındaki HTML\'i etkisizleştirir, güvensiz bağlantıyı kullanmaz', () => {
    const snap = demoSnapshot(NOW);
    // "Makaleler nerede?" listesinde e-postada da görünen (revizede, geri gönderilmiş) makale
    const listed = snap.cards.find((c) => c.name === 'Fıkıh 18')!;
    listed.name = '<img src=x onerror=alert(1)>';
    listed.shortUrl = 'javascript:alert(1)';
    snap.board.name = 'Pano "A" & <B>';
    const html = renderReport(demoStats(snap), meta).html;
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('javascript:'));
    assert.ok(html.includes('Pano &quot;A&quot; &amp; &lt;B&gt;'));
  });

  it('önceki dönem varsa değişim oklarını iyi/kötü rengine göre çizer', () => {
    const stats = demoStats();
    const prev = { active: 28, done: 8, progressPct: 22, created: 4, completed: 2, overdue: 0, dueSoon: 0, unassigned: 10, stale: 14, advanced: 13, returned: 5 };
    const r = renderReport(stats, { ...meta, previous: prev, periodDays: 7 });
    assert.match(r.html, /color:#067647[^>]*>▲ 2</); // yayına alınan 2 -> 4: yeşil artış
    assert.match(r.html, /color:#067647[^>]*>▼ 2</); // bekleyen 14 -> 12: yeşil düşüş
    assert.match(r.html, /color:#5B6576[^>]*>▼ 2</); // revizyona dönen 5 -> 3: nötr
    assert.match(r.html, /= değişmedi/); // aşama ilerleyen 13 -> 13
    assert.match(r.html, /Oklar geçen haftaya göre değişimi gösterir/);
    assert.match(r.text, /Yayına alındı: 4 \(önceki dönem: 2\)/);

    const without = renderReport(stats, meta).html;
    assert.ok(!without.includes('▲') && !without.includes('Oklar'));
  });

  it('eski arşiv kaydıyla karşılaştırırken kayıtta olmayan sayıya ok çizmez', () => {
    const prev = { active: 28, done: 8, progressPct: 22, created: 4, completed: 2, overdue: 0, dueSoon: 0, unassigned: 10, stale: 14 };
    const html = renderReport(demoStats(), { ...meta, previous: prev, periodDays: 7 }).html;
    assert.equal(html.match(/[▲▼] \d/g)?.length, 2, 'yalnızca yayına alınan ve bekleyen');
    assert.ok(!html.includes('= değişmedi'));
  });

  it('panel sürümü sayfaya gömülür: ayrı belge değil, panelin tema renkleriyle; e-posta sürümünü etkilemez', () => {
    const snap = demoSnapshot(NOW);
    const card = snap.cards.find((c) => c.name === 'Fıkıh 18')!;
    card.name = '<img src=x onerror=alert(1)>';
    card.shortUrl = 'https://trello.com/c/abc';
    const html = renderPanelHtml(demoStats(snap), meta);
    assert.match(html, /^<div class="tr-rapor"/);
    assert.ok(!/<html|<body|<!doctype/i.test(html), 'tam belge değil, HTML parçası');
    assert.ok(html.includes('var(--color-ink)') && html.includes('var(--color-accent)'), 'panel renkleri');
    assert.ok(!html.includes('#F2F4F7') && !html.includes('#1F4ED8'), 'e-postanın gri kenarı ve renkli bandı yok');
    for (const title of ['Özet', 'Makaleler nerede?', 'Kişiler', 'Seriler']) assert.ok(html.includes(`>${title}</div>`), title);
    assert.ok(!html.includes('Dikkat gerekenler'), 'panelde de Dikkat gerekenler yok');
    assert.ok(!html.includes('<img src=x') && html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'kart adı kaçışlı');
    assert.match(html, /<a target="_blank" rel="noopener noreferrer" href="https:\/\/trello\.com\/c\/abc"/);
    assert.ok(!html.includes('Bu raporda') && !html.includes('href="#'), 'panelde de içindekiler satırı yok');
    // Panel sürümünden sonra e-posta yine sabit renklerle üretilir
    assert.match(renderReport(demoStats(), meta).html, /background:#F2F4F7/);
  });

  it('bekleme süresini "90+ gün" biçiminde yazar', () => {
    assert.equal(daysText(12), '12 gün');
    assert.equal(daysText(90, true), '90+ gün');
    assert.equal(durationText(0.4), '1 günden az');
    assert.equal(durationText(33.6), '34 gün');
  });

  it('"Makale süreleri" bölümü yok; yayına alınanların ortalama süresi Özet\'te kalır', () => {
    const r = renderReport(demoStats(), meta);
    assert.match(r.html, /yayına alınan makaleler yazarda ortalama <strong[^>]*>7 gün<\/strong>, revizede <strong[^>]*>2 gün<\/strong>/);
    // Kullanıcı isteğiyle kaldırıldı: aşamalarda geçen süre ve yazar süreleri
    for (const gone of ['Makale süreleri', 'Aşamalarda geçen süre', 'Yazar süreleri', '#sureler']) assert.ok(!r.html.includes(gone), gone);
    assert.ok(!r.text.includes('MAKALE SÜRELERİ'));
    assert.match(r.text, /4\. SERİLER/);
    assert.ok(!r.html.includes('atanmadan') && !r.html.includes('sorumluda'), 'eski "sorumluda" kalemi ve atanmadan geçen süre gösterilmez');
    assert.ok(!r.html.includes('Uyarı:'), 'listeler eşleştiğinde uyarı kutusu yok');
  });

  it('"Makaleler nerede?": yazımda, revizede ya da revizeden geçmiş yazarlı makaleler, projeye göre; her makale ayrı satırda', () => {
    const stats = demoStats();
    const r = renderReport(stats, meta);
    const at = r.html.indexOf('>Makaleler nerede?</div>');
    const next = r.html.indexOf('>Kişiler</div>');
    const section = r.html.slice(at, next);
    // Bölümde yalnızca proje listesi: aşama çubukları ve "Projeler" alt başlığı yok
    assert.ok(!section.includes('>Projeler<') && !section.includes('gündür burada'), 'yalnızca proje listesi');
    assert.match(section, /Yazımda ya da revizede olan ve revizeden geçmiş \(şu an onayda, SEO'da ya da yayına hazır olabilir\), yazar atanmış makaleler seriye/);
    // Kullanıcı istekleri: yazarda (yazım aşaması) ve revizede olanlar, bir de revizeden geçmiş olanlar (şu an onayda olsa da)
    const stages = new Set([...section.matchAll(/<br>([^<]+?) · Yazar: /g)].map((m) => m[1]));
    assert.deepEqual([...stages].sort(), ['Makale Revize', 'Makale İç Onay', 'Makaleye Başlananlar']);
    assert.match(section, /Fıkıh 10 \/ Rüya Çeşitleri(<\/a>)?<\/b><br>Makale İç Onay · Yazar: [^<]+<br>Revize: 2 kez, [^<]+ · <b[^>]*>↩ 1 kez geri gönderildi/, 'revizeden geçmiş onaydaki makale');
    // Revizeden geçmemiş onaydaki makaleler gösterilmez
    const writerOrRevise = ['Makaleye Başlananlar', 'Makale Revize'];
    const hidden = stats[0]!.articles!.filter((c) => c.writers?.length && !writerOrRevise.includes(c.listName) && !c.times?.reviseCount && !c.sentBack);
    assert.ok(hidden.length > 0);
    for (const c of hidden) assert.ok(!section.includes(esc(c.name)), c.name);
    // Yazar atanmamış makaleler gösterilmez (kullanıcı isteği): hiçbirine yazar atanmamış Sureler projesi hiç çıkmaz
    assert.ok(!section.includes('Yazar atanmamış') && !section.includes('Siyer 18 - Hicret'), 'atanmamış makale yok');
    assert.ok(!section.includes('>Sureler</td>'), 'yazarsız proje gösterilmez');
    // En kalabalık proje önce; başlıkta gösterilen makale sayısı. Yayındaki sayı gösterilmez (kullanıcı isteği)
    assert.ok(section.indexOf('>Fıkıh</td>') < section.indexOf('>Siyer</td>'), 'Fıkıh (4) Siyer\'den (3) önce');
    assert.match(section, /5 makale &nbsp;·&nbsp; <span[^>]*>2 makale geri gönderildi<\/span>/);
    assert.match(section, />3 makale<\/div>/, 'Siyer');
    assert.ok(!section.includes('yayında<') && !section.includes('yayında &nbsp;'), 'proje başlıklarında yayındaki sayı yok');
    assert.ok(!section.includes('Makale Canlı Yayında'), 'yayındaki makale satırı yok');
    // Açılır kapanır liste yok (kullanıcı isteği): e-postada da bütün makaleler ayrı satırda, adına göre
    assert.ok(!section.includes('<details') && !section.includes('<summary'), 'açılır kapanır liste yok');
    assert.equal((section.match(/<br>yazarda<\/td>/g) ?? []).length, listedArticles(stats[0]!).length, 'her makale bir satır');
    assert.ok(!section.includes('makale daha') && !section.includes('E-postada yer sınırı'), 'kısaltılmaz');
    assert.ok(section.indexOf('Fıkıh 14') > 0 && section.indexOf('Fıkıh 14') < section.indexOf('Fıkıh 18') && section.indexOf('Fıkıh 18') < section.indexOf('Fıkıh 21'), 'adına göre');
    assert.match(section, /↩ 1 kez geri gönderildi/);
    // Satırda aşama ve yazar, sağda yazarda geçen süre
    assert.match(section, /<br>Makale Revize · Yazar: Mehmet Kaya, Can Öztürk<br>/);
    assert.match(section, /<br>yazarda<\/td>/);
    // Düz metinde listedeki makalelerin hepsi
    assert.match(r.text, /Yazımda ya da revizede olan ve revizeden geçmiş, yazar atanmış makaleler projeye göre \(aşama/);
    assert.match(r.text, /Fıkıh — 5 makale\n/);
    assert.ok(!/— \d+ makale, \d+ yayında/.test(r.text), 'düz metinde de yayındaki sayı yok');
    assert.ok(!r.text.includes('Sureler — '), 'yazarsız proje düz metinde de yok');
    assert.match(r.text, /- Fıkıh 18 — Makale Revize · Mehmet Kaya, Can Öztürk · yazarda – · revize: 1 kez, [^·]+ · 1 kez geri gönderildi/);
    assert.match(r.text, /- Fıkıh 10 \/ Rüya Çeşitleri — Makale İç Onay · .+ · revize: 2 kez, [^·]+ · 1 kez geri gönderildi/);
    assert.ok(r.html.length < MAX_EMAIL_BYTES, 'e-posta boyut sınırının altında');
  });

  it('e-posta boyut sınırına yaklaşınca proje başına en çok dikkat isteyenler kalır', () => {
    const stats = demoStats();
    // 4. kademe: proje başına 1 makale
    const html = renderReport(stats, meta, 3).html;
    const section = html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'));
    // Fıkıh: geri gönderilenlerden yazarda en uzun kalan (Fıkıh 10) kalır
    assert.ok(section.includes('Fıkıh 10 / Rüya Çeşitleri') && !section.includes('Fıkıh 18') && !section.includes('Fıkıh 21'), 'geri gönderilen kalır');
    assert.match(section, /\+ 4 makale daha/);
    assert.match(section, /E-postada yer sınırı nedeniyle her projenin en çok dikkat isteyen makaleleri/);
  });

  it('panelde açılır kapanır liste yok; her projenin bütün makaleleri açıkça listelenir', () => {
    const stats = demoStats();
    const html = renderPanelHtml(stats, meta);
    const articles = listedArticles(stats[0]!);
    const withWriter = stats[0]!.articles!.filter((c) => c.writers?.length);
    assert.ok(articles.length > 0 && articles.length < withWriter.length, 'yazımda/revizede olmayan ve revizeden geçmemiş makaleler ayıklanır');
    for (const c of articles) {
      const ok = ['Makaleye Başlananlar', 'Makale Revize'].includes(c.listName) || (c.times?.reviseCount ?? 0) > 0 || (c.sentBack ?? 0) > 0;
      assert.ok(ok, `${c.name}: ${c.listName}`);
    }
    // Panoda yazım aşaması bulunamazsa (başka düzende pano) yayın dışındaki tüm aşamalar yazım sayılır: hepsi listelenir
    assert.equal(listedArticles({ ...stats[0]!, writerListNames: [] }).length, withWriter.length);
    assert.ok(!html.includes('<details') && !html.includes('<summary') && !html.includes('details-marker'), 'açılır kapanır liste yok');
    for (const g of projectGroups(stats[0]!)) assert.ok(html.includes(`${esc(g.name)}</td>`), g.name);
    assert.equal((html.match(/<br>yazarda<\/td>/g) ?? []).length, articles.length, 'her makale bir satır');
    for (const c of articles) assert.ok(html.includes(esc(c.name)), c.name);
    const section = html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'));
    assert.ok(!section.includes('makale daha'), 'panelde proje listesi kısaltılmaz');
  });

  it('eski arşiv kaydında (makale listesi yok) bölüm kısa bir notla kalır', () => {
    const [s] = demoStats();
    const html = renderReport([{ ...s!, articles: undefined }], meta).html;
    assert.ok(html.includes('>Makaleler nerede?</div>') && html.includes('Bu rapor kaydında makale listesi yok.'));
    assert.ok(!html.includes('<br>yazarda</td>'));
  });

  it('karşılaştırma ifadesini dönem uzunluğuna göre seçer', () => {
    assert.equal(compareLabel(7), 'geçen haftaya göre');
    assert.equal(compareLabel(30), 'geçen aya göre');
    assert.equal(compareLabel(10), 'önceki 10 güne göre');
    assert.match(changeBadge(3, 5, 'down'), /#067647/);
    assert.match(changeBadge(7, 5, 'down'), /#B42318/);
  });

  it('açık kurumsal renkte koyu, koyu renkte beyaz yazı seçer', () => {
    assert.equal(textOn('#1F4ED8'), '#FFFFFF');
    assert.equal(textOn('#FFD43B'), '#111827');
    assert.equal(esc(`a&b<'"`), 'a&amp;b&lt;&#39;&quot;');
  });
});

describe('çalıştırma akışı', () => {
  let dir: string;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'trello-rapor-'));
  });
  after(() => rm(dir, { recursive: true, force: true }));

  const fakeMailer = (): Mailer & { sent: MailMessage[] } => {
    const sent: MailMessage[] = [];
    return { live: true, sent, send: async (m) => (sent.push(m), { id: 'msg_1' }) };
  };

  const TRELLO = { TRELLO_API_KEY: 'k', TRELLO_TOKEN: 't', TRELLO_BOARD_IDS: 'demo' };

  it('raporu ve istatistikleri dosyaya yazar, göndermez', async () => {
    const mailer = fakeMailer();
    const r = await runReport({ config: loadConfig({ REPORT_OUT_DIR: dir, ...TRELLO }), client: fakeTrello(() => NOW), now: NOW, mailer });
    assert.equal(r.status, 'generated');
    assert.equal(mailer.sent.length, 0);
    assert.ok(r.htmlPath!.endsWith(`rapor-${fileStamp(NOW, 'Europe/Istanbul')}.html`));
    const saved = JSON.parse(await readFile(r.jsonPath!, 'utf8'));
    assert.equal(saved.stats[0].totals.completed, 4);
    assert.equal(r.periodKey, '2026-11-07~7g');
  });

  it('gönderimde HTML ve düz metni birlikte yollar', async () => {
    const mailer = fakeMailer();
    const config = loadConfig({ REPORT_OUT_DIR: dir, ...TRELLO, RESEND_API_KEY: 're_test', REPORT_FROM: 'Rapor <rapor@ornek.com>', REPORT_TO: 'ekip@ornek.com' });
    const r = await runReport({ config, client: fakeTrello(() => NOW), send: true, now: NOW, mailer, writeFiles: false });
    assert.equal(r.status, 'sent');
    assert.equal(r.messageId, 'msg_1');
    assert.equal(r.htmlPath, undefined);
    assert.deepEqual(mailer.sent[0]!.to, ['ekip@ornek.com']);
    assert.match(mailer.sent[0]!.html, /Makaleler nerede\?/);
    assert.match(mailer.sent[0]!.text, /İlerledi \(sonraki aşamaya geçti\): 13/);
  });

  it('e-posta ayarı eksikse Trello\'yu sorgulamadan durur', async () => {
    await assert.rejects(
      runReport({ config: loadConfig({ REPORT_OUT_DIR: dir, TRELLO_API_KEY: 'k', TRELLO_TOKEN: 't', TRELLO_BOARD_IDS: 'x' }), send: true }),
      /RESEND_API_KEY, REPORT_FROM, REPORT_TO/,
    );
  });

  it('Trello bilgisi yoksa eksik ayarı söyler', async () => {
    await assert.rejects(runReport({ config: loadConfig({ REPORT_OUT_DIR: dir }) }), /TRELLO_API_KEY ve TRELLO_TOKEN tanımlı değil/);
  });
});

describe('Resend', () => {
  it('doğru uç noktaya ve başlıkla gönderir', async () => {
    let seen: { url: string; init: RequestInit | undefined } | undefined;
    const mailer = createResendMailer('re_abc', {
      fetch: async (url, init) => {
        seen = { url, init };
        return Response.json({ id: 'e1' });
      },
    });
    const res = await mailer.send({ from: 'a@b.com', to: ['c@d.com'], subject: 'S', html: '<p>h</p>', text: 't' });
    assert.deepEqual(res, { id: 'e1' });
    assert.equal(seen!.url, 'https://api.resend.com/emails');
    assert.equal((seen!.init!.headers as Record<string, string>).Authorization, 'Bearer re_abc');
    assert.deepEqual(JSON.parse(String(seen!.init!.body)), { from: 'a@b.com', to: ['c@d.com'], subject: 'S', html: '<p>h</p>', text: 't' });
  });

  it('reddedilen gönderimde nedenini bildirir', async () => {
    const mailer = createResendMailer('re_abc', {
      fetch: async () => Response.json({ message: 'The domain is not verified.' }, { status: 403 }),
    });
    await assert.rejects(mailer.send({ from: 'a@b.com', to: ['c@d.com'], subject: 'S', html: '', text: '' }), (err: unknown) => {
      assert.ok(err instanceof MailError);
      assert.match(err.message, /domain is not verified/);
      assert.match(err.message, /REPORT_FROM/);
      return true;
    });
  });
});

describe('kişiler tablosu ve yazar seçimi', () => {
  const meta = { title: 'Haftalık Trello Raporu', brandColor: '#1F4ED8', timezone: 'Europe/Istanbul', generatedAt: NOW };

  it('yazar seçimi varsa yalnızca yazarları ve "Atanmamış" satırını gösterir', () => {
    const [all] = demoStats();
    assert.ok(all!.members.some((m) => m.id === 'm-can'), 'örnek panoda Can Öztürk var');
    const st = membersOnlyWriters(all!, ['m-ayse', 'm-mehmet']);
    assert.equal(st.writersOnly, true);
    assert.deepEqual(st.members.map((m) => m.id).filter((id) => id !== UNASSIGNED).sort(), ['m-ayse', 'm-mehmet']);
    assert.equal(st.members.some((m) => m.id === UNASSIGNED), all!.members.some((m) => m.id === UNASSIGNED));

    const html = renderPanelHtml([st], meta);
    const people = html.slice(html.indexOf('id="kisiler"'), html.indexOf('id="sureler"'));
    assert.ok(people.includes('Ayşe Yılmaz') && people.includes('Mehmet Kaya'));
    assert.ok(!people.includes('Can Öztürk') && !people.includes('Zeynep Demir'), 'yazar olmayanlar listelenmez');
    assert.match(people, /yazar olarak seçilen kişiler gösterilir/);
  });

  it('yazar seçimi yoksa ya da boşsa herkesi gösterir', () => {
    const [all] = demoStats();
    assert.equal(membersOnlyWriters(all!, undefined), all);
    assert.equal(membersOnlyWriters(all!, []), all);
  });
});
