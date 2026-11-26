import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { demoSnapshot } from './fixture.ts';
import { createResendMailer, MailError, type MailMessage, type Mailer } from '../src/mail/resend.ts';
import { analyze, analyzeOptions, membersOnlyWriters, NO_LABEL, UNASSIGNED } from '../src/report/analyze.ts';
import { listedArticles, problemArticles, shortStage, watchLimits, stagePhases, changeBadge, compareLabel, daysText, durationText, esc, MAX_EMAIL_BYTES, renderPanelHtml, renderReport, textOn } from '../src/report/html.ts';
import { fileStamp, runReport } from '../src/run.ts';
import { scoreWriters } from '../src/report/writers.ts';
import { fakeTrello } from './helpers.ts';

const NOW = new Date('2026-11-07T09:00:00Z');
/** Varsayılan ayarlarla (Yayında = hattın sonu, Onaylanmış Seriler rapor dışı) örnek panonun analizi */
const demoStats = (snap = demoSnapshot(NOW)) => [analyze(snap, analyzeOptions(loadConfig({}), NOW, 7))];
/** Daha çok aşamanın izlendiği ayarla (revize, iç onay ve uzman onayı da): kart çeşitleri ve kısaltma için */
const watchStats = () => [analyze(demoSnapshot(NOW), analyzeOptions(loadConfig({ WATCH_STAGES: 'Başlanan=14,Revize=4,İç Onay=3,Uzman=30' }), NOW, 7))];
/** "En son atamadan bu yana" tablosunun satırları: [makale, en son atanan · atama tarihi, geçen gün] */
const assignRows = (section: string): string[][] =>
  [...section.matchAll(/<td style="padding:7px 10px 7px 0;border-top[^>]*><div[^>]*>(?:<a [^>]*>)?([^<]+)(?:<\/a>)?<\/div><div[^>]*>([^<]+)<\/div><\/td><td[^>]*>([^<]+)<\/td>/g)].map((m) => m.slice(1));
/** "Makaleler nerede?" uyarı grafiğinin satırları: [makale, en son kimde · aşama, çubuk genişliği %, renk, gün] */
const chartRows = (section: string): string[][] =>
  [...section.matchAll(/<td width="46%" style="padding:7px[^>]*><div[^>]*>(?:<a [^>]*>)?([^<]+)(?:<\/a>)?<\/div><div[^>]*>([^<]+)<\/div><\/td><td[^>]*><div(?: title="[^"]*")? style="width:(\d+)%;[^"]*background:([^"]+)"><\/div><\/td><td[^>]*>([^<]+)<\/td>/g)].map((m) => m.slice(1));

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
    assert.match(r.text, /2\. MAKALELER NEREDE\?\nDikkat isteyen: 6 \/ 21 yazarlı makale\nMakaleye Başlananlar 7\+ gün, İç Onay 15\+ gün, Yayın Öncesi SEO Ayarları 15\+ gün\n- Fıkıh 21 — Ayşe Yılmaz · Makaleye Başlananlar · 90\+ gün\n/);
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
    // Uzun süredir bekleyen: "Makaleler nerede?" ile aynı kural, izlenen aşamada sınırı aşmış (Makaleye Başlananlar 7+, İç Onay
    // 15+ gün); Özet bütün panoyu sayar (atanmamış makaleler dahil: 8), bölüm yalnızca yazarlıları gösterir (6)
    assert.match(html, /Uzun süredir bekliyor[\s\S]{0,400}>8<\/div><div[^>]*>İzlenen aşamada sınırı aşmış<\/div>/, 'Özet kutusunda bekleyen sayısı kalır');
    assert.match(r.text, /Uzun süredir bekliyor \(izlenen aşamada sınırı aşmış: Makaleye Başlananlar 7 gün · İç Onay 15 gün · Yayın Öncesi SEO Ayarları 15 gün\): 8\n/);
    assert.match(html, /Geri gönderildi[\s\S]{0,400}>3<\/div>/, 'Özet kutusunda geri gönderilen sayısı kalır');
    assert.ok(!html.includes('Bu raporda') && !html.includes('href="#'), 'içindekiler satırı yok');
    let last = html.indexOf('class="hero"');
    assert.ok(last > 0, 'başlık bandı');
    titles.forEach((title, i) => {
      const at = html.indexOf(`text-align:center">${i + 1}</div>`, last);
      assert.ok(at > last, `${i + 1}. bölüm numarası sırada değil`);
      assert.ok(html.slice(at, at + 400).includes(`>${title}</div>`), `${i + 1}. bölüm: ${title}`);
      last = at;
    });
    // Kullanıcı isteğiyle kaldırıldı: Özet'teki "Öne çıkanlar" kutusu (en kalabalık ve en uzun bekleyen aşama, ortalama süreler, yeni ve atanmamış makaleler)
    for (const gone of ['Öne çıkanlar', 'En çok makale', 'En uzun bekleme', 'henüz kimseye atanmamış', 'yeni makale</strong> eklendi']) {
      assert.ok(!html.includes(gone) && !r.text.includes(gone), gone);
    }
    // "Makaleler nerede?" bölümünde aşama çubukları yok (kullanıcı isteği)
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
    // "Makaleler nerede?" listesinde e-postada da görünen (30 gündür Makaleye Başlananlar'da) makale
    const listed = snap.cards.find((c) => c.name === 'Fıkıh 14')!;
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
    const prev = { active: 28, done: 8, progressPct: 22, created: 4, completed: 2, overdue: 0, dueSoon: 0, unassigned: 10, stale: 10, advanced: 13, returned: 5 };
    const r = renderReport(stats, { ...meta, previous: prev, periodDays: 7 });
    assert.match(r.html, /color:#067647[^>]*>▲ 2</); // yayına alınan 2 -> 4: yeşil artış
    assert.match(r.html, /color:#067647[^>]*>▼ 2</); // bekleyen 10 -> 8: yeşil düşüş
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
    const card = snap.cards.find((c) => c.name === 'Fıkıh 14')!;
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

  it('"Makale süreleri" bölümü yok; yayına alınanların ortalama süresi de gösterilmez', () => {
    const r = renderReport(demoStats(), meta);
    assert.ok(!r.html.includes('yazarda ortalama') && !r.text.includes('yazarda ortalama'), 'Öne çıkanlar kutusuyla kaldırıldı');
    // Kullanıcı isteğiyle kaldırıldı: aşamalarda geçen süre ve yazar süreleri
    for (const gone of ['Makale süreleri', 'Aşamalarda geçen süre', 'Yazar süreleri', '#sureler']) assert.ok(!r.html.includes(gone), gone);
    assert.ok(!r.text.includes('MAKALE SÜRELERİ'));
    assert.match(r.text, /4\. SERİLER/);
    assert.ok(!r.html.includes('atanmadan') && !r.html.includes('sorumluda'), 'eski "sorumluda" kalemi ve atanmadan geçen süre gösterilmez');
    assert.ok(!r.html.includes('Uyarı:'), 'listeler eşleştiğinde uyarı kutusu yok');
  });

  it('"Makaleler nerede?": izlenen aşamada sınırı dolduranlar tek grafikte (kullanıcı kararı); en son kimde, kaç gündür', () => {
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
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    assert.deepEqual(
      problemArticles(s).map((c) => c.name),
      ['Fıkıh 21', 'Fıkıh 14', 'Siyer 17 - Miraç', 'Evliya Enbiya Asfiya Penceresi', 'Siyer 16 - Taif', 'Namaz (9. Söz) 1.4'],
    );
    assert.match(section, /Dikkat isteyen \(yazar atanmış 21 makaleden\)<\/div><div[^>]*>6<\/div>/);
    // Grafik: her makale bir satır, en uzun bekleyen önce; adın altında en son kimde ve hangi aşamada, sağda kaç gündür.
    // Çubuk en uzun beklemeye göre ölçeklenir; renk aşamanın türü (yazım mavi, onay yeşil). E-postada da kısaltılmaz.
    assert.deepEqual(chartRows(section), [
      ['Fıkıh 21', 'Ayşe Yılmaz · Makaleye Başlananlar', '100', '#2A78D6', '90+ gün'],
      ['Fıkıh 14', 'Ayşe Yılmaz · Makaleye Başlananlar', '33', '#2A78D6', '30 gün'],
      ['Siyer 17 - Miraç', 'Zeynep Demir · Makaleye Başlananlar', '28', '#2A78D6', '25 gün'],
      ['Evliya Enbiya Asfiya Penceresi', 'Ayşe Yılmaz · İç Onay', '24', '#1BAF7A', '22 gün'],
      ['Siyer 16 - Taif', 'Zeynep Demir · Makaleye Başlananlar', '13', '#2A78D6', '12 gün'],
      ['Namaz (9. Söz) 1.4', 'Mehmet Kaya · Makaleye Başlananlar', '11', '#2A78D6', '10 gün'],
    ]);
    assert.ok(!section.includes('makale daha') && !section.includes('E-postada yer sınırı') && !section.includes('<details'));
    // Renk anahtarı: izlenen aşamalar ve sınırları; Yayına Hazır yok
    assert.match(section, /●<\/span> Makaleye Başlananlar 7\+ gün<\/span>.*●<\/span> İç Onay 15\+ gün<\/span>.*●<\/span> Yayın Öncesi SEO Ayarları 15\+ gün<\/span>/s);
    assert.ok(!section.includes('Yayına Hazır'), 'Yayına Hazır izlenmez');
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
    assert.match(section, />Makaleler nerede\?<\/div>\s*<\/td>/, 'başlığın altında soru satırı yok');
    // Düz metin: grafikle aynı satırlar
    assert.match(
      r.text,
      /2\. MAKALELER NEREDE\?\nDikkat isteyen: 6 \/ 21 yazarlı makale\nMakaleye Başlananlar 7\+ gün, İç Onay 15\+ gün, Yayın Öncesi SEO Ayarları 15\+ gün\n- Fıkıh 21 — Ayşe Yılmaz · Makaleye Başlananlar · 90\+ gün\n- Fıkıh 14 — Ayşe Yılmaz · Makaleye Başlananlar · 30 gün\n- Siyer 17 - Miraç — Zeynep Demir · Makaleye Başlananlar · 25 gün\n- Evliya Enbiya Asfiya Penceresi — Ayşe Yılmaz · İç Onay · 22 gün\n- Siyer 16 - Taif — Zeynep Demir · Makaleye Başlananlar · 12 gün\n- Namaz \(9\. Söz\) 1\.4 — Mehmet Kaya · Makaleye Başlananlar · 10 gün\n\nEn son atamadan bu yana:\n/,
    );
    for (const gone of ['son hareket', 'toplam ', 'Fıkıh — ', 'geri gönderildi']) assert.ok(!r.text.slice(r.text.indexOf('2. MAKALELER'), r.text.indexOf('3. KİŞİLER')).includes(gone), `düz metinde yok: ${gone}`);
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
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    const rows = new Map(chartRows(section).map(([name, ...rest]) => [name, rest]));
    assert.equal(rows.size, 9);
    // Renk aşamanın türü: revize turuncu, onay yeşil
    assert.deepEqual(rows.get('Fıkıh 5'), ['Mehmet Kaya · Uzman Onayı', '39', '#1BAF7A', '35 gün']);
    // Fıkıh 10'a önce Ayşe Yılmaz, sonra Can Öztürk eklendi: en son eklenen
    assert.deepEqual(rows.get('Fıkıh 10 / Rüya Çeşitleri'), ['Can Öztürk · İç Onay', '3', '#1BAF7A', '3 gün']);
    // Siyer 10'a Can Öztürk revizedeyken eklendi, yazmadı (ortak atanan kontrol hesabı gibi): yine de en son o eklendi,
    // makale onda görünür (kullanıcı kararı: kim olursa olsun en son kimdeyse)
    assert.deepEqual(rows.get('Siyer 10 - Nadr bin Haris'), ['Can Öztürk · Revize', '18', '#EB6834', '16 gün']);
    // Ekleme okunan geçmişte yoksa yazar
    assert.deepEqual(rows.get('Evliya Enbiya Asfiya Penceresi'), ['Ayşe Yılmaz · İç Onay', '24', '#1BAF7A', '22 gün']);
    // Panelde yazar seçimine bakılmaz: Can Öztürk seçilmese de Fıkıh 10 en son eklenen Can Öztürk'te
    const opts = analyzeOptions({ ...loadConfig({ WATCH_STAGES: 'İç Onay=3' }), writers: ['m-ayse', 'm-mehmet', 'm-zeynep'] }, NOW, 7);
    const picked = analyze(demoSnapshot(NOW), opts).articles!.find((c) => c.name === 'Fıkıh 10 / Rüya Çeşitleri')!;
    assert.deepEqual([picked.writers, picked.holder], [['Ayşe Yılmaz'], 'Can Öztürk']);
    assert.match(section, /●<\/span> Revize 4\+ gün<\/span>/);
    assert.ok(!section.includes('geri gönderildi') && !section.includes(' title="'), 'geri gönderilme etiketi yok; e-postada üzerine gelince açıklaması yok (boyut)');
    assert.match(r.text, /\nMakaleye Başlananlar 14\+ gün, Revize 4\+ gün, İç Onay 3\+ gün, Uzman Onayı 30\+ gün\n/);
    assert.match(r.text, /\n- Fıkıh 10 \/ Rüya Çeşitleri — Can Öztürk · İç Onay · 3 gün\n/);
    // Geçersiz ayar açık hatayla durur
    assert.throws(() => loadConfig({ WATCH_STAGES: 'Başlanan=0' }), /WATCH_STAGES geçersiz: "Başlanan=0"/);
    assert.throws(() => loadConfig({ WATCH_STAGES: 'İç Onay' }), /WATCH_STAGES geçersiz/);
  });

  it('"En son atamadan bu yana" tablosu: grafikteki makaleler, son atamadan beri geçen gün (en uzun önce); panel, e-posta, düz metin', () => {
    const stats = demoStats();
    const r = renderReport(stats, meta);
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    assert.ok(section.indexOf('>En son atamadan bu yana<') > section.lastIndexOf('<td width="46%"'), 'tablo grafiğin altında');
    assert.match(section, />Makale · en son atanan · atama tarihi<\/td><td[^>]*>Geçen<\/td>/);
    // Atama okunan geçmişte yoksa kartın açılışı (Fıkıh 14: 60 gün önce açıldı); kart geçmişten eskiyse "… öncesi", "90+ gün"
    assert.deepEqual(assignRows(section), [
      ['Fıkıh 21', 'Ayşe Yılmaz · atama 9 Ağu 2026 öncesi', '90+ gün'],
      ['Fıkıh 14', 'Ayşe Yılmaz · atama 8 Eyl 2026', '60 gün'],
      ['Siyer 17 - Miraç', 'Zeynep Demir · atama 13 Eyl 2026', '55 gün'],
      ['Evliya Enbiya Asfiya Penceresi', 'Ayşe Yılmaz · atama 16 Eyl 2026', '52 gün'],
      ['Siyer 16 - Taif', 'Zeynep Demir · atama 26 Eyl 2026', '42 gün'],
      ['Namaz (9. Söz) 1.4', 'Mehmet Kaya · atama 28 Eyl 2026', '40 gün'],
    ]);
    assert.match(
      r.text,
      / · 10 gün\n\nEn son atamadan bu yana:\n- Fıkıh 21 — Ayşe Yılmaz · atama 9 Ağu 2026 öncesi · 90\+ gün\n- Fıkıh 14 — Ayşe Yılmaz · atama 8 Eyl 2026 · 60 gün\n/,
    );
    // Son atama: karta en son eklenen kişinin eklendiği gün; sıra aşamadaki beklemeye değil son atamaya göre
    const w = renderReport(watchStats(), meta);
    const ws = w.html.slice(w.html.indexOf('>Makaleler nerede?</div>'), w.html.indexOf('>Kişiler</div>'));
    const rows = assignRows(ws);
    assert.deepEqual(rows.map(([name]) => name), ['Fıkıh 21', 'Fıkıh 5', 'Fıkıh 14', 'Siyer 17 - Miraç', 'Evliya Enbiya Asfiya Penceresi', 'Dua Penceresi', 'Fıkıh 18', 'Fıkıh 10 / Rüya Çeşitleri', 'Siyer 10 - Nadr bin Haris']);
    assert.deepEqual(rows.at(-2), ['Fıkıh 10 / Rüya Çeşitleri', 'Can Öztürk · atama 18 Eki 2026', '20 gün']);
    assert.deepEqual(rows.at(-1), ['Siyer 10 - Nadr bin Haris', 'Can Öztürk · atama 22 Eki 2026', '16 gün']);
    assert.match(w.text, /\n- Siyer 10 - Nadr bin Haris — Can Öztürk · atama 22 Eki 2026 · 16 gün\n/);
    // E-postada yer kısıtlıysa tablo grafikte kalan makalelerle; son kademede tablo yok
    const cut = renderReport(watchStats(), meta, 1).html;
    assert.deepEqual(assignRows(cut.slice(cut.indexOf('>Makaleler nerede?</div>'), cut.indexOf('>Kişiler</div>'))).map(([name]) => name), ['Fıkıh 21', 'Fıkıh 5', 'Fıkıh 14', 'Siyer 17 - Miraç', 'Evliya Enbiya Asfiya Penceresi']);
    assert.ok(!renderReport(watchStats(), meta, 4).html.includes('En son atamadan bu yana'));
    // Panelde tema renkleriyle, kısaltılmadan
    const panel = renderPanelHtml(watchStats(), meta);
    const ps = panel.slice(panel.indexOf('>Makaleler nerede?</div>'), panel.indexOf('>Kişiler</div>'));
    assert.equal(assignRows(ps).length, 9);
    assert.match(ps, /border-top:1px solid var\(--color-line\)"><div style="[^"]*color:var\(--color-ink\)/);
    // Eski kayıtta (son atama bilgisi yok) tarih ve gün boş kalır
    const [s] = demoStats();
    const old = { ...s!, articles: s!.articles!.map(({ holderSince: _a, holderDays: _b, holderDaysAtLeast: _c, ...c }) => c) };
    const os = renderReport([old], meta).html;
    const oldRows = assignRows(os.slice(os.indexOf('>Makaleler nerede?</div>'), os.indexOf('>Kişiler</div>')));
    assert.equal(oldRows.length, 6);
    assert.ok(oldRows.every(([, who, days]) => who!.endsWith(' · atama tarihi bilinmiyor') && days === '–'), JSON.stringify(oldRows));
  });

  it('Yazar hedefleri: puan kartları var; "Biten" ve puan tanımını anlatan açıklama notu yok (kullanıcı isteği)', () => {
    const snap = demoSnapshot(NOW);
    const opts = analyzeOptions(loadConfig({}), NOW, 7);
    const s = { ...analyze(snap, opts), writers: scoreWriters(snap, opts, { 'Ayşe Yılmaz': 2, 'Can Öztürk': 2 }) };
    assert.ok(s.writers.writers.length > 0, 'hedefi olan yazar var');
    const r = renderReport([s], meta);
    assert.match(r.html, />Yazar hedefleri</);
    assert.match(r.html, />puan<\/div>/);
    assert.match(r.text, /YAZAR HEDEFLERİ — son 7 gün \(hedef \/ biten \/ geri gönderilen → puan\)\n- /);
    for (const gone of ['Biten: makalenin', 'Biten: revizeye', 'görevin tamamlandığı', 'yeniden teslimler sayılmaz', 'Hedef haftalıktır', 'Puan: hedefin tamamı']) {
      assert.ok(!r.html.includes(gone) && !r.text.includes(gone), gone);
    }
  });

  it('sorunlu makale yoksa bunu söyler', () => {
    const [s] = demoStats();
    const calm = { ...s!, watchStages: s!.watchStages!.map((w) => ({ ...w, days: 365 })) };
    const r = renderReport([calm], meta);
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    assert.match(section, /Şu an takılan makale yok: yazar atanmış 21 makalenin hiçbiri izlenen aşamalarda sınırı doldurmadı \(Makaleye Başlananlar 365 gün · İç Onay 365 gün · Yayın Öncesi SEO Ayarları 365 gün\)\./);
    assert.deepEqual(chartRows(section), []);
    assert.ok(!section.includes('Dikkat isteyen'));
    assert.ok(!section.includes('En son atamadan') && !r.text.includes('En son atamadan'), 'takılan yoksa tablo da yok');
    assert.match(r.text, /2\. MAKALELER NEREDE\?\nŞu an takılan makale yok \(izlenen aşamalar: Makaleye Başlananlar 365 gün/);
  });

  it('yazar sonradan atandıysa grafikte atandığından beri geçen gün; panelde üzerine gelince bunu söyler', () => {
    const [s] = demoStats();
    const f14 = s!.articles!.find((c) => c.name === 'Fıkıh 14')!;
    assert.ok(f14.stageSince, 'aşamaya giriş biliniyor');
    Object.assign(f14, { daysInStage: 16, assignedAt: '2026-11-02T09:00:00.000Z', assignedTo: 'Ayşe Yılmaz' });
    const r = renderReport([s!], meta);
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    const row = chartRows(section).find(([name]) => name === 'Fıkıh 14');
    assert.deepEqual(row, ['Fıkıh 14', 'Ayşe Yılmaz · Makaleye Başlananlar', '18', '#2A78D6', '16 gün']);
    assert.ok(!section.includes('Son hareket') && !section.includes('atanalı'), 'e-postada etiket ve son hareket satırı yok');
    const panel = renderPanelHtml([s!], meta);
    assert.match(panel, / title="Fıkıh 14: Ayşe Yılmaz atanalı 16 gün, hâlâ Makaleye Başlananlar aşamasında"/);
    assert.match(panel, / title="Fıkıh 21: 90\+ gündür Makaleye Başlananlar aşamasında"/);
    assert.match(r.text, /\n- Fıkıh 14 — Ayşe Yılmaz · Makaleye Başlananlar · 16 gün\n/);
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
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    assert.ok(!section.includes('>Fıkıh 14<'), 'grafikte ve tabloda yok');
    assert.match(section, /Dikkat isteyen \(yazar atanmış 20 makaleden\)<\/div><div[^>]*>5<\/div>/);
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
      return chartRows(html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'))).map(([name]) => name!);
    };
    // 2. kademe: 5 makale
    const html = renderReport(stats, meta, 1).html;
    const section = html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'));
    assert.deepEqual(names(1), ['Fıkıh 21', 'Fıkıh 5', 'Fıkıh 14', 'Siyer 17 - Miraç', 'Evliya Enbiya Asfiya Penceresi']);
    assert.match(section, /\+ 4 makale daha/);
    // 4. kademe: yalnızca en uzun bekleyen; 5. kademe: yalnızca sayı
    assert.deepEqual(names(3), ['Fıkıh 21']);
    assert.deepEqual(names(4), []);
    const last = renderReport(stats, meta, 4).html;
    assert.match(last.slice(last.indexOf('>Makaleler nerede?</div>'), last.indexOf('>Kişiler</div>')), /Dikkat isteyen[\s\S]*>9<\/div>[\s\S]*\+ 9 makale daha/);
  });

  it('panelde grafik kısaltılmaz; renkler panelin tema değişkenleriyle, üzerine gelince makale ve bekleme', () => {
    const stats = watchStats();
    const html = renderPanelHtml(stats, meta);
    const section = html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'));
    assert.ok(!html.includes('<details') && !html.includes('<summary') && !html.includes('details-marker'), 'açılır kapanır liste yok');
    assert.equal(chartRows(section).length, problemArticles(stats[0]!).length, 'her sorunlu makale bir satır');
    assert.ok(!section.includes('makale daha'), 'panelde liste kısaltılmaz');
    // Renkler tema değişkenlerinden (koyu temaya uyar)
    for (const v of ['series-1', 'series-2', 'series-3']) assert.ok(section.includes(`background:var(--color-${v})`), v);
    assert.match(section, / title="Fıkıh 5: 35 gündür Uzman Onayı aşamasında" style="width:39%;[^"]*background:var\(--color-series-3\)"/);
    assert.match(section, />Can Öztürk · İç Onay<\/div>/);
  });

  it('Kişiler: her kişi bir kartta, ortak ölçekte çubuklarla; "Üzerinde" çubuğunun turuncu ucu bekleyenler', () => {
    const stats = demoStats();
    const html = renderReport(stats, meta).html;
    const section = html.slice(html.indexOf('>Kişiler</div>'), html.indexOf('>Seriler</div>'));
    assert.ok(!section.includes('<th') && !section.includes('tr-td'), 'tablo yerine grafik');
    for (const label of ['Üzerinde ve ilerleyen', 'Bekleyen (izlenen aşamada sınırı aşmış)', 'Yayınlanan']) assert.ok(section.includes(`</span> ${label}</span>`), label);
    // En çok makalesi olan önce, "Atanmamış" sonda
    const order = ['Can Öztürk', 'Mehmet Kaya', 'Ayşe Yılmaz', 'Zeynep Demir', 'Atanmamış'].map((x) => section.indexOf(`${x}</div>`));
    assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!)), 'sıra');
    // Ayşe: 7 üzerinde (4 ilerliyor + 3 bekleyen: Makaleye Başlananlar'da 90+ ve 30 gün, İç Onay'da 22 gün), 3 ilerleyen,
    // 1 yayınlanan; ölçek en büyük değer (Can, 11)
    const at = section.indexOf('Ayşe Yılmaz</div>');
    const card = section.slice(at, section.indexOf('</div></td></tr>', at));
    assert.match(card, /Üzerinde<\/td><td[^>]*><table role="presentation" width="64%"[^>]*><tr><td width="57.1%" bgcolor="#2A78D6"[^>]*>&nbsp;<\/td><td width="42.9%" bgcolor="#EB6834" style="[^"]*border-radius:0 4px 4px 0;border-left:2px solid #F4F5F8">/);
    assert.match(card, /İlerleyen<\/td><td[^>]*><table role="presentation" width="27%"[^>]*><tr><td width="100%" bgcolor="#2A78D6"/);
    assert.match(card, /Yayınlanan<\/td><td[^>]*><table role="presentation" width="9%"[^>]*><tr><td width="100%" bgcolor="#1BAF7A"/);
    assert.match(card, />7<\/td>[\s\S]*>3<\/td>[\s\S]*>1<\/td>/);
    assert.match(card, /3 makale izlenen aşamada sınırı aşmış/);
    const can = section.slice(section.indexOf('Can Öztürk</div>'));
    assert.match(can, /Üzerinde<\/td><td[^>]*><table role="presentation" width="100%"/, 'en büyük değer tam genişlik');
    // Panelde tema renkleri ve üzerine gelince açıklama
    const panel = renderPanelHtml(stats, meta);
    const ps = panel.slice(panel.indexOf('>Kişiler</div>'), panel.indexOf('>Seriler</div>'));
    assert.match(ps, / title="Üzerinde, izlenen aşamada sınırı aşmış: 3" bgcolor="var\(--color-series-2\)" style="[^"]*background:var\(--color-series-2\)/);
  });

  it('Seriler: yayındaki oran çubukları, en düşük oran önce (eşitse büyük seri önce); Serisiz sonda', () => {
    const stats = demoStats();
    const r = renderReport(stats, meta);
    const section = r.html.slice(r.html.indexOf('>Seriler</div>'));
    const order = ['Sureler', 'Pencereler', 'Namaz', 'Fıkıh', 'Siyer', 'Tesettür Risalesi', 'Hastalar Risalesi'].map((x) => section.indexOf(`${x}</div>`));
    assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!)), 'en düşük oran önce; Siyer (2/6) ve Tesettür (1/3) eşit, büyük seri önce');
    // Çubuk serinin bütün makaleleri, dolu kısım yayındaki pay; tek renk (yeşil seri) ve aynı rengin açık izi
    const at = section.indexOf('Siyer</div>');
    const row = section.slice(at, section.indexOf('</tr></table></td><td', at));
    assert.match(row, /2 \/ 6 yayında · <span[^>]*>bu hafta \+1<\/span>/);
    assert.match(row, /background:#D1EFE4[^>]*><tr><td width="33%" bgcolor="#1BAF7A"/);
    assert.match(section, /Siyer<\/div>[\s\S]*?>%33<\/td>/);
    assert.ok(!section.includes('#4BCE97"') && !section.includes('bgcolor="#4BCE97'), 'çubuk etiket renginde değil (etiket rengi yalnızca karede)');
    // Serisiz (etiketsiz) her zaman sonda
    const [s] = stats;
    const withNone = { ...s!, series: [{ key: NO_LABEL, name: 'Serisiz', color: null, active: 1, done: 0, completed: 0, progressPct: 0, topStage: null }, ...s!.series] };
    const html = renderReport([withNone], meta).html;
    const sec2 = html.slice(html.indexOf('>Seriler</div>'));
    assert.ok(sec2.indexOf('Serisiz</div>') > sec2.indexOf('Hastalar Risalesi</div>'), 'oranı en düşük olsa da Serisiz sonda');
    // Düz metin de aynı sırada
    assert.match(r.text, /4\. SERİLER \(yayındaki oran, en düşük önce\)\n- Sureler: 1 \/ 6 yayında \(%17\)\n- Pencereler: 1 \/ 5 yayında \(%20\)/);
    // Panelde tema rengi ve aynı rengin saydam izi
    const panel = renderPanelHtml(stats, meta);
    assert.match(panel.slice(panel.indexOf('>Seriler</div>')), /color-mix\(in srgb, var\(--color-series-3\) 22%, transparent\)/);
  });

  it('eski arşiv kaydında (makale listesi yok) bölüm kısa bir notla kalır', () => {
    const [s] = demoStats();
    const html = renderReport([{ ...s!, articles: undefined }], meta).html;
    assert.ok(html.includes('>Makaleler nerede?</div>') && html.includes('Bu rapor kaydında makale listesi yok.'));
    assert.deepEqual(chartRows(html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'))), []);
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
