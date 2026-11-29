import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { demoSnapshot } from './fixture.ts';
import { createResendMailer, MailError, type MailMessage, type Mailer } from '../src/mail/resend.ts';
import { analyze, analyzeOptions, NO_LABEL, type StageDwellStat } from '../src/report/analyze.ts';
import { groupAverage, listedArticles, problemArticles, shortStage, slowestStage, watchLimits, stagePhases, daysText, durationText, esc, MAX_EMAIL_BYTES, renderPanelHtml, renderReport, textOn } from '../src/report/html.ts';
import { fileStamp, runReport } from '../src/run.ts';
import { scoreWriters } from '../src/report/writers.ts';
import { fakeTrello } from './helpers.ts';

const NOW = new Date('2026-11-07T09:00:00Z');
/** Varsayılan ayarlarla (Yayında = hattın sonu, Onaylanmış Seriler rapor dışı) örnek panonun analizi */
const demoStats = (snap = demoSnapshot(NOW)) => [analyze(snap, analyzeOptions(loadConfig({}), NOW, 7))];
/** Daha çok aşamanın izlendiği ayarla (revize, iç onay ve uzman onayı da): kart çeşitleri ve kısaltma için */
const watchStats = () => [analyze(demoSnapshot(NOW), analyzeOptions(loadConfig({ WATCH_STAGES: 'Başlanan=14,Revize=4,İç Onay=3,Uzman=30' }), NOW, 7))];
/** "Makale aşamaları" uyarı grafiğinin satırları: [makale, en son kimde · aşama, çubuk genişliği %, renk, gün] */
/** "Ortalama kalma süresi" karşılaştırmasının satırları (uyarı grafiğinden ayrımı: 3 px boşluk): [aşama, "N makale", çubuk genişliği %, renk, ortalama] */
const dwellRows = (section: string): string[][] =>
  [...section.matchAll(/<td width="46%" style="padding:3px[^>]*><div[^>]*>([^<]+)<\/div><div[^>]*>([^<]+)<\/div><\/td><td[^>]*><div(?: title="[^"]*")? style="width:(\d+)%;[^"]*background:([^"]+)"><\/div><\/td><td[^>]*>([^<]+)<\/td>/g)].map((m) => m.slice(1));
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
    assert.match(r.text, /2\. MAKALE AŞAMALARI\nOrtalama kalma süresi \(son 90 günde aşamadan çıkanlar\):\n[\s\S]*\n\nMakaleye Başlananlar 7\+ gün, İç Onay 15\+ gün, Yayın Öncesi SEO Ayarları 15\+ gün\n\nMakaleye Başlananlar \(5 makale, ort\. 33,4\+ gün\):\n- Fıkıh 21 — Ayşe Yılmaz · 90\+ gün\n/);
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
    // "En uzun bekleme" Özet'te yok; 2026-11-29'dan beri yalnızca "Makale aşamaları"ndaki karşılaştırmada (kullanıcı isteği)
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

  it('kart adlarındaki HTML\'i etkisizleştirir, güvensiz bağlantıyı kullanmaz', () => {
    const snap = demoSnapshot(NOW);
    // "Makale aşamaları" listesinde e-postada da görünen (30 gündür Makaleye Başlananlar'da) makale
    const listed = snap.cards.find((c) => c.name === 'Fıkıh 14')!;
    listed.name = '<img src=x onerror=alert(1)>';
    listed.shortUrl = 'javascript:alert(1)';
    snap.board.name = 'Pano "A" & <B>';
    const html = renderReport(demoStats(snap), meta).html;
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('javascript:'));
    assert.ok(!html.includes('<B>'), 'pano adı kaçışsız yazılmaz');
    // Pano adı (başlık bandı kaldırıldığından) çok panolu raporda her panonun başlığında görünür
    const multi = renderReport([...demoStats(snap), ...demoStats(snap)], meta).html;
    assert.ok(multi.includes('Pano &quot;A&quot; &amp; &lt;B&gt;') && !multi.includes('<B>'));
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
        // Kalan: yayındaki pay, yüzde ve çubuk
        assert.match(summary, /Yayında<div[^>]*><strong[^>]*>12<\/strong> \/ 42 makale canlı yayında<\/div>/);
        assert.match(summary, />%29<\/td>/);
      }
      const text = r.text.slice(0, r.text.indexOf('2. MAKALE AŞAMALARI'));
      assert.equal(text, '1. ÖZET\nYayında: 12 / 42 makale (%29)\n\n');
      assert.ok(!r.text.includes('önceki dönem:'), 'düz metinde önceki dönem karşılaştırması da yok');
    }
    // Sayılar konu satırında kalır
    assert.match(renderReport(stats, meta).subject, /· 4 makale yayına alındı, 13 makale ilerledi$/);
  });

  it('panel sürümü sayfaya gömülür: ayrı belge değil, panelin tema renkleriyle; e-posta sürümünü etkilemez', () => {
    const snap = demoSnapshot(NOW);
    const card = snap.cards.find((c) => c.name === 'Fıkıh 14')!;
    card.name = '<img src=x onerror=alert(1)>';
    card.shortUrl = 'https://trello.com/c/abc';
    const html = renderPanelHtml(demoStats(snap), meta);
    assert.match(html, /^<div class="tr-rapor"/);
    assert.ok(!/<html|<body|<!doctype/i.test(html), 'tam belge değil, HTML parçası');
    assert.ok(html.includes('var(--color-ink)') && html.includes('var(--color-accent)'), 'panel renkleri');
    assert.ok(!html.includes('#F2F4F7') && !html.includes('#1F4ED8'), 'e-postanın gri kenarı ve renkli bandı yok');
    for (const title of ['Özet', 'Makale aşamaları']) assert.ok(html.includes(`>${title}</div>`), title);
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

  it('"Makale aşamaları": izlenen aşamada sınırı dolduranlar tek grafikte (kullanıcı kararı); en son kimde, kaç gündür', () => {
    const stats = demoStats();
    const s = stats[0]!;
    // Kullanıcı kararı (2026-11-25): Makaleye Başlananlar 7 gün; İç Onay, İstanbul Onay, Yayın Öncesi SEO 15 gün (örnek
    // panoda İstanbul Onay yok); Yayına Hazır izlenmez
    assert.deepEqual(watchLimits(s), [
      { name: 'Makaleye Başlananlar', days: 7 },
      { name: 'Makale İç Onay', days: 15 },
      { name: 'Yayın Öncesi SEO Ayarları', days: 15 },
    ]);
    const r = renderReport(stats, meta);
    const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
    assert.deepEqual(
      problemArticles(s).map((c) => c.name),
      ['Fıkıh 21', 'Fıkıh 14', 'Siyer 17 - Miraç', 'Evliya Enbiya Asfiya Penceresi', 'Siyer 16 - Taif', 'Namaz (9. Söz) 1.4'],
    );
    assert.equal(listedArticles(s).length, 21, 'yazar atanmış 21 makaleden 6\'sı sınırı doldurdu');
    // Her izlenen aşama ayrı grup (kullanıcı isteği), hat sırasıyla; grubun başlığında aşama ve sayısı. Her makale bir
    // satır, grup içinde en uzun bekleyen önce; adın altında yalnızca en son kimde (aşama grubun başlığında), sağda kaç
    // gündür. Çubuk grubun en uzun beklemesine göre ölçeklenir; renk aşamanın türü (yazım mavi, onay yeşil).
    const start = section.indexOf('>Makaleye Başlananlar <span');
    const review = section.indexOf('>İç Onay <span');
    const seo = section.indexOf('>Yayın Öncesi SEO Ayarları <span');
    assert.ok(start > 0 && review > start && seo > review, 'gruplar hat sırasıyla');
    // Başlıkta ortalama bekleme (kullanıcı isteği 2026-11-29): Fıkıh 21'in süresi alt sınır (90+) olduğu için ortalama da
    // alt sınır; boş grupta ortalama yok
    assert.match(section, />Makaleye Başlananlar <span[^>]*>· 5 makale · ort\. 33,4\+ gün<\/span>/);
    assert.match(section, />İç Onay <span[^>]*>· 1 makale · ort\. 22 gün<\/span>/);
    assert.match(section.slice(seo), /^>Yayın Öncesi SEO Ayarları <span[^>]*>· 0 makale<\/span><\/td><\/tr><tr><td[^>]*>Sınırı dolduran makale yok\.<\/td>/);
    assert.ok(!section.includes('Diğer aşamalar'), 'eski ikili gruplama yok');
    assert.deepEqual(chartRows(section.slice(start, review)), [
      ['Fıkıh 21', 'Ayşe Yılmaz', '100', '#2A78D6', '90+ gün'],
      ['Fıkıh 14', 'Ayşe Yılmaz', '33', '#2A78D6', '30 gün'],
      ['Siyer 17 - Miraç', 'Zeynep Demir', '28', '#2A78D6', '25 gün'],
      ['Siyer 16 - Taif', 'Zeynep Demir', '13', '#2A78D6', '12 gün'],
      ['Namaz (9. Söz) 1.4', 'Mehmet Kaya', '11', '#2A78D6', '10 gün'],
    ]);
    assert.deepEqual(chartRows(section.slice(review, seo)), [['Evliya Enbiya Asfiya Penceresi', 'Ayşe Yılmaz', '100', '#1BAF7A', '22 gün']]);
    assert.ok(!section.includes('makale daha') && !section.includes('E-postada yer sınırı') && !section.includes('<details'));
    // Renk anahtarı: izlenen aşamalar ve sınırları; Yayına Hazır yok
    assert.match(section, /●<\/span> Makaleye Başlananlar 7\+ gün<\/span>.*●<\/span> İç Onay 15\+ gün<\/span>.*●<\/span> Yayın Öncesi SEO Ayarları 15\+ gün<\/span>/s);
    // (Üstteki ortalama kalma süresi karşılaştırmasında bütün aşamalar var; izlenen aşamalar renk anahtarından itibaren)
    assert.ok(!section.slice(section.indexOf('Makaleye Başlananlar 7+ gün')).includes('Yayına Hazır'), 'Yayına Hazır izlenmez');
    // İzlenmeyen aşamadakiler (Uzman Onayı 35 gün, Revize 16 ve 4 gün), sınırın altındakiler (İç Onay 3 gün) ve yalnızca geri
    // gönderilenler girmez
    for (const gone of ['Fıkıh 5', 'Siyer 10 - Nadr bin Haris', 'Fıkıh 18', 'Dua Penceresi', 'Fıkıh 10 / Rüya Çeşitleri']) {
      assert.ok(!section.includes(`>${esc(gone)}<`), `gösterilmez: ${gone}`);
    }
    // Kullanıcı isteğiyle grafikle değiştirildi: projelere göre makale kartları, bekleme etiketi, son hareket satırı, geri
    // gönderilme etiketi, zaman çubuğu ve toplam süre, aşama başına sayı grafiği
    for (const gone of ['>Fıkıh</td>', 'gündür Makaleye Başlananlar aşamasında', 'Son hareket', 'geri gönderildi', 'Yazar: ', '<br>toplam', '· 7+ gün', '· 15+ gün', 'makale &nbsp;·']) {
      assert.ok(!section.includes(gone), `kaldırıldı: ${gone}`);
    }
    // Kuralı anlatan üst not, alt tanım notu, alt başlık ve ara başlıklar kullanıcı isteğiyle kaldırıldı
    assert.ok(!section.includes('Yazar atanmış makalelerden izlenen') && !section.includes('Diğer aşamalardakiler gösterilmez'), 'üst not yok');
    assert.ok(!r.text.includes('izlenen aşamalar:'), 'düz metinde de kural listesi yok');
    for (const gone of ['Bekleme: makalenin', 'Toplam: kart açıldığından', 'Geri gönderilme: teslimden']) assert.ok(!r.html.includes(gone) && !r.text.includes(gone), gone);
    for (const gone of ['İlerlemesinde sorun olan makaleler', 'Nerede takılıyorlar', 'Makale makale', 'Projeye göre, en uzun']) {
      assert.ok(!section.includes(gone) && !r.text.includes(gone), gone);
    }
    assert.match(section, />Makale aşamaları<\/div>\s*<\/td>/, 'başlığın altında soru satırı yok');
    // Düz metin: grafikle aynı satırlar
    assert.match(
      r.text,
      /2\. MAKALE AŞAMALARI\nOrtalama kalma süresi \(son 90 günde aşamadan çıkanlar\):\n- Transkript ve İçerik Ekleme: 25 gün \(9 makale\)\n- Makaleye Başlananlar: 19,7 gün \(5 makale\)\n- Revize: 15,4 gün \(5 makale\)\n- İç Onay: 24,8 gün \(5 makale\)\n- Görsel Ekleme: 2 gün \(1 makale\)\n- SEO Onayı: 2 gün \(1 makale\)\n- Uzman Onayı: 24,5 gün \(4 makale\)\n- Yayına Hazır: 23 gün \(4 makale\)\n- Yayın Öncesi SEO Ayarları: 27,1 gün \(9 makale\)\nEn uzun bekleme: Yayın Öncesi SEO Ayarları \(ort\. 27,1 gün\)\n\nMakaleye Başlananlar 7\+ gün, İç Onay 15\+ gün, Yayın Öncesi SEO Ayarları 15\+ gün\n\nMakaleye Başlananlar \(5 makale, ort\. 33,4\+ gün\):\n- Fıkıh 21 — Ayşe Yılmaz · 90\+ gün\n- Fıkıh 14 — Ayşe Yılmaz · 30 gün\n- Siyer 17 - Miraç — Zeynep Demir · 25 gün\n- Siyer 16 - Taif — Zeynep Demir · 12 gün\n- Namaz \(9\. Söz\) 1\.4 — Mehmet Kaya · 10 gün\n\nİç Onay \(1 makale, ort\. 22 gün\):\n- Evliya Enbiya Asfiya Penceresi — Ayşe Yılmaz · 22 gün\n\nYayın Öncesi SEO Ayarları \(0 makale\):\nSınırı dolduran makale yok\.\n\nOluşturulma: /,
    );
    for (const gone of ['son hareket', 'toplam ', 'Fıkıh — ', 'geri gönderildi']) assert.ok(!r.text.slice(r.text.indexOf('2. MAKALE AŞAMALARI')).includes(gone), `düz metinde yok: ${gone}`);
    assert.ok(r.html.length < MAX_EMAIL_BYTES, 'e-posta boyut sınırının altında');
  });

  it('izlenen aşamalar ve sınırları ayarlanabilir (WATCH_STAGES); en son kimde: karta en son eklenen kişi', () => {
    const stats = watchStats();
    const s = stats[0]!;
    assert.deepEqual(watchLimits(s), [
      { name: 'Makaleye Başlananlar', days: 14 },
      { name: 'Makale Revize', days: 4 },
      { name: 'Makale İç Onay', days: 3 },
      { name: 'Uzman Onayı', days: 30 },
    ]);
    assert.deepEqual(
      problemArticles(s).map((c) => c.name),
      ['Fıkıh 21', 'Fıkıh 5', 'Fıkıh 14', 'Siyer 17 - Miraç', 'Evliya Enbiya Asfiya Penceresi', 'Siyer 10 - Nadr bin Haris', 'Dua Penceresi', 'Fıkıh 18', 'Fıkıh 10 / Rüya Çeşitleri'],
    );
    const r = renderReport(stats, meta);
    const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
    const rows = new Map(chartRows(section).map(([name, ...rest]) => [name, rest]));
    assert.equal(rows.size, 9);
    // Renk aşamanın türü: revize turuncu, onay yeşil; her aşama grubunun ölçeği kendi en uzun beklemesi
    assert.deepEqual(rows.get('Fıkıh 5'), ['Mehmet Kaya', '100', '#1BAF7A', '35 gün']);
    // Fıkıh 10'a önce Ayşe Yılmaz, sonra Can Öztürk eklendi: en son eklenen
    assert.deepEqual(rows.get('Fıkıh 10 / Rüya Çeşitleri'), ['Can Öztürk', '14', '#1BAF7A', '3 gün']);
    // Siyer 10'a Can Öztürk revizedeyken eklendi, yazmadı (ortak atanan kontrol hesabı gibi): yine de en son o eklendi,
    // makale onda görünür (kullanıcı kararı: kim olursa olsun en son kimdeyse)
    assert.deepEqual(rows.get('Siyer 10 - Nadr bin Haris'), ['Can Öztürk', '100', '#EB6834', '16 gün']);
    // Ekleme okunan geçmişte yoksa yazar
    assert.deepEqual(rows.get('Evliya Enbiya Asfiya Penceresi'), ['Ayşe Yılmaz', '100', '#1BAF7A', '22 gün']);
    // Her izlenen aşama ayrı grup, hat sırasıyla (Revize de izlenirse kendi grubunda)
    assert.match(section, />Makaleye Başlananlar <span[^>]*>· 3 makale · ort\. 48,3\+ gün<\/span>[\s\S]*>Revize <span[^>]*>· 3 makale · ort\. 9,7 gün<\/span>[\s\S]*>İç Onay <span[^>]*>· 2 makale · ort\. 12,5 gün<\/span>[\s\S]*>Uzman Onayı <span[^>]*>· 1 makale · ort\. 35 gün<\/span>/);
    assert.match(r.text, /\nMakaleye Başlananlar \(3 makale, ort\. 48,3\+ gün\):\n- Fıkıh 21 — /);
    assert.match(r.text, /\nRevize \(3 makale, ort\. 9,7 gün\):\n- Siyer 10 - Nadr bin Haris — Can Öztürk · 16 gün\n/);
    assert.match(r.text, /\nUzman Onayı \(1 makale, ort\. 35 gün\):\n- Fıkıh 5 — Mehmet Kaya · 35 gün\n/);
    // Panelde yazar seçimine bakılmaz: Can Öztürk seçilmese de Fıkıh 10 en son eklenen Can Öztürk'te
    const opts = analyzeOptions({ ...loadConfig({ WATCH_STAGES: 'İç Onay=3' }), writers: ['m-ayse', 'm-mehmet', 'm-zeynep'] }, NOW, 7);
    const picked = analyze(demoSnapshot(NOW), opts).articles!.find((c) => c.name === 'Fıkıh 10 / Rüya Çeşitleri')!;
    assert.deepEqual([picked.writers, picked.holder], [['Ayşe Yılmaz'], 'Can Öztürk']);
    assert.match(section, /●<\/span> Revize 4\+ gün<\/span>/);
    assert.ok(!section.includes('geri gönderildi') && !section.includes(' title="'), 'geri gönderilme etiketi yok; e-postada üzerine gelince açıklaması yok (boyut)');
    assert.match(r.text, /\nMakaleye Başlananlar 14\+ gün, Revize 4\+ gün, İç Onay 3\+ gün, Uzman Onayı 30\+ gün\n/);
    assert.match(r.text, /\n- Fıkıh 10 \/ Rüya Çeşitleri — Can Öztürk · 3 gün\n/);
    // Geçersiz ayar açık hatayla durur
    assert.throws(() => loadConfig({ WATCH_STAGES: 'Başlanan=0' }), /WATCH_STAGES geçersiz: "Başlanan=0"/);
    assert.throws(() => loadConfig({ WATCH_STAGES: 'İç Onay' }), /WATCH_STAGES geçersiz/);
  });

  it('"En son atamadan bu yana" tablosu yok (kullanıcı isteği: grafikle iki ayrı gün sayısı kafa karıştırıyordu)', () => {
    for (const stats of [demoStats(), watchStats()]) {
      const r = renderReport(stats, meta);
      const panel = renderPanelHtml(stats, meta);
      for (const gone of ['En son atamadan', 'Makale · en son atanan', 'atama tarihi', 'atama ']) {
        assert.ok(!r.html.includes(gone) && !panel.includes(gone) && !r.text.includes(gone), `kaldırıldı: ${gone}`);
      }
      // Bölümde yalnızca grafik kalır: her makale bir satır (en son kimde, aşama, kaç gündür)
      const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
      assert.equal(chartRows(section).length, problemArticles(stats[0]!).length);
      assert.ok(!stats[0]!.articles!.some((c) => 'holderSince' in c || 'holderDays' in c), 'son atama alanları kayda da yazılmaz');
    }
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
    assert.ok(problemArticles(s).length > 0 && s.writers.writers.length > 0, 'bölümler dolu');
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

  it('sorunlu makale yoksa bunu söyler', () => {
    const [s] = demoStats();
    const calm = { ...s!, watchStages: s!.watchStages!.map((w) => ({ ...w, days: 365 })) };
    const r = renderReport([calm], meta);
    const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
    assert.match(section, /Şu an takılan makale yok: yazar atanmış 21 makalenin hiçbiri izlenen aşamalarda sınırı doldurmadı \(Makaleye Başlananlar 365 gün · İç Onay 365 gün · Yayın Öncesi SEO Ayarları 365 gün\)\./);
    assert.deepEqual(chartRows(section), []);
    assert.ok(!section.includes('Dikkat isteyen'));
    // Takılan makale olmasa da aşama karşılaştırması gösterilir
    assert.equal(dwellRows(section).length, 9);
    assert.ok(section.indexOf('Ortalama kalma süresi') < section.indexOf('Şu an takılan makale yok'));
    assert.match(r.text, /2\. MAKALE AŞAMALARI\nOrtalama kalma süresi \(son 90 günde aşamadan çıkanlar\):\n- Transkript ve İçerik Ekleme: 25 gün \(9 makale\)\n- Makaleye Başlananlar: 19,7 gün \(5 makale\)\n- Revize: 15,4 gün \(5 makale\)\n- İç Onay: 24,8 gün \(5 makale\)\n- Görsel Ekleme: 2 gün \(1 makale\)\n- SEO Onayı: 2 gün \(1 makale\)\n- Uzman Onayı: 24,5 gün \(4 makale\)\n- Yayına Hazır: 23 gün \(4 makale\)\n- Yayın Öncesi SEO Ayarları: 27,1 gün \(9 makale\)\nEn uzun bekleme: Yayın Öncesi SEO Ayarları \(ort\. 27,1 gün\)\n\nŞu an takılan makale yok \(izlenen aşamalar: Makaleye Başlananlar 365 gün/);
  });

  it('"Makale aşamaları": aşamalarda ortalama kalma süresi ve en uzun bekleme (kullanıcı isteği 2026-11-29)', () => {
    const stats = demoStats();
    const s = stats[0]!;
    const r = renderReport(stats, meta);
    const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
    // Bölümün üstünde, renk anahtarından ve gruplardan önce; başlıkta hangi makalelerden hesaplandığı
    assert.match(section, /Ortalama kalma süresi <span[^>]*>· son 90 günde aşamadan çıkanlar<\/span>/);
    assert.ok(section.indexOf('Ortalama kalma süresi') < section.indexOf('Makaleye Başlananlar 7+ gün'));
    // Her aşama bir satır, hat sırasıyla (yayın listesi yok); çubuk en uzun ortalamaya göre, renk aşamanın türü
    // (hazırlık gri, yazım mavi, revize turuncu, onay yeşil); sayı farklı makale sayısı
    const rows = dwellRows(section);
    assert.deepEqual(
      rows.map(([name, cards, , , days]) => [name, cards, days]),
      [
        ['Transkript ve İçerik Ekleme', '9 makale', '25 gün'],
        ['Makaleye Başlananlar', '5 makale', '19,7 gün'],
        ['Revize', '5 makale', '15,4 gün'],
        ['İç Onay', '5 makale', '24,8 gün'],
        ['Görsel Ekleme', '1 makale', '2 gün'],
        ['SEO Onayı', '1 makale', '2 gün'],
        ['Uzman Onayı', '4 makale', '24,5 gün'],
        ['Yayına Hazır', '4 makale', '23 gün'],
        ['Yayın Öncesi SEO Ayarları', '9 makale', '27,1 gün'],
      ],
    );
    assert.equal(rows[8]![2], '100');
    assert.equal(rows[1]![2], '73');
    assert.deepEqual([rows[1]![3], rows[2]![3], rows[3]![3]], ['#2A78D6', '#EB6834', '#1BAF7A']);
    assert.ok(![rows[1]![3], rows[2]![3], rows[3]![3]].includes(rows[0]![3]!), 'hazırlık aşaması ayrı (nötr) renkte');
    assert.ok(!rows.some(([name]) => /Yayında/.test(name!)), 'yayın listesi yok');
    // En uzun bekleme: hazırlık dışındaki aşamalardan ortalaması en uzun olan
    assert.equal(slowestStage(s)?.name, 'Yayın Öncesi SEO Ayarları');
    assert.match(section, /En uzun bekleme: <strong[^>]*>Yayın Öncesi SEO Ayarları<\/strong> · ort\. 27,1 gün/);
    // Uyarı grafiğiyle karışmaz: karşılaştırma satırları grafikte sayılmaz
    assert.equal(chartRows(section).length, 6);
    // Panelde çubuğun üzerine gelince açıklama
    const panel = renderPanelHtml(stats, { ...meta, periodDays: 7 });
    assert.match(panel, /title="İç Onay: son 90 günde 5 makale, 5 kez çıktı; ortalama 24,8 gün"/);
    for (const html of [r.html, panel]) assert.ok(!/NaN|Infinity|undefined/.test(html), 'sayı hatası yok');
    assert.ok(r.html.length < MAX_EMAIL_BYTES);
  });

  it('en uzun bekleme: hazırlık aşaması (Transkript) ve 3\'ten az geçişli aşama seçilmez; seçilecek aşama yoksa satır yok', () => {
    const [s] = demoStats();
    const with_ = (stages: StageDwellStat[]) => ({ ...s!, stageDwell: { windowDays: 90, stages } });
    const st = (name: string, avgDays: number, passes: number, phase: 'prep' | 'writer' | 'revise' | 'review') => ({ name, avgDays, passes, cards: passes, phase });
    const a = with_([st('Transkript ve İçerik Ekleme', 99, 40, 'prep'), st('Görsel Ekleme', 80, 2, 'review'), st('Makale İç Onay', 12, 3, 'review'), st('Makale Revize', 12, 9, 'revise')]);
    // Eşitlikte hatta önce gelen
    assert.equal(slowestStage(a)?.name, 'Makale İç Onay');
    const html = renderReport([a], meta).html;
    assert.match(html, /En uzun bekleme: <strong[^>]*>İç Onay<\/strong> · ort\. 12 gün/);
    assert.equal(dwellRows(html).length, 4, 'tabloda hepsi görünür');
    // Seçilebilecek aşama yok: tablo var, en uzun bekleme satırı yok
    const b = with_([st('Transkript ve İçerik Ekleme', 30, 10, 'prep'), st('Görsel Ekleme', 5, 1, 'review')]);
    assert.equal(slowestStage(b), undefined);
    const rb = renderReport([b], meta);
    assert.ok(rb.html.includes('Ortalama kalma süresi') && !rb.html.includes('En uzun bekleme') && !rb.text.includes('En uzun bekleme'));
    // Çıkış yok ya da eski arşiv kaydı (alan yok): karşılaştırma hiç çizilmez, sayı hatası yok
    for (const x of [with_([]), { ...s!, stageDwell: undefined }]) {
      const rx = renderReport([x], meta);
      assert.ok(!rx.html.includes('Ortalama kalma süresi') && !rx.text.includes('Ortalama kalma süresi'));
      assert.ok(!/NaN|Infinity/.test(rx.html + rx.text));
      assert.match(rx.text, /2\. MAKALE AŞAMALARI\nMakaleye Başlananlar 7\+ gün/);
    }
  });

  it('grup ortalaması: boş grupta yok, 0,1 güne yuvarlı, alt sınırlı süre varsa alt sınır', () => {
    const card = (days: number, atLeast = false) => ({ id: 'x', name: 'x', url: '', listName: '', members: [], labels: [], due: null, daysInStage: days, ...(atLeast ? { daysInStageAtLeast: true } : {}) });
    assert.equal(groupAverage([]), null);
    assert.deepEqual(groupAverage([card(46), card(46), card(46), card(45), card(39), card(35), card(24), card(17), card(16)]), { days: 34.9, atLeast: false });
    assert.deepEqual(groupAverage([card(90, true), card(10)]), { days: 50, atLeast: true });
  });

  it('yazar sonradan atandıysa grafikte atandığından beri geçen gün; panelde üzerine gelince bunu söyler', () => {
    const [s] = demoStats();
    const f14 = s!.articles!.find((c) => c.name === 'Fıkıh 14')!;
    assert.ok(f14.stageSince, 'aşamaya giriş biliniyor');
    Object.assign(f14, { daysInStage: 16, assignedAt: '2026-11-02T09:00:00.000Z', assignedTo: 'Ayşe Yılmaz' });
    const r = renderReport([s!], meta);
    const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
    const row = chartRows(section).find(([name]) => name === 'Fıkıh 14');
    assert.deepEqual(row, ['Fıkıh 14', 'Ayşe Yılmaz', '18', '#2A78D6', '16 gün']);
    assert.ok(!section.includes('Son hareket') && !section.includes('atanalı'), 'e-postada etiket ve son hareket satırı yok');
    const panel = renderPanelHtml([s!], meta);
    assert.match(panel, / title="Fıkıh 14: Ayşe Yılmaz atanalı 16 gün, hâlâ Makaleye Başlananlar aşamasında"/);
    assert.match(panel, / title="Fıkıh 21: 90\+ gündür Makaleye Başlananlar aşamasında"/);
    assert.match(r.text, /\n- Fıkıh 14 — Ayşe Yılmaz · 16 gün\n/);
  });

  it('kartta kimse yoksa (yazar kendini çıkardıysa) sayaç işlemez: makale bölümde yok, Özet bütün panoyu saymaya devam eder', () => {
    const snap = demoSnapshot(NOW);
    const card = snap.cards.find((c) => c.name === 'Fıkıh 14')!;
    card.idMembers = [];
    snap.actions.push({ id: 'rm1', type: 'removeMemberFromCard', date: new Date(NOW.getTime() - 10 * 86400000).toISOString(), idMemberCreator: 'm-ayse', data: { card: { id: card.id, name: card.name }, idMember: 'm-ayse' } });
    const [s] = demoStats(snap);
    const ref = s!.articles!.find((c) => c.name === 'Fıkıh 14')!;
    assert.deepEqual([ref.writers, ref.members], [['Ayşe Yılmaz'], []], 'Ayşe yazdı ama karttan çıktı');
    assert.ok(!problemArticles(s!).some((c) => c.name === 'Fıkıh 14') && !listedArticles(s!).some((c) => c.name === 'Fıkıh 14'));
    const r = renderReport([s!], meta);
    const section = r.html.slice(r.html.indexOf('>Makale aşamaları</div>'));
    assert.ok(!section.includes('>Fıkıh 14<'), 'grafikte ve tabloda yok');
    assert.deepEqual([listedArticles(s!).length, problemArticles(s!).length], [20, 5], 'yazarlı makale sayısından da düşer');
    assert.ok(!r.text.includes('- Fıkıh 14 '), 'düz metinde de yok');
    // Özet'teki "Uzun süredir bekliyor" bütün panoyu sayar (kullanıcı kararı: atanmamışlar dahil)
    assert.equal(s!.totals.stale, 8);
  });

  it('aşama adlarını kısaltır; eski arşiv kaydında aşama türünü panodaki sıradan çıkarır', () => {
    assert.equal(shortStage('Makale İç Onay🤲🚿💧'), 'İç Onay');
    assert.equal(shortStage('Makaleye Başlananlar💥🐦🫂'), 'Makaleye Başlananlar');
    assert.equal(shortStage('Makale İstanbul Onay 🧠 - Dr.Emre&Dr.Furkan'), 'İstanbul Onay - Dr.Emre&Dr.Furkan');
    assert.equal(shortStage('Makale'), 'Makale');
    const [s] = demoStats();
    const old = { ...s!, articles: s!.articles!.map((c) => ({ ...c, times: c.times && { ...c.times, stages: c.times.stages.map(({ phase: _p, ...st }) => st) } })) };
    const phaseOf = stagePhases(old);
    assert.deepEqual(
      ['Transkript ve İçerik Ekleme', 'Makaleye Başlananlar', 'Makale Revize', 'Uzman Onayı', 'Silinmiş liste'].map(phaseOf),
      ['prep', 'writer', 'revise', 'review', 'review'],
    );
  });

  it('e-posta boyut sınırına yaklaşınca grafikte en uzun bekleyenler kalır', () => {
    const stats = watchStats();
    const names = (level: number): string[] => {
      const html = renderReport(stats, meta, level).html;
      return chartRows(html.slice(html.indexOf('>Makale aşamaları</div>'))).map(([name]) => name!);
    };
    // 2. kademe: her grupta 5 makale (Makaleye Başlananlar'da 3 var, diğer aşamalarda 6'dan 5'i)
    const html = renderReport(stats, meta, 1).html;
    const section = html.slice(html.indexOf('>Makale aşamaları</div>'));
    assert.deepEqual(names(1), ['Fıkıh 21', 'Fıkıh 14', 'Siyer 17 - Miraç', 'Siyer 10 - Nadr bin Haris', 'Dua Penceresi', 'Fıkıh 18', 'Evliya Enbiya Asfiya Penceresi', 'Fıkıh 10 / Rüya Çeşitleri', 'Fıkıh 5']);
    assert.ok(!section.includes('makale daha'), 'her aşamada 5\'ten az makale: kısaltma yok');
    // 4. kademe: her grupta yalnızca en uzun bekleyen; 5. kademe: yalnızca sayılar
    assert.deepEqual(names(3), ['Fıkıh 21', 'Siyer 10 - Nadr bin Haris', 'Evliya Enbiya Asfiya Penceresi', 'Fıkıh 5']);
    assert.deepEqual(names(4), []);
    const last = renderReport(stats, meta, 4).html;
    assert.match(last.slice(last.indexOf('>Makale aşamaları</div>')), /\+ 3 makale daha[\s\S]*\+ 3 makale daha[\s\S]*\+ 2 makale daha[\s\S]*\+ 1 makale daha/);
  });

  it('panelde grafik kısaltılmaz; renkler panelin tema değişkenleriyle, üzerine gelince makale ve bekleme', () => {
    const stats = watchStats();
    const html = renderPanelHtml(stats, meta);
    const section = html.slice(html.indexOf('>Makale aşamaları</div>'));
    assert.ok(!html.includes('<details') && !html.includes('<summary') && !html.includes('details-marker'), 'açılır kapanır liste yok');
    assert.equal(chartRows(section).length, problemArticles(stats[0]!).length, 'her sorunlu makale bir satır');
    assert.ok(!section.includes('makale daha'), 'panelde liste kısaltılmaz');
    // Renkler tema değişkenlerinden (koyu temaya uyar)
    for (const v of ['series-1', 'series-2', 'series-3']) assert.ok(section.includes(`background:var(--color-${v})`), v);
    assert.match(section, / title="Fıkıh 5: 35 gündür Uzman Onayı aşamasında" style="width:100%;[^"]*background:var\(--color-series-3\)"/);
    assert.match(section, />Can Öztürk<\/div>/);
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
      assert.ok(chartRows(html).length > 0, 'uyarı grafiğinin satırları 4 px boşluklu');
      // Yazar halkası (yüzdesiyle birlikte) 2026-11-29'da kaldırıldı: kartta oran ve ince çubuk var
      assert.ok(!html.includes('conic-gradient') && !html.includes('border-radius:50%;border:5px solid'), 'yazar halkası yok');
      for (const old of ['padding:24px 24px 20px', 'padding:7px 10px 7px 0', 'padding:8px 10px 8px 0', 'padding:16px 0 14px', 'padding:16px 0 6px', 'font:700 15px/36px', 'height:12px;border-radius:0 4px 4px 0']) {
        assert.ok(!html.includes(old), `eski boşluk kalmadı: ${old}`);
      }
    }
    assert.match(panel, /^<div class="tr-rapor" style="font:400 15px\/1\.35 /, 'panelin genel satır yüksekliği dar');
  });

  it('eski arşiv kaydında (makale listesi yok) bölüm kısa bir notla kalır', () => {
    const [s] = demoStats();
    const html = renderReport([{ ...s!, articles: undefined }], meta).html;
    assert.ok(html.includes('>Makale aşamaları</div>') && html.includes('Bu rapor kaydında makale listesi yok.'));
    assert.deepEqual(chartRows(html.slice(html.indexOf('>Makale aşamaları</div>'))), []);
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
