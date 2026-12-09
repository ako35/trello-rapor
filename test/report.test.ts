import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { demoSnapshot } from './fixture.ts';
import { createResendMailer, MailError, type MailMessage, type Mailer } from '../src/mail/resend.ts';
import { analyze, analyzeOptions, NO_LABEL, type BoardStats, type StageDwellStat } from '../src/report/analyze.ts';
import { shortStage, daysText, durationText, esc, MAX_EMAIL_BYTES, renderPanelHtml, renderReport, textOn } from '../src/report/html.ts';
import { fileStamp, runReport } from '../src/run.ts';
import { scoreWriters } from '../src/report/writers.ts';
import { fakeTrello } from './helpers.ts';

const NOW = new Date('2026-11-07T09:00:00Z');
/** Varsayılan ayarlarla (Yayında = hattın sonu, Onaylanmış Seriler rapor dışı) örnek panonun analizi */
const demoStats = (snap = demoSnapshot(NOW)) => [analyze(snap, analyzeOptions(loadConfig({}), NOW, 7))];
/** Daha çok aşamanın izlendiği ayarla (revize, iç onay ve uzman onayı da): kart çeşitleri ve kısaltma için */
const watchStats = () => [analyze(demoSnapshot(NOW), analyzeOptions(loadConfig({ WATCH_STAGES: 'Başlanan=14,Revize=4,İç Onay=3,Uzman=30' }), NOW, 7))];
/** Kaldırılan uyarı grafiğinin satırları (2026-11-30'dan beri hiç olmamalı): [makale, en son kimde, çubuk %, renk, gün] */
/**
 * "Ortalama kalma süresi" karşılaştırmasının satırları (uyarı grafiğinden ayrımı: 3 px boşluk):
 * [aşama, çubuk %, renk, ortalama]. Adın yanında rozet yok (2026-12-01): olsaydı satır eşleşmezdi.
 */
const dwellRows = (section: string): string[][] =>
  [...section.matchAll(/<td width="46%" style="padding:3px[^>]*><div[^>]*>([^<]+)<\/div><\/td><td[^>]*><div style="width:(\d+)%;[^"]*background:([^"]+)"><\/div><\/td><td[^>]*>([^<]+)<\/td>/g)].map((m) => m.slice(1));
const chartRows = (section: string): string[][] =>
  [...section.matchAll(/<td width="46%" style="padding:4px[^>]*><div[^>]*>(?:<a [^>]*>)?([^<]+)(?:<\/a>)?<\/div><div[^>]*>([^<]+)<\/div><\/td><td[^>]*><div(?: title="[^"]*")? style="width:(\d+)%;[^"]*background:([^"]+)"><\/div><\/td><td[^>]*>([^<]+)<\/td>/g)].map((m) => m.slice(1));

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
    assert.match(r.text, /^1\. ÖZET\nYayında: 12 \/ 42 makale \(%29\)\n/);
    assert.match(r.text, /2\. MAKALE AŞAMALARI\nOrtalama kalma süresi \(son 30 günde aşamadan çıkanlar\):\n- Görsel Ekleme: 2 gün\n- SEO Onayı: 2 gün\n/);
    assert.ok(!r.text.includes('genelde 35 gündür burada'), 'aşama satırları kaldırıldı');
  });

  it('raporu sırasıyla numaralı bölümlere ayırır; içindekiler satırı ve Dikkat gerekenler bölümü yok', () => {
    const r = renderReport(demoStats(), meta);
    const html = r.html;
    const titles = ['Özet', 'Makale aşamaları'];
    // Kullanıcı isteğiyle kaldırıldı: "Yayına alınanlar" listesi (sayısı Özet'te kalır) ve "Bu raporda:" içindekiler satırı
    assert.ok(!html.includes('Yayına alınanlar') && !html.includes('#yayinlananlar'), 'Yayına alınanlar bölümü yok');
    // Kullanıcı isteğiyle kaldırıldı: "Dikkat gerekenler" (bekleyen ve geri gönderilen listeleri); sayıları Özet'te kalır
    for (const gone of ['Dikkat gerekenler', 'Uzun süredir bekleyenler', 'Geri gönderilenler', 'Makale İç Onay → Makale Revize']) {
      assert.ok(!html.includes(gone) && !r.text.includes(gone), gone);
    }
    assert.ok(!r.text.includes('DİKKAT GEREKENLER'));
    assert.ok(!html.includes('Bu raporda') && !html.includes('href="#'), 'içindekiler satırı yok');
    // Başlık bandı kullanıcı isteğiyle kaldırıldı; bölümler belgenin başından itibaren sırayla
    let last = 0;
    titles.forEach((title, i) => {
      const at = html.indexOf(`text-align:center">${i + 1}</div>`, last);
      assert.ok(at > last, `${i + 1}. bölüm numarası sırada değil`);
      assert.ok(html.slice(at, at + 400).includes(`>${title}</div>`), `${i + 1}. bölüm: ${title}`);
      last = at;
    });
    // Kullanıcı isteğiyle kaldırıldı: Özet'teki "Öne çıkanlar" kutusu (en kalabalık ve en uzun bekleyen aşama, ortalama süreler, yeni ve atanmamış makaleler)
    for (const gone of ['Öne çıkanlar', 'En çok makale', 'henüz kimseye atanmamış', 'yeni makale</strong> eklendi']) {
      assert.ok(!html.includes(gone) && !r.text.includes(gone), gone);
    }
    // "En uzun bekleme" Özet'te yok (Öne çıkanlar kutusuyla kaldırıldı); Makale aşamaları'ndaki satırı da 2026-12-01'de kaldırıldı
    assert.ok(!html.slice(0, html.indexOf('>Makale aşamaları</div>')).includes('En uzun bekleme'));
    assert.ok(!r.text.slice(0, r.text.indexOf('2. MAKALE AŞAMALARI')).includes('En uzun bekleme'));
    // "Makale aşamaları" bölümünde aşama çubukları yok (kullanıcı isteği)
    assert.ok(!html.includes('✓ Makale Canlı Yayında') && !html.includes('gündür burada'), 'aşama çubukları kaldırıldı');
    // "Bu rapor nasıl hazırlandı?" bölümü yok; e-postanın altında yalnızca oluşturulma satırı
    assert.ok(!html.includes('Bu rapor nasıl hazırlandı') && !html.includes('Rapora alınmayanlar'));
    assert.match(html, /tarihinde Trello verilerinden otomatik oluşturuldu\.\s*</);
    for (const jargon of ['ortanca', 'bu dönem +', 'Hatta ']) assert.ok(!html.includes(jargon), `teknik ifade kalmamalı: ${jargon}`);
    assert.ok(!html.includes('Teslim tarihi geçenler') && !html.includes('Yaklaşan teslimler'));
    assert.ok(!html.includes('ONAYLANMIŞ') && !html.includes('ŞABLON'), 'katalog ve şablon kartları listelenmez');
  });

  it('liste ve pano adlarındaki HTML\'i etkisizleştirir, güvensiz bağlantıyı kullanmaz', () => {
    const snap = demoSnapshot(NOW);
    // "Makale aşamaları"ndaki karşılaştırmada görünen aşama (liste) adı
    // (Örnek panonun liste nesneleri testler arasında ortak: yerinde değiştirmek yerine kopyası)
    snap.lists = snap.lists.map((l) => (l.name === 'Makale İç Onay' ? { ...l, name: '<img src=x onerror=alert(1)>' } : l));
    snap.board.name = 'Pano "A" & <B>';
    snap.board.url = 'javascript:alert(1)';
    const html = renderReport(demoStats(snap), meta).html;
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('<B>'), 'pano adı kaçışsız yazılmaz');
    // Pano adı (başlık bandı kaldırıldığından) çok panolu raporda her panonun başlığında görünür; güvensiz bağlantı kullanılmaz
    const multi = renderReport([...demoStats(snap), ...demoStats(snap)], meta).html;
    assert.ok(multi.includes('Pano &quot;A&quot; &amp; &lt;B&gt;') && !multi.includes('<B>'));
    for (const h of [html, multi]) assert.ok(!h.includes('javascript:'));
  });

  it('en üstteki başlık bandı yok (kullanıcı isteği 2026-11-26): dönem, rapor adı, pano ve yayındaki pay rozeti', () => {
    const r = renderReport(demoStats(), meta);
    const panel = renderPanelHtml(demoStats(), meta);
    for (const html of [r.html, panel]) {
      assert.ok(!html.includes('class="hero"'), 'bant yok');
      assert.ok(!/Yayında %\d+ · /.test(html), 'yayındaki pay rozeti yok');
      assert.ok(!html.includes('>Haftalık Trello Raporu</div>') && !html.includes('31 Eki – 7 Kas 2026</div>'), 'rapor adı ve dönem bantta yok');
    }
    // Rapor doğrudan Özet ile başlar; düz metinde de rapor adı ve dönem satırları yok, konu satırında kalır
    assert.ok(panel.indexOf('>Özet</div>') > 0 && panel.indexOf('>Özet</div>') < panel.indexOf('>Makale aşamaları</div>'));
    assert.match(r.text, /^1\. ÖZET\n/);
    assert.match(r.subject, /^Haftalık Trello Raporu: 31 Eki – 7 Kas 2026 · /);
  });

  it('Özet\'te yalnızca "Yayında" grafiği var (kullanıcı isteği 2026-11-26): dört kutu ve değişim okları yok', () => {
    const stats = demoStats();
    const prev = { active: 28, done: 8, progressPct: 22, created: 4, completed: 2, overdue: 0, dueSoon: 0, unassigned: 10, stale: 10, advanced: 13, returned: 5 };
    for (const r of [renderReport(stats, meta), renderReport(stats, { ...meta, previous: prev, periodDays: 7 })]) {
      const panel = renderPanelHtml(stats, meta);
      for (const html of [r.html, panel]) {
        const summary = html.slice(html.indexOf('>Özet</div>'), html.indexOf('>Makale aşamaları</div>'));
        for (const gone of ['class="kpi"', '>Yayına alındı<', 'İlerledi', 'Geri gönderildi', 'Uzun süredir bekliyor', 'Canlı yayına giren makale', '▲', '▼', '= değişmedi', 'Oklar ']) {
          assert.ok(!summary.includes(gone), `kaldırıldı: ${gone}`);
        }
        // Başlığın altındaki alt yazı da kaldırıldı (kullanıcı isteği 2026-11-26)
        assert.ok(!html.includes('Makalelerin ne kadarı'), 'Özet alt yazısı kaldırıldı');
        // Kalan: yayındaki pay, yüzde ve çubuk; sayılar eşit genişlikte (tabular-nums)
        assert.match(summary, /Yayında<div[^>]*tabular-nums"><strong[^>]*>12<\/strong> \/ 42 makale canlı yayında<\/div>/);
        assert.match(summary, /tabular-nums">%29<\/td>/);
        // Çubuğun altında hatta kalan makale sayısı (kullanıcı kararı 2026-11-30); kaldırılan dört kutu geri gelmez
        assert.match(summary, /<strong[^>]*>30<\/strong> makale yayına hazırlanıyor<\/div>/);
      }
      const text = r.text.slice(0, r.text.indexOf('2. MAKALE AŞAMALARI'));
      assert.equal(text, '1. ÖZET\nYayında: 12 / 42 makale (%29)\n30 makale yayına hazırlanıyor\n\n');
      assert.ok(!r.text.includes('önceki dönem:'), 'düz metinde önceki dönem karşılaştırması da yok');
    }
    // Sayılar konu satırında kalır
    assert.match(renderReport(stats, meta).subject, /· 4 makale yayına alındı, 13 makale ilerledi$/);
  });

  it('panel sürümü sayfaya gömülür: ayrı belge değil, panelin tema renkleriyle; e-posta sürümünü etkilemez', () => {
    const snap = demoSnapshot(NOW);
    // Panelde görünen aşama (liste) adı; örnek panonun liste nesneleri ortak olduğu için kopyası
    snap.lists = snap.lists.map((l) => (l.name === 'Makale İç Onay' ? { ...l, name: '<img src=x onerror=alert(1)>' } : l));
    const html = renderPanelHtml(demoStats(snap), meta);
    assert.match(html, /^<div class="tr-rapor"/);
    assert.ok(!/<html|<body|<!doctype/i.test(html), 'tam belge değil, HTML parçası');
    assert.ok(html.includes('var(--color-ink)') && html.includes('var(--color-accent)'), 'panel renkleri');
    assert.ok(!html.includes('#F2F4F7') && !html.includes('#1F4ED8'), 'e-postanın gri kenarı ve renkli bandı yok');
    for (const title of ['Özet', 'Makale aşamaları']) assert.ok(html.includes(`>${title}</div>`), title);
    assert.ok(!html.includes('Dikkat gerekenler'), 'panelde de Dikkat gerekenler yok');
    assert.ok(!html.includes('<img src=x') && html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'aşama adı kaçışlı');
    // Bağlantılar (çok panoda pano adı) paneli terk etmesin: yeni sekmede açılır
    const linked = demoStats().map((s) => ({ ...s, board: { ...s.board, url: 'https://trello.com/b/abc' } }));
    assert.match(renderPanelHtml([...linked, ...linked], meta), /<a target="_blank" rel="noopener noreferrer" href="https:\/\/trello\.com\/b\/abc"/);
    assert.ok(!html.includes('Bu raporda') && !html.includes('href="#'), 'panelde de içindekiler satırı yok');
    // Panel sürümünden sonra e-posta yine sabit renklerle üretilir
    assert.match(renderReport(demoStats(), meta).html, /background:#F2F4F7/);
  });

  it('panel ızgarası (kullanıcı isteği 2026-11-30): Özet ve Yazar hedefleri yan yana, Makale aşamaları altta; e-posta tablo düzeninde', () => {
    const snap = demoSnapshot(NOW);
    const opts = analyzeOptions(loadConfig({}), NOW, 7);
    const s = { ...analyze(snap, opts), writers: scoreWriters(snap, opts, { 'Ayşe Yılmaz': 2, 'Can Öztürk': 2 }) };
    const panel = renderPanelHtml([s], meta);
    const cards = (html: string): string[] => [...html.matchAll(/class="(tr-card [^"]+)"/g)].map((m) => m[1]!);
    assert.deepEqual(cards(panel), ['tr-card tr-g-yan', 'tr-card tr-g-yan', 'tr-card tr-g-tam']);
    const at = (title: string): number => panel.indexOf(`>${title}</div>`);
    assert.ok(at('Özet') > 0 && at('Özet') < at('Yazar hedefleri') && at('Yazar hedefleri') < at('Makale aşamaları'), 'sıra korunur');
    // Dar alanda (telefon) tek sütun; raporun alanı 760 px ve üstündeyse 1 : 2, Makale aşamaları tam genişlik
    assert.match(panel, /\.tr-rapor\{container-type:inline-size\}\.tr-rapor \.tr-grid\{display:grid;gap:12px;grid-template-columns:minmax\(0,1fr\)\}/);
    assert.match(panel, /@container \(min-width: 760px\)\{\.tr-rapor \.tr-grid\{grid-template-columns:minmax\(0,1fr\) minmax\(0,2fr\)\}\.tr-rapor \.tr-g-tam\{grid-column:1\/-1\}\}/);
    // Kart içi dikey boşluk eskisi gibi dar (kullanıcı kararı: genişlesin, sıkı kalsın)
    assert.equal(panel.match(/<div class="card" style="padding:16px 24px 14px">/g)?.length, 3);
    // Yazar hedefi yoksa Özet de tam genişlikte
    assert.deepEqual(cards(renderPanelHtml(demoStats(), meta)), ['tr-card tr-g-tam', 'tr-card tr-g-tam']);
    // E-posta ve çok panolu panel tablo düzeninde kalır
    assert.ok(panel.includes('<div class="tr-grid">'));
    assert.ok(!renderReport([s], meta).html.includes('tr-grid'));
    assert.ok(!renderPanelHtml([s, s], meta).includes('class="tr-grid"'));
    // Yazar kartında durum rengi üst kenarda; durum yazısı yok (kullanıcı kararı 2026-11-30: yalnızca renk)
    assert.match(panel, /border-top:3px solid var\(--color-(good|warn|bad)-fill\)/);
    assert.match(renderReport([s], meta).html, /border-top:3px solid #(17B26A|F79009|F04438)/);
    for (const gone of ['Hedef tuttu', 'Tamamlandı', 'İlerliyor', 'Başlamadı']) assert.ok(!panel.includes(gone), gone);
  });

  it('bekleme süresini "90+ gün" biçiminde yazar', () => {
    assert.equal(daysText(12), '12 gün');
    assert.equal(daysText(90, true), '90+ gün');
    assert.equal(durationText(0.4), '1 günden az');
    assert.equal(durationText(33.6), '34 gün');
  });

  it('"Makale süreleri" bölümü yok; yayına alınanların ortalama süresi de gösterilmez', () => {
    const r = renderReport(demoStats(), meta);
    assert.ok(!r.html.includes('yazarda ortalama') && !r.text.includes('yazarda ortalama'), 'Öne çıkanlar kutusuyla kaldırıldı');
    // Kullanıcı isteğiyle kaldırıldı: aşamalarda geçen süre ve yazar süreleri
    for (const gone of ['Makale süreleri', 'Aşamalarda geçen süre', 'Yazar süreleri', '#sureler']) assert.ok(!r.html.includes(gone), gone);
    assert.ok(!r.text.includes('MAKALE SÜRELERİ'));
    assert.match(r.text, /2\. MAKALE AŞAMALARI/);
    assert.ok(!r.html.includes('atanmadan') && !r.html.includes('sorumluda'), 'eski "sorumluda" kalemi ve atanmadan geçen süre gösterilmez');
    assert.ok(!r.html.includes('Uyarı:'), 'listeler eşleştiğinde uyarı kutusu yok');
  });

  it('izlenen aşamalar ve sınırları ayarlanabilir (WATCH_STAGES); analiz en son kimde olduğunu yine hesaplar', () => {
    const [s] = watchStats();
    assert.deepEqual(s!.watchStages, [
      { name: 'Makaleye Başlananlar', days: 14 },
      { name: 'Makale Revize', days: 4 },
      { name: 'Makale İç Onay', days: 3 },
      { name: 'Uzman Onayı', days: 30 },
    ]);
    // Yazar seçimine bakılmaz: Can Öztürk seçilmese de Fıkıh 10 en son eklenen Can Öztürk'te (arşivde kalır)
    const opts = analyzeOptions({ ...loadConfig({ WATCH_STAGES: 'İç Onay=3' }), writers: ['m-ayse', 'm-mehmet', 'm-zeynep'] }, NOW, 7);
    const picked = analyze(demoSnapshot(NOW), opts).articles!.find((c) => c.name === 'Fıkıh 10 / Rüya Çeşitleri')!;
    assert.deepEqual([picked.writers, picked.holder], [['Ayşe Yılmaz'], 'Can Öztürk']);
    // Geçersiz ayar açık hatayla durur
    assert.throws(() => loadConfig({ WATCH_STAGES: 'Başlanan=0' }), /WATCH_STAGES geçersiz: "Başlanan=0"/);
    assert.throws(() => loadConfig({ WATCH_STAGES: 'İç Onay' }), /WATCH_STAGES geçersiz/);
  });

  it('Yazar hedefleri: devreden hedef kartta "4 + 2 devreden" olarak yazar; satırın yeri bütün kartlarda ayrılır', () => {
    const snap = demoSnapshot(NOW);
    const opts = analyzeOptions(loadConfig({}), NOW, 7);
    const base = scoreWriters(snap, opts, { 'Ayşe Yılmaz': 4, 'Can Öztürk': 2 });
    const writers = base.writers.map((x) => (x.name === 'Ayşe Yılmaz' ? { ...x, carried: 2, target: x.target + 2 } : x));
    const s = { ...analyze(snap, opts), writers: { ...base, writers } };
    const r = renderReport([s], meta);
    const ayse = writers.find((x) => x.name === 'Ayşe Yılmaz')!;
    assert.match(r.html, new RegExp(`> / </span>${ayse.target}</div>`), 'hedef devredenle birlikte (4 + 2)');
    assert.match(r.html, /color:#[0-9A-F]{6};padding-top:1px;font-variant-numeric:tabular-nums">4 \+ 2 devreden<\/div>/);
    // Devredeni olmayan kartta aynı satır boş kalır (oranlar aynı hizada)
    assert.match(r.html, /font-variant-numeric:tabular-nums">&nbsp;<\/div>/);
    assert.match(r.text, new RegExp(`- Ayşe Yılmaz: ${ayse.delivered} / ${ayse.target} makale \\(4 \\+ 2 devreden\\)`));
    assert.ok(!/Can Öztürk: .*devreden/.test(r.text), 'devredeni olmayanda yazmaz');
    // Panelde açılan listede de hedef ve devreden yazar
    assert.match(renderPanelHtml([s], meta), /· bu hafta biten \d+ makale · hedef 6 \(4 \+ 2 devreden\)/);
    // Hiçbir yazarda devreden yoksa satır hiç çizilmez
    const none = renderReport([{ ...analyze(snap, opts), writers: base }], meta);
    assert.ok(!none.html.includes('devreden') && !none.text.includes('devreden'));
  });

  it('Yazar hedefleri: yan yana yazar kartları, yalnızca "biten / hedef"; puan yok; panelde karta tıklayınca biten makaleler (kullanıcı isteği 2026-11-29)', () => {
    const snap = demoSnapshot(NOW);
    const opts = analyzeOptions(loadConfig({}), NOW, 7);
    // Örnek veride son 7 günde Mehmet Kaya 1 makale bitirdi, diğerleri bitirmedi
    const s = { ...analyze(snap, opts), writers: scoreWriters(snap, opts, { 'Ayşe Yılmaz': 2, 'Can Öztürk': 2, 'Mehmet Kaya': 2 }) };
    const ws = s.writers.writers;
    assert.ok(ws.length === 3 && ws.some((x) => x.delivered > 0), 'hedefi olan ve makale bitiren yazar var');
    // Puan hesaplanmaya devam eder (arşiv), ama raporda görünmez; geri gönderilen de ceza da görünmez
    const withReturn = { ...s, writers: { ...s.writers, writers: ws.map((x, i) => (i ? x : { ...x, returned: 1, score: 77 })) } };
    const r = renderReport([withReturn], meta);
    const panel = renderPanelHtml([withReturn], meta);
    const sec = (html: string): string => html.slice(html.indexOf('>Yazar hedefleri</div>'), html.indexOf('>Makale aşamaları</div>'));
    const byDone = (list: typeof ws) => [...list].sort((a, b) => b.ratioPct - a.ratioPct || b.delivered - a.delivered || a.name.localeCompare(b.name, 'tr'));
    const order = byDone(ws);
    // Hedefini tutan bir yazarla da: "Hedef tuttu" yazmaz, oranı yeşil
    const metWs = withReturn.writers.writers.map((x, i) => (i ? x : { ...x, delivered: 2, ratioPct: 100, met: true }));
    const met = { ...withReturn, writers: { ...withReturn.writers, writers: metWs } };
    const cases: [string, typeof ws][] = [
      [r.html, withReturn.writers.writers],
      [panel, withReturn.writers.writers],
      [renderReport([met], meta).html, metWs],
      [renderPanelHtml([met], meta), metWs],
    ];
    for (const [html, list] of cases) {
      const w = sec(html);
      // Puan, geri gönderilen, biten listesi, yüzde ve "Hedef tuttu" kartta yok (kullanıcı isteği 2026-11-29)
      for (const gone of ['puan', '>77<', 'geri gönderildi', 'Geri gönderilen', '(−', 'Biten:', 'Hedef tuttu', '%']) {
        assert.ok(!w.replace(/<style>[^<]*<\/style>|style="[^"]*"|width="\d+%"/g, '').includes(gone), `kaldırıldı: ${gone}`);
      }
      // Kartlar tek satırda (tek <tr>), hedefin tamamlanma oranına göre sıralı; her kartta büyük "yazılan / hedef"
      // Kart satırı: kart kapsayıcısından açılan listelere (panel) ya da bölüm sonuna (e-posta) kadar; çubukların kendi tek
      // satırlı tabloları var, dış tabloda ikinci satır yok
      const row = w.slice(w.indexOf('class="yz-cs"'), w.includes('class="yz-ls"') ? w.indexOf('class="yz-ls"') : undefined);
      const cardTds = [...row.matchAll(/<td width="\d+%" valign="top"/g)].map((m) => m.index!);
      assert.equal(cardTds.length, list.length, 'her yazar bir kart');
      assert.ok(!row.slice(cardTds[0], cardTds.at(-1)).includes('</tr><tr>'), 'kartlar tek satırda');
      const names = [...new Set([...row.matchAll(/class="yz-n" style="[^"]*">([^<]+)<\/div>/g)].map((m) => m[1]))];
      assert.deepEqual(names, byDone(list).map((x) => x.name), 'bütün yazarlar aynı satırda, oran sırasıyla');
      const ratioColor = (x: (typeof ws)[number]): string => {
        const m = new RegExp(`font:700 24px[^"]*color:([^;]+);[^"]*">${x.delivered}<span[^>]*> / </span>${x.target}</div>`).exec(row);
        assert.ok(m, `${x.name}: yazılan / hedef öne çıkar`);
        return m[1]!;
      };
      const colors = list.map(ratioColor);
      assert.ok(row.includes('>yazılan / hedef</div>'));
      // Hedefi tutanın oranı ayrı durum renginde (yeşil); hiç yazmayanınkiyle aynı değil
      if (list === metWs) assert.notEqual(colors[0], colors[list.findIndex((x) => x.delivered === 0)]);
    }
    // Panel: her kart aynı gruptaki bir radyo düğmesinin etiketi; yalnızca seçili yazarın listesi açılır. Seçili kartın
    // vurgulu kopyası "hiçbiri" düğmesinin etiketi: aynı karta yeniden tıklamak listeyi kapatır
    const w = sec(panel);
    const key = /<input type="radio" name="(yz-[^"]+)"/.exec(w)![1];
    assert.equal(w.match(new RegExp(`<input type="radio" name="${key}" id="${key}-\\d+"`, 'g'))?.length, ws.length);
    assert.match(w, new RegExp(`<input type="radio" name="${key}" id="${key}-x" class="yz-r-x" checked`), 'başta hiçbiri seçili (liste kapalı)');
    assert.ok(!w.includes('type="checkbox"'), 'birden çok liste açılamaz');
    assert.equal(w.match(new RegExp(`<label for="${key}-\\d+" class="yz-c yz-a `, 'g'))?.length, ws.length);
    assert.equal(w.match(new RegExp(`<label for="${key}-x" class="yz-c yz-b `, 'g'))?.length, ws.length);
    assert.match(w, /\.yz-b\{display:none\}#yz-[^ ]+ \.yz-l\{display:none\}/);
    assert.match(w, /\.yz-r-0:checked~\.yz-cs \.yz-a-0\{display:none\}#yz-[^ ]+ \.yz-r-0:checked~\.yz-cs \.yz-b-0\{display:flex\}#yz-[^ ]+ \.yz-r-0:checked~\.yz-ls \.yz-l-0\{display:block\}/);
    const done = order.find((x) => x.delivered > 0)!;
    const from = w.slice(w.indexOf(`yz-l yz-l-${order.indexOf(done)}"`));
    const list = from.slice(0, from.indexOf('</ul>'));
    assert.match(list, new RegExp(`· bu hafta biten ${done.delivered} makale`));
    for (const c of done.deliveredCards) assert.match(list, new RegExp(`<li[^>]*>(<a [^>]*>)?${esc(c.name)}(</a>)?</li>`), `listede: ${c.name}`);
    // Makale bitirmeyen yazarın listesi bunu söyler
    const idle = order.findIndex((x) => x.delivered === 0);
    assert.match(w.slice(w.indexOf(`yz-l yz-l-${idle}"`)), /^[^]*?Bu hafta biten makale yok\./);
    // E-posta: tıklama çalışmaz; yalnızca kartlar, liste ve kutu yok
    const e = sec(r.html);
    assert.ok(!e.includes('<input') && !e.includes('<label') && !e.includes('yz-l '), 'e-postada açılan liste yok');
    // Kartlar eşit yükseklikte (kullanıcı isteği 2026-11-29): panelde etiket hücrenin tam boyunda, e-postada kenar hücrede
    assert.equal(w.match(/<td width="\d+%" valign="top" style="height:1px"><label [^>]*style="height:100%;box-sizing:border-box;cursor:pointer;flex-direction:column;border:1px solid /g)?.length, ws.length);
    // Dar ekranda bozulmalar giderildi (kullanıcı ekran görüntüsü 2026-11-29): ad kelime ortasından bölünmez ("Muhamme|d"),
    // oran/açıklama/çubuk kartın altına yaslanır (ad kaç satır olursa olsun hizalı), dar ekranda yazılar küçülür
    for (const html of [panel, r.html]) {
      const sw = sec(html);
      assert.ok(!sw.includes('overflow-wrap:anywhere'), 'ad kelime ortasından bölünmez');
      assert.equal(sw.match(/<div class="yz-n" style="[^"]*overflow-wrap:break-word">/g)?.length, ws.length * (html === panel ? 2 : 1));
      assert.equal(sw.match(/<div class="yz-s" style="margin-top:auto">/g)?.length, ws.length * (html === panel ? 2 : 1));
      assert.match(html, /\.yz-p \{ padding-left:3px !important; padding-right:3px !important; \}/);
      assert.match(html, /\.yz-n \{ font-size:13px !important; min-height:2\.5em; \}/);
      assert.match(html, /\.yz-k \{ font-size:10px !important; min-height:2\.6em; \}/);
    }
    assert.match(w, /\.yz-c\{display:flex\}#yz-[^ ]+ \.yz-b\{display:none\}/, 'panelde kart dikey esnek kutu');
    assert.match(w, /\.yz-r-0:checked~\.yz-cs \.yz-b-0\{display:flex\}/);
    assert.equal(e.match(/<td width="\d+%" valign="top" class="yz-p" style="border:1px solid [^"]*border-radius:12px/g)?.length, ws.length);
    assert.match(e, /<table [^>]*style="border-collapse:collapse;border-collapse:separate">[^]*?yz-|<div class="yz-cs"><table [^>]*border-collapse:separate/);
    // Düz metin: her yazar bir satır, yalnızca biten / hedef
    const text = r.text.slice(r.text.indexOf('YAZAR HEDEFLERİ'), r.text.indexOf('MAKALE AŞAMALARI'));
    assert.match(text, /^YAZAR HEDEFLERİ\n- [^\n]+: \d+ \/ 2 makale\n/);
    for (const gone of ['puan', 'geri gönderildi', '%', 'hedef tuttu']) assert.ok(!text.includes(gone), `düz metinde yok: ${gone}`);
    for (const gone of ['Biten: makalenin', 'Biten: revizeye', 'görevin tamamlandığı', 'yeniden teslimler sayılmaz', 'Hedef haftalıktır', 'Puan: hedefin tamamı']) {
      assert.ok(!r.html.includes(gone) && !r.text.includes(gone), gone);
    }
  });

  it('başlık altı yazılar, yazar kutuları ve "Dikkat isteyen" kutusu yok (kullanıcı isteği 2026-11-26)', () => {
    const snap = demoSnapshot(NOW);
    const opts = analyzeOptions(loadConfig({}), NOW, 7);
    const s = { ...analyze(snap, opts), writers: scoreWriters(snap, opts, { 'Ayşe Yılmaz': 2, 'Can Öztürk': 2 }) };
    assert.ok(s.stageDwell!.stages.length > 0 && s.writers.writers.length > 0, 'bölümler dolu');
    const r = renderReport([s], meta);
    const panel = renderPanelHtml([s], meta);
    for (const html of [r.html, panel]) {
      // Bölüm başlıklarının altında yazı yok: Özet, Yazar hedefleri, Makale aşamaları
      for (const title of ['Özet', 'Yazar hedefleri', 'Makale aşamaları']) {
        assert.match(html, new RegExp(`>${title}</div>\\s*</td>`), `${title} başlığının altında yazı yok`);
      }
      const writers = html.slice(html.indexOf('>Yazar hedefleri</div>'), html.indexOf('>Makale aşamaları</div>'));
      for (const gone of ['Son 7 günde', 'hedefini tutturdu', 'hedefini tuttu', 'ortalama puan', '>yazar</div>']) {
        assert.ok(!writers.includes(gone), `Yazar hedefleri: kaldırıldı: ${gone}`);
      }
      assert.match(writers, />yazılan \/ hedef<\/div>/, 'yazar kartları kalır');
      assert.ok(!html.includes('Dikkat isteyen') && !html.includes('makaleden)'), '"Dikkat isteyen" kutusu kaldırıldı');
      assert.ok(!html.includes('yüzde kaçı') && !html.includes('en düşük oran önce'), 'Seriler alt yazısı (bölümle birlikte) yok');
    }
    for (const gone of ['son 7 gün (', 'hedef / biten', 'Dikkat isteyen', 'yazarlı makale', '(yayındaki oran']) {
      assert.ok(!r.text.includes(gone), `düz metinde de yok: ${gone}`);
    }
  });

  it('"Makale aşamaları": son bir ayda (30 gün) aşamalarda ortalama kalma süresi ve en uzun bekleme', () => {
    const stats = demoStats();
    const s = stats[0]!;
    const r = renderReport(stats, meta);
    const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
    // Kullanıcı kararı 2026-11-30: son bir ay (önce 90 gün); başlıkta hangi makalelerden hesaplandığı
    assert.equal(s.stageDwell?.windowDays, 30);
    assert.match(section, /Ortalama kalma süresi <span[^>]*>· son 30 günde aşamadan çıkanlar<\/span>/);
    // Her aşama bir satır, hat sırasıyla (yayın listesi yok); çubuk en uzun ortalamaya göre, renk aşamanın türü
    // (hazırlık gri, yazım mavi, revize turuncu, onay yeşil)
    const rows = dwellRows(section);
    assert.deepEqual(
      rows.map(([name, , , days]) => [name, days]),
      [
        // Gün tam sayı (kullanıcı isteği 2026-12-01): 19,7 → 20, 17,3 → 17, 23,5 → 24, 24,5 → 25, 20,7 → 21, 26,3 → 26
        // Sıra kısadan uzuna (kullanıcı isteği 2026-12-09); eşitlikte hat sırası (Görsel, SEO)
        ['Görsel Ekleme', '2 gün'],
        ['SEO Onayı', '2 gün'],
        ['Revize', '11 gün'],
        ['Makaleye Başlananlar', '12 gün'], // süre yazarın atanmasından başlar (2026-12-09)
        ['Yayına Hazır', '21 gün'],
        ['İç Onay', '21 gün'],
        ['Uzman Onayı', '25 gün'],
        ['Yayın Öncesi SEO Ayarları', '26 gün'],
        ['Transkript ve İçerik Ekleme', '30 gün'],
      ],
    );
    assert.deepEqual([rows[8]![1], rows[3]![1], rows[7]![1]], ['100', '41', '86']);
    assert.deepEqual([rows[3]![2], rows[2]![2], rows[5]![2]], ['#2A78D6', '#EB6834', '#1BAF7A']);
    assert.ok(![rows[3]![2], rows[2]![2], rows[5]![2]].includes(rows[8]![2]!), 'hazırlık aşaması ayrı (nötr) renkte');
    assert.ok(!rows.some(([name]) => /Yayında/.test(name!)), 'yayın listesi yok');
    // Satırın altındaki iş sayısı ve panelde üzerine gelince açılan açıklama kaldırıldı (kullanıcı isteği 2026-11-30)
    const panel = renderPanelHtml(stats, { ...meta, periodDays: 7 });
    for (const html of [section, panel.slice(panel.indexOf('>Makale aşamaları</div>'))]) {
      assert.ok(!/\d+ iş</.test(html) && !/\d+ makale</.test(html), 'satırın altında sayı yok');
      assert.ok(!html.includes(' title="'), 'üzerine gelince açıklama yok');
    }
    assert.ok(!/\(\d+ iş\)/.test(r.text) && r.text.includes('- Makaleye Başlananlar: 12 gün\n'), 'düz metinde de sayı yok');
    for (const html of [r.html, panel]) assert.ok(!/NaN|Infinity|undefined/.test(html), 'sayı hatası yok');
    assert.ok(r.html.length < MAX_EMAIL_BYTES);
  });

  it('"En uzun bekleme" satırı ve "En uzun" rozeti yok; gün sayıları küsuratsız (kullanıcı isteği 2026-12-01)', () => {
    const stats = demoStats();
    const r = renderReport(stats, meta);
    const panel = renderPanelHtml(stats, meta);
    for (const html of [r.html, panel]) {
      assert.ok(!html.includes('En uzun bekleme'), 'satır yok');
      assert.ok(!/ort\. \d/.test(html), '"ort. 30 gün" yazısı yok');
      const section = html.slice(html.indexOf('>Makale aşamaları</div>'));
      // Başlıktan hemen sonra tablo gelir; satırlarda rozet yok, her aşama satırı eşleşir
      assert.match(section, /aşamadan çıkanlar<\/span><\/td><\/tr><tr><td style="padding:0"><table/);
      assert.ok(!section.includes('En uzun') && !section.includes('#FEF0C7') && !section.includes('var(--color-warn-soft)'), 'rozet yok');
      assert.equal(dwellRows(section).length, 9);
      // Günlerde küsurat yok
      assert.ok(!/\d,\d gün/.test(section), 'ondalıklı gün yok');
    }
    assert.ok(!r.text.includes('En uzun') && !r.text.includes('(ort.'), 'düz metinde de yok');
    assert.ok(!/\d,\d gün/.test(r.text.slice(r.text.indexOf('2. MAKALE AŞAMALARI'))), 'düz metinde ondalıklı gün yok');
    assert.match(r.text, /\n- Transkript ve İçerik Ekleme: 30 gün\n\nOluşturulma: /);
  });

  it('gün en yakın tam güne yuvarlanır, bir günden kısaysa "1 günden az"; eski kayıt kendi dönemiyle; çizilemiyorsa kısa not', () => {
    const [s] = demoStats();
    const with_ = (stages: StageDwellStat[], windowDays = 30) => ({ ...s!, stageDwell: { windowDays, stages } });
    const st = (name: string, avgDays: number, passes: number, phase: 'prep' | 'writer' | 'revise' | 'review') => ({ name, avgDays, passes, cards: passes, phase });
    const a = with_([st('Transkript ve İçerik Ekleme', 60.5, 51, 'prep'), st('Makaleye Başlananlar', 10.9, 21, 'writer'), st('Makale Revize', 9.2, 25, 'revise'), st('Görsel Ekleme', 0.3, 1, 'review')]);
    const ra = renderReport([a], meta);
    assert.deepEqual(
      dwellRows(ra.html).map(([name, pct, , days]) => [name, pct, days]),
      [
        ['Görsel Ekleme', '2', '1 günden az'],
        ['Revize', '15', '9 gün'],
        ['Makaleye Başlananlar', '18', '11 gün'],
        ['Transkript ve İçerik Ekleme', '100', '61 gün'],
      ],
    );
    assert.match(ra.text, /- Görsel Ekleme: 1 günden az\n- Revize: 9 gün\n- Makaleye Başlananlar: 11 gün\n- Transkript ve İçerik Ekleme: 61 gün\n/);
    // Eski arşiv kaydı (90 günle hesaplanmış) kendi dönemini yazar
    assert.match(renderReport([with_([st('Makale İç Onay', 12, 3, 'review')], 90)], meta).html, /· son 90 günde aşamadan çıkanlar</);
    // Çıkış yok ya da eski arşiv kaydı (alan yok): karşılaştırma çizilmez, yerine kısa not; sayı hatası yok
    const cases: [BoardStats, string][] = [
      [with_([]), 'Son 30 günde aşamadan çıkan makale yok.'],
      [{ ...s!, stageDwell: undefined, articles: undefined }, 'Bu rapor kaydında aşama süreleri yok.'],
    ];
    for (const [x, note] of cases) {
      const rx = renderReport([x], meta);
      assert.ok(!rx.html.includes('Ortalama kalma süresi') && !rx.text.includes('Ortalama kalma süresi'));
      assert.ok(!rx.html.includes('En uzun bekleme') && !rx.text.includes('En uzun bekleme'));
      assert.ok(!/NaN|Infinity/.test(rx.html + rx.text));
      assert.ok(rx.html.slice(rx.html.indexOf('>Makale aşamaları</div>')).includes(note));
      assert.ok(rx.text.includes(`2. MAKALE AŞAMALARI\n${note}\n`));
    }
  });

  it('"Makale aşamaları": sınırı dolduran makalelerin uyarı grafiği yok (kullanıcı isteği 2026-11-30); yalnızca ortalama kalma süresi', () => {
    for (const stats of [demoStats(), watchStats()]) {
      const r = renderReport(stats, meta);
      const panel = renderPanelHtml(stats, meta);
      for (const html of [r.html, panel]) {
        const section = html.slice(html.indexOf('>Makale aşamaları</div>'));
        assert.deepEqual(chartRows(section), [], 'makale satırı yok');
        assert.ok(dwellRows(section).length > 0, 'ortalama kalma süresi kalır');
        // Renk anahtarı, aşama grupları ve ortalamaları, makaleler, kişiler, boş durum notları ve kısaltma satırı yok
        for (const gone of ['7+ gün', '14+ gün', '15+ gün', '30+ gün', ' makale · ort.', 'Sınırı dolduran makale yok', 'Şu an takılan makale yok', 'Yazar atanmış, yayına girmemiş', '>Fıkıh 21<', '>Fıkıh 14<', 'Evliya Enbiya', 'Can Öztürk', 'gündür Makaleye Başlananlar aşamasında', 'atanalı', 'makale daha', 'En son atamadan', 'trello.com/c/']) {
          assert.ok(!section.includes(gone), `kaldırıldı: ${gone}`);
        }
      }
      const text = r.text.slice(r.text.indexOf('2. MAKALE AŞAMALARI'));
      for (const gone of ['+ gün', 'Makaleye Başlananlar (', 'Fıkıh 21', 'Ayşe Yılmaz', 'Sınırı dolduran', 'takılan makale', 'trello.com/c/']) {
        assert.ok(!text.includes(gone), `düz metinde yok: ${gone}`);
      }
      assert.match(text, /^2\. MAKALE AŞAMALARI\nOrtalama kalma süresi \(son 30 günde aşamadan çıkanlar\):\n(- [^\n]+\n)+\nOluşturulma: /);
    }
    // Analiz sınırı dolduranları yine hesaplar ve arşive yazar (e-postanın konu satırı ve çok panolu özet bu sayıları kullanır)
    const [s] = demoStats();
    assert.ok(s!.articles!.length > 0 && s!.stale.length > 0 && s!.totals.stale > 0);
  });

  it('kartta kimse yoksa (yazar kendini çıkardıysa) makale kimsede değildir; Özet bütün panoyu saymaya devam eder', () => {
    const snap = demoSnapshot(NOW);
    const card = snap.cards.find((c) => c.name === 'Fıkıh 14')!;
    card.idMembers = [];
    snap.actions.push({ id: 'rm1', type: 'removeMemberFromCard', date: new Date(NOW.getTime() - 10 * 86400000).toISOString(), idMemberCreator: 'm-ayse', data: { card: { id: card.id, name: card.name }, idMember: 'm-ayse' } });
    const [s] = demoStats(snap);
    const ref = s!.articles!.find((c) => c.name === 'Fıkıh 14')!;
    assert.deepEqual([ref.writers, ref.members, ref.holder], [['Ayşe Yılmaz'], [], undefined], 'Ayşe yazdı ama karttan çıktı; kimsede değil');
    // Özet'teki "Uzun süredir bekliyor" bütün panoyu sayar (kullanıcı kararı: atanmamışlar dahil)
    assert.equal(s!.totals.stale, 8);
  });

  it('aşama adlarını kısaltır', () => {
    assert.equal(shortStage('Makale İç Onay🤲🚿💧'), 'İç Onay');
    assert.equal(shortStage('Makaleye Başlananlar💥🐦🫂'), 'Makaleye Başlananlar');
    assert.equal(shortStage('Makale İstanbul Onay 🧠 - Dr.Emre&Dr.Furkan'), 'İstanbul Onay - Dr.Emre&Dr.Furkan');
    assert.equal(shortStage('Makale'), 'Makale');
  });

  it('Kişiler bölümü yok (kullanıcı isteği 2026-11-26); bölümler Özet, Makale aşamaları', () => {
    for (const stats of [demoStats(), watchStats()]) {
      const r = renderReport(stats, meta);
      const panel = renderPanelHtml(stats, meta);
      for (const gone of ['>Kişiler</div>', 'id="kisiler"', 'Sınırı aşan', 'Üzerinde ve ilerleyen', 'her makale en son kimdeyse ona sayılır']) {
        assert.ok(!r.html.includes(gone) && !panel.includes(gone), `kaldırıldı: ${gone}`);
      }
      assert.ok(!r.text.includes('KİŞİLER'), 'düz metinde de yok');
      assert.match(r.text, /\n2\. MAKALE AŞAMALARI\n[\s\S]*\n\nOluşturulma: /);
    }
  });

  it('3. bölümün başlığı "Makale aşamaları" (kullanıcı isteği; eski adı "Makaleler nerede?")', () => {
    const r = renderReport(demoStats(), meta);
    const panel = renderPanelHtml(demoStats(), meta);
    assert.ok(r.html.includes('>Makale aşamaları</div>') && panel.includes('>Makale aşamaları</div>'));
    assert.ok(!r.html.includes('Makaleler nerede') && !panel.includes('Makaleler nerede') && !r.text.includes('MAKALELER NEREDE'));
  });

  it('"Seriler" bölümü yok (kullanıcı isteği 2026-11-29: "buna gerek yok"); seri sayıları analizde kalır', () => {
    const [s] = demoStats();
    const withNone = { ...s!, series: [{ key: NO_LABEL, name: 'Serisiz', color: null, active: 1, done: 0, completed: 0, progressPct: 0, topStage: null }, ...s!.series] };
    assert.ok(withNone.series.length > 1, 'seri sayıları hesaplanır (arşiv için)');
    for (const stats of [[withNone], watchStats()]) {
      const r = renderReport(stats, meta);
      const panel = renderPanelHtml(stats, meta);
      for (const html of [r.html, panel]) {
        for (const gone of ['>Seriler</div>', 'id="seriler"', 'Sureler</div>', 'Serisiz', '/ 6 yayında', 'bu hafta +', 'Oran:', 'seri daha']) {
          assert.ok(!html.includes(gone), `kaldırıldı: ${gone}`);
        }
      }
      assert.ok(!r.text.includes('SERİLER') && !r.text.includes('yayında (%'), 'düz metinde de yok');
      // Son bölüm "Makale aşamaları"; numaralar boşluksuz
      assert.match(r.text, /\n2\. MAKALE AŞAMALARI\n/);
      assert.ok(!/\n3\. /.test(r.text), '3. bölüm yok');
    }
  });

  it('rapor dikeyde sıkıştırıldı: satır aralıkları ve dikey boşluklar dar (kullanıcı isteği 2026-11-26)', () => {
    const snap = demoSnapshot(NOW);
    const opts = analyzeOptions(loadConfig({}), NOW, 7);
    const s = { ...analyze(snap, opts), writers: scoreWriters(snap, opts, { 'Ayşe Yılmaz': 2, 'Can Öztürk': 2 }) };
    const panel = renderPanelHtml([s], meta);
    for (const html of [renderReport([s], meta).html, panel]) {
      assert.match(html, /class="card" style="padding:16px 24px 14px"/, 'kart içi dikey boşluk dar');
      assert.match(html, /\.card\s*\{\s*padding:12px 14px 10px !important;/, 'telefonda da');
      assert.match(html, /<td id="ozet" style="padding:0 0 10px">/, 'başlığın altı dar');
      assert.ok(dwellRows(html).length > 0, 'ortalama kalma süresi satırları 3 px boşluklu');
      // Yazar halkası (yüzdesiyle birlikte) 2026-11-29'da kaldırıldı: kartta oran ve ince çubuk var
      assert.ok(!html.includes('conic-gradient') && !html.includes('border-radius:50%;border:5px solid'), 'yazar halkası yok');
      for (const old of ['padding:24px 24px 20px', 'padding:7px 10px 7px 0', 'padding:8px 10px 8px 0', 'padding:16px 0 14px', 'padding:16px 0 6px', 'font:700 15px/36px', 'height:12px;border-radius:0 4px 4px 0']) {
        assert.ok(!html.includes(old), `eski boşluk kalmadı: ${old}`);
      }
    }
    assert.match(panel, /^<div class="tr-rapor" style="font:400 15px\/1\.35 /, 'panelin genel satır yüksekliği dar');
  });

  it('eski arşiv kaydında (aşama süreleri yok) bölüm kısa bir notla kalır', () => {
    const [s] = demoStats();
    const r = renderReport([{ ...s!, stageDwell: undefined, articles: undefined }], meta);
    assert.ok(r.html.includes('>Makale aşamaları</div>') && r.html.includes('Bu rapor kaydında aşama süreleri yok.'));
    assert.deepEqual(dwellRows(r.html), []);
    assert.match(r.text, /2\. MAKALE AŞAMALARI\nBu rapor kaydında aşama süreleri yok\.\n/);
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
    assert.match(mailer.sent[0]!.html, /Makale aşamaları/);
    assert.match(mailer.sent[0]!.text, /^1\. ÖZET\nYayında: /);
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
