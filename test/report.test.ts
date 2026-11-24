import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { demoSnapshot } from './fixture.ts';
import { createResendMailer, MailError, type MailMessage, type Mailer } from '../src/mail/resend.ts';
import { analyze, analyzeOptions, membersOnlyWriters, NO_LABEL, UNASSIGNED } from '../src/report/analyze.ts';
import { listedArticles, problemArticles, shortStage, watchLimits, stagePhases, changeBadge, compareLabel, daysText, durationText, esc, MAX_EMAIL_BYTES, projectGroups, renderPanelHtml, renderReport, textOn } from '../src/report/html.ts';
import { fileStamp, runReport } from '../src/run.ts';
import { scoreWriters } from '../src/report/writers.ts';
import { fakeTrello } from './helpers.ts';

const NOW = new Date('2026-11-07T09:00:00Z');
/** Varsayılan ayarlarla (Yayında = hattın sonu, Onaylanmış Seriler rapor dışı) örnek panonun analizi */
const demoStats = (snap = demoSnapshot(NOW)) => [analyze(snap, analyzeOptions(loadConfig({}), NOW, 7))];
/** Daha çok aşamanın izlendiği ayarla (revize, iç onay ve uzman onayı da): kart çeşitleri ve kısaltma için */
const watchStats = () => [analyze(demoSnapshot(NOW), analyzeOptions(loadConfig({ WATCH_STAGES: 'Başlanan=14,Revize=4,İç Onay=3,Uzman=30' }), NOW, 7))];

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
    assert.match(r.text, /2\. MAKALELER NEREDE\?\nDikkat isteyen: .+\nMakaleye Başlananlar · 14\+ gün \d+.*\n.+ — \d+ makale\n- /);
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
    // Uzun süredir bekleyen: "Makaleler nerede?" ile aynı kural, izlenen aşamada sınırı aşmış (Makaleye Başlananlar'da 14+ gün: 4 makale)
    assert.match(html, /Uzun süredir bekliyor[\s\S]{0,400}>4<\/div><div[^>]*>İzlenen aşamada sınırı aşmış<\/div>/, 'Özet kutusunda bekleyen sayısı kalır');
    assert.match(r.text, /Uzun süredir bekliyor \(izlenen aşamada sınırı aşmış: Makaleye Başlananlar 14 gün · İç Onay 30 gün · Yayına Hazır 30 gün · Yayın Öncesi SEO Ayarları 30 gün\): 4\n/);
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
    const prev = { active: 28, done: 8, progressPct: 22, created: 4, completed: 2, overdue: 0, dueSoon: 0, unassigned: 10, stale: 6, advanced: 13, returned: 5 };
    const r = renderReport(stats, { ...meta, previous: prev, periodDays: 7 });
    assert.match(r.html, /color:#067647[^>]*>▲ 2</); // yayına alınan 2 -> 4: yeşil artış
    assert.match(r.html, /color:#067647[^>]*>▼ 2</); // bekleyen 6 -> 4: yeşil düşüş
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

  it('"Makaleler nerede?": yalnızca izlenen aşamalarda sınırı dolduranlar (kullanıcı kararı); en uzun bekleyen önce', () => {
    const stats = demoStats();
    const s = stats[0]!;
    // Varsayılan: Makaleye Başlananlar 14, İç Onay / İstanbul Onay / Yayına Hazır / Yayın Öncesi SEO 30 gün (örnek panoda İstanbul Onay yok)
    assert.deepEqual(watchLimits(s), [
      { name: 'Makaleye Başlananlar', days: 14 },
      { name: 'Makale İç Onay', days: 30 },
      { name: 'Makale Yayına Hazır', days: 30 },
      { name: 'Yayın Öncesi SEO Ayarları', days: 30 },
    ]);
    const r = renderReport(stats, meta);
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    const problems = problemArticles(s);
    assert.deepEqual(problems.map((c) => c.name), ['Fıkıh 21', 'Fıkıh 14', 'Siyer 17 - Miraç']);
    assert.equal((section.match(/<\/b><br>toplam<\/td>/g) ?? []).length, problems.length, 'her sorunlu makale bir kart; e-postada da kısaltılmaz');
    // İzlenmeyen aşamadakiler (Uzman Onayı 35 gün, Revize 16 gün), sınırın altındakiler (İç Onay 22 gün, Makaleye Başlananlar 12 gün)
    // ve yalnızca geri gönderilenler girmez
    for (const gone of ['Fıkıh 5', 'Siyer 10 - Nadr bin Haris', 'Evliya Enbiya Asfiya Penceresi', 'Siyer 16 - Taif', 'Fıkıh 10 / Rüya Çeşitleri', 'Fıkıh 18']) {
      assert.ok(!section.includes(`>${esc(gone)}<`), `gösterilmez: ${gone}`);
    }
    assert.ok(!section.includes('makale daha') && !section.includes('E-postada yer sınırı') && !section.includes('<details'));
    // Özet sayı ve kural
    assert.match(section, /Dikkat isteyen \(yazar atanmış 21 makaleden\)<\/div><div[^>]*>3<\/div>/);
    // Kuralı anlatan üst not kullanıcı isteğiyle kaldırıldı; sınırlar grafikte aşama adlarının yanında
    assert.ok(!section.includes('Yazar atanmış makalelerden izlenen') && !section.includes('Diğer aşamalardakiler gösterilmez'), 'üst not yok');
    assert.ok(!r.text.includes('izlenen aşamalar:'), 'düz metinde de kural listesi yok');
    // Bekleme, toplam süre ve geri gönderilmeyi anlatan alt not da kaldırıldı (kullanıcı isteği)
    for (const gone of ['Bekleme: makalenin', 'Toplam: kart açıldığından', 'Geri gönderilme: teslimden']) assert.ok(!r.html.includes(gone) && !r.text.includes(gone), gone);
    // Kullanıcı isteğiyle kaldırıldı: bölümün alt başlığı ve "Nerede takılıyorlar?", "Makale makale: …" ara başlıkları
    for (const gone of ['İlerlemesinde sorun olan makaleler', 'Nerede takılıyorlar', 'Makale makale', 'Projeye göre, en uzun']) {
      assert.ok(!section.includes(gone) && !r.text.includes(gone), gone);
    }
    assert.match(section, />Makaleler nerede\?<\/div>\s*<\/td>/, 'başlığın altında soru satırı yok');
    // Aşama grafiği: yalnızca izlenen aşamalar, sınırlarıyla ve hat sırasıyla; boş olanlar soluk
    assert.match(section, />Makaleye Başlananlar · 14\+ gün<\/td><td[^>]*><div style="width:100%;[^"]*background:#2A78D6"><\/div><\/td><td[^>]*>3<\/td>/);
    assert.match(section, />İç Onay · 30\+ gün<\/td><td[^>]*><div style="height:12px"><\/div><\/td><td[^>]*>–<\/td>/);
    assert.ok(section.indexOf('>İç Onay · 30+ gün<') < section.indexOf('>Yayına Hazır · 30+ gün<') && section.indexOf('>Yayına Hazır · 30+ gün<') < section.indexOf('>Yayın Öncesi SEO Ayarları · 30+ gün<'));
    for (const x of ['Uzman Onayı', 'Revize', 'Transkript ve İçerik Ekleme']) assert.ok(!section.includes(`>${x} ·`), `izlenmeyen aşama grafikte yok: ${x}`);
    // Projeler ve kartlar: en uzun bekleyen önce; neden turuncu etikette, son hareket altında
    const at = (x: string): number => section.indexOf(x);
    assert.ok(at('>Fıkıh</td>') < at('>Siyer</td>') && at('>Fıkıh 21<') < at('>Fıkıh 14<'));
    const card = (name: string): string => section.slice(at(name), section.indexOf('</div></td></tr>', at(name)));
    const f14 = card('>Fıkıh 14<');
    assert.match(f14, /background:#FEF0C7;color:#8A4B08;font-weight:600">30 gündür Makaleye Başlananlar aşamasında<\/span>/);
    assert.ok(!f14.includes('Şu an') && f14.includes('Yazar: Ayşe Yılmaz'));
    assert.match(f14, /<div style="padding-top:2px">Son hareket 8 Eki 2026: Transkript ve İçerik Ekleme → Makaleye Başlananlar<\/div>/);
    assert.ok(!card('>Fıkıh 21<').includes('Son hareket'), '90+ gün: aşamaya giriş okunan geçmişten eski');
    assert.match(card('>Fıkıh 21<'), />90\+ gündür Makaleye Başlananlar aşamasında</);
    // Düz metin
    assert.match(
      r.text,
      /2\. MAKALELER NEREDE\?\nDikkat isteyen: 3 \/ 21 yazarlı makale\nMakaleye Başlananlar · 14\+ gün 3\nFıkıh — 2 makale\n/,
    );
    assert.match(r.text, /Fıkıh — 2 makale\n- Fıkıh 21 — 90\+ gündür Makaleye Başlananlar aşamasında · Ayşe Yılmaz · toplam 90\+ gün/);
    assert.match(r.text, /- Fıkıh 14 — 30 gündür Makaleye Başlananlar aşamasında · Ayşe Yılmaz · son hareket 8 Eki 2026: Transkript ve İçerik Ekleme → Makaleye Başlananlar · toplam 60 gün/);
    assert.ok(!r.text.includes('- Fıkıh 5 ') && !r.text.includes('- Fıkıh 10 '), 'gösterilmeyen makale düz metinde de yok');
    assert.ok(r.html.length < MAX_EMAIL_BYTES, 'e-posta boyut sınırının altında');
  });

  it('izlenen aşamalar ve sınırları ayarlanabilir (WATCH_STAGES); geri gönderilende kırmızı etiket, zaman çubuğu', () => {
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
    for (const label of ['Hazırlık', 'Yazım', 'Revize', 'Onay ve yayın hazırlığı']) assert.ok(section.includes(`</span> ${label}</span>`), label);
    assert.match(section, />Revize · 4\+ gün<\/td><td[^>]*><div style="width:100%;[^"]*background:#EB6834"><\/div><\/td><td[^>]*>3<\/td>/);
    assert.match(section, />Uzman Onayı · 30\+ gün<\/td><td[^>]*><div style="width:33%;[^"]*background:#1BAF7A"><\/div><\/td><td[^>]*>1<\/td>/);
    assert.match(section, />5 makale &nbsp;·&nbsp; <span[^>]*>2 geri gönderildi<\/span>/);
    const at = (x: string): number => section.indexOf(x);
    const order = ['>Fıkıh 21<', '>Fıkıh 5<', '>Fıkıh 14<', '>Fıkıh 18<', '>Fıkıh 10 / Rüya'].map(at);
    assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), 'Fıkıh içinde en uzun bekleyen önce');
    const card = (name: string): string => section.slice(at(name), section.indexOf('</div></td></tr>', at(name)));
    const f5 = card('>Fıkıh 5<');
    assert.match(f5, />35 gündür Uzman Onayı aşamasında<\/span>/);
    assert.match(f5, /<div style="padding-top:2px">Son hareket 3 Eki 2026: İç Onay → Uzman Onayı<\/div>/);
    assert.match(card('>Fıkıh 18<'), /Son hareket 3 Kas 2026: Uzman Onayı → Revize \(geri döndü\)/);
    const f10 = card('>Fıkıh 10 / Rüya');
    assert.match(f10, /background:#FEF0C7;color:#8A4B08;font-weight:600">3 gündür İç Onay aşamasında<\/span>/);
    assert.match(f10, /background:#FEE4E2;color:#B42318;font-weight:600">↩ 1 kez geri gönderildi<\/span>/);
    assert.match(f10, /Yazar: Ayşe Yılmaz, Can Öztürk/);
    assert.match(f10, /<b style="font-size:15px;color:#172033">40 gün<\/b><br>toplam/);
    // Zaman çubuğu ve aşama aşama süreler (yazım aşamasında yazar başına süre)
    assert.deepEqual([...f10.matchAll(/width="([\d.]+)%" bgcolor="(#[0-9A-F]{6})"/g)].map((m) => [m[1], m[2]]), [
      ['12.5', '#A3ABB8'],
      ['55', '#2A78D6'],
      ['25', '#EB6834'],
      ['7.5', '#1BAF7A'],
    ]);
    assert.equal(f10.match(/border-left:2px solid #F4F5F8/g)?.length, 3, 'parçalar arasında kart zemininde 2 piksel boşluk');
    assert.match(f10, /Transkript ve İçerik Ekleme <b[^>]*>5 gün<\/b>.*Makaleye Başlananlar <b[^>]*>22 gün<\/b> \(Ayşe Yılmaz 22 gün, Can Öztürk 7 gün\).*Revize <b[^>]*>10 gün<\/b>.*İç Onay <b[^>]*>3 gün<\/b>/s);
    assert.ok(!f10.includes(' title="'), 'e-postada üzerine gelince açıklaması yok (boyut)');
    assert.match(
      r.text,
      /- Fıkıh 10 \/ Rüya Çeşitleri — 3 gündür İç Onay aşamasında · 1 kez geri gönderildi · Ayşe Yılmaz, Can Öztürk · son hareket 4 Kas 2026: Revize → İç Onay · toplam 40 gün: Transkript ve İçerik Ekleme 5 gün, Makaleye Başlananlar 22 gün \(Ayşe Yılmaz 22 gün, Can Öztürk 7 gün\), Revize 10 gün, İç Onay 3 gün/,
    );
    assert.match(r.text, /\nMakaleye Başlananlar · 14\+ gün 3, Revize · 4\+ gün 3, İç Onay · 3\+ gün 2, Uzman Onayı · 30\+ gün 1\n/);
    // Geçersiz ayar açık hatayla durur
    assert.throws(() => loadConfig({ WATCH_STAGES: 'Başlanan=0' }), /WATCH_STAGES geçersiz: "Başlanan=0"/);
    assert.throws(() => loadConfig({ WATCH_STAGES: 'İç Onay' }), /WATCH_STAGES geçersiz/);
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
    assert.match(section, /Şu an takılan makale yok: yazar atanmış 21 makalenin hiçbiri izlenen aşamalarda sınırı doldurmadı \(Makaleye Başlananlar 365 gün · İç Onay 365 gün · Yayına Hazır 365 gün · Yayın Öncesi SEO Ayarları 365 gün\)\./);
    assert.ok(!section.includes('toplam</td>'));
    assert.match(r.text, /2\. MAKALELER NEREDE\?\nŞu an takılan makale yok \(izlenen aşamalar: Makaleye Başlananlar 365 gün/);
  });

  it('yazar sonradan atandıysa bekleme etiketi ve son hareket atamayı söyler', () => {
    const [s] = demoStats();
    const f14 = s!.articles!.find((c) => c.name === 'Fıkıh 14')!;
    assert.ok(f14.stageSince, 'aşamaya giriş biliniyor');
    Object.assign(f14, { daysInStage: 16, assignedAt: '2026-11-02T09:00:00.000Z', assignedTo: 'Ayşe Yılmaz' });
    const r = renderReport([s!], meta);
    const section = r.html.slice(r.html.indexOf('>Makaleler nerede?</div>'), r.html.indexOf('>Kişiler</div>'));
    const card = section.slice(section.indexOf('>Fıkıh 14<'), section.indexOf('</div></td></tr>', section.indexOf('>Fıkıh 14<')));
    assert.match(card, />Ayşe Yılmaz atanalı 16 gün, hâlâ Makaleye Başlananlar aşamasında<\/span>/);
    assert.match(card, /<div style="padding-top:2px">Son hareket 2 Kas 2026: Ayşe Yılmaz atandı \(aşamaya giriş \d+ \S+ \d{4}\)<\/div>/);
    assert.match(r.text, /- Fıkıh 14 — Ayşe Yılmaz atanalı 16 gün, hâlâ Makaleye Başlananlar aşamasında · Ayşe Yılmaz · son hareket 2 Kas 2026: Ayşe Yılmaz atandı \(aşamaya giriş /);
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

  it('e-posta boyut sınırına yaklaşınca proje başına en uzun bekleyenler kalır', () => {
    const stats = watchStats();
    // 4. kademe: proje başına 1 makale
    const html = renderReport(stats, meta, 3).html;
    const section = html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'));
    assert.ok(section.includes('>Fıkıh 21<') && !section.includes('>Fıkıh 5<') && !section.includes('>Fıkıh 18<'), 'Fıkıh: en uzun bekleyen kalır');
    assert.match(section, /\+ 4 makale daha/);
    assert.match(section, /E-postada yer sınırı nedeniyle her projenin en uzun bekleyen makaleleri; tamamı panelde\./);
  });

  it('panelde açılır kapanır liste yok; her sorunlu makale kart olarak, renkler panelin tema değişkenleriyle', () => {
    const stats = watchStats();
    const html = renderPanelHtml(stats, meta);
    const problems = problemArticles(stats[0]!);
    assert.ok(!html.includes('<details') && !html.includes('<summary') && !html.includes('details-marker'), 'açılır kapanır liste yok');
    for (const g of projectGroups(stats[0]!)) assert.ok(html.includes(`${esc(g.name)}</td>`), g.name);
    assert.equal((html.match(/<\/b><br>toplam<\/td>/g) ?? []).length, problems.length, 'her sorunlu makale bir kart');
    for (const c of problems) assert.ok(html.includes(esc(c.name)), c.name);
    const section = html.slice(html.indexOf('>Makaleler nerede?</div>'), html.indexOf('>Kişiler</div>'));
    assert.ok(!section.includes('makale daha'), 'panelde liste kısaltılmaz');
    // Renkler tema değişkenlerinden (koyu temaya uyar); üzerine gelince aşama ve süre
    for (const v of ['series-1', 'series-2', 'series-3', 'series-other']) assert.ok(section.includes(`background:var(--color-${v})`), v);
    assert.match(section, / title="Makaleye Başlananlar: 22 gün"/);
    assert.match(section, / title="Revize · 4\+ gün: 3 makale"/);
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
    // Ayşe: 7 üzerinde (5 ilerliyor + 2 bekleyen: Makaleye Başlananlar'da 90+ ve 30 gün), 3 ilerleyen, 1 yayınlanan; ölçek en büyük değer (Can, 11)
    const at = section.indexOf('Ayşe Yılmaz</div>');
    const card = section.slice(at, section.indexOf('</div></td></tr>', at));
    assert.match(card, /Üzerinde<\/td><td[^>]*><table role="presentation" width="64%"[^>]*><tr><td width="71.4%" bgcolor="#2A78D6"[^>]*>&nbsp;<\/td><td width="28.6%" bgcolor="#EB6834" style="[^"]*border-radius:0 4px 4px 0;border-left:2px solid #F4F5F8">/);
    assert.match(card, /İlerleyen<\/td><td[^>]*><table role="presentation" width="27%"[^>]*><tr><td width="100%" bgcolor="#2A78D6"/);
    assert.match(card, /Yayınlanan<\/td><td[^>]*><table role="presentation" width="9%"[^>]*><tr><td width="100%" bgcolor="#1BAF7A"/);
    assert.match(card, />7<\/td>[\s\S]*>3<\/td>[\s\S]*>1<\/td>/);
    assert.match(card, /2 makale izlenen aşamada sınırı aşmış/);
    const can = section.slice(section.indexOf('Can Öztürk</div>'));
    assert.match(can, /Üzerinde<\/td><td[^>]*><table role="presentation" width="100%"/, 'en büyük değer tam genişlik');
    // Panelde tema renkleri ve üzerine gelince açıklama
    const panel = renderPanelHtml(stats, meta);
    const ps = panel.slice(panel.indexOf('>Kişiler</div>'), panel.indexOf('>Seriler</div>'));
    assert.match(ps, / title="Üzerinde, izlenen aşamada sınırı aşmış: 2" bgcolor="var\(--color-series-2\)" style="[^"]*background:var\(--color-series-2\)/);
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
    assert.ok(!html.includes('<br>toplam</td>'));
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
