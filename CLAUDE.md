# trello-rapor: Claude için proje notları

Bu dosya, bu projede çalışan Claude oturumları içindir. Hesaptan ve bilgisayardan bağımsız olarak, depoyla birlikte gelir.
Ayrıntılı ürün belgesi README.md'de; burada kullanıcının kararları ve çalışma düzeni var. Bir karar değiştiğinde bu dosyayı
da güncelle.

## Kullanıcıyla çalışma

- Kullanıcıyla **Türkçe** konuş.
- Kullanıcı rapordaki bir şeyi ekran görüntüsüyle gösterip "kaldır" dediğinde panel, e-posta ve e-postanın düz metin
  sürümünden birlikte kaldırılır; README güncellenir; kaldırıldığını doğrulayan test eklenir.
- Rapor değişikliklerinde kabul edilen düzen: değişiklik → `npm run typecheck` → `npm test` → gerçek veriyle kontrol
  (aşağıda) → `main`'e commit ve push → Vercel yayınının bitmesini bekleyip `/api/health` kontrolü.
- Commit mesajları Türkçe.
- Aşağıda "bir daha önerme" denen kararları yeniden önerme.

## Güvenlik

- Sırları (şifre, API anahtarı, token) Claude girmez. Kullanıcı bunları `npm run setup:vercel` ile kendisi girer (gizli
  giriş; CRON_SECRET'i kendisi üretir ve yeniden yayınlar).
- `.env`, `.env.*.local` dosyaları commit edilmez.
- Yerel üretim denemesinde `.env.production.local` içine geçici rastgele bir ADMIN_PASSWORD yazılır, iş bitince silinir;
  değeri sohbette söylenmez.
- Kullanıcının e-posta adresi dış servislere verilmez.

## Nerede ne var

- GitHub: `ako35/trello-rapor` (özel, `main`). `main`'e her push Vercel'de canlıya çıkar: https://trello-rapor.vercel.app
- Vercel projesi `trello-rapor` (scope `ako35s-projects`). Neon projesi `trello-rapor` (Frankfurt), Vercel'e bağlı.
- Vercel'de tanımlı: ADMIN_PASSWORD, CRON_SECRET, DATABASE_URL, TRELLO_API_KEY, TRELLO_TOKEN. **Resend (e-posta gönderimi)
  kullanıcı kararıyla ertelendi**: RESEND_API_KEY, REPORT_FROM ve alıcılar henüz yok.
- Pano: "Hayalhanem Makale Fabrikası". Hat: Transkript ve İçerik Ekleme → Makaleye Başlananlar → Makale Revize →
  Makale İç Onay → Görsel Ekleme → SEO Çalışması Onay → Makale İstanbul Onay → Makale Yayına Hazır → Yayın Öncesi SEO
  Ayarları → Makale Canlı Yayında. "Onaylanmış Seriler" katalog listesidir, rapora girmez.
- Panoda iki ayrı etiket aynı adı taşıyor ("TESETTÜR RİSALESİ"), Seriler'de iki satır görünür; bu veri kaynaklı.
- Mobil uygulama PWA olarak yapıldı (kullanıcı kararı; Expo/mağaza uygulaması yok). Oturum çerezi 7 gün.

## Kod ve doğrulama

- Node 24, TypeScript, Next.js 16 (App Router), React 19, Tailwind 4, Neon/pg, testler `node:test` + tsx.
- Rapor hesabı `src/report/analyze.ts`, HTML/düz metin `src/report/html.ts`, yazar puanı `src/report/writers.ts`,
  ayarlar `src/config.ts`.
- E-posta HTML'i tablo tabanlı ve satır içi stilli; Gmail sınırı nedeniyle **95 KB** altında kalmalı
  (`MAX_EMAIL_BYTES`; aşılırsa `renderWithinBudget` kademeli kısaltır).
- Renkler dataviz doğrulayıcısından geçmiş seri renkleri (`app/globals.css`: `--color-series-1..3`, `--color-series-other`).
- Gerçek veriyle kontrol: yerel `.env` Trello anahtarlarını içerir; `npm run preview` göndermeden gerçek rapor üretir.
  Panel görünümünü telefon genişliğinde (375 px) ve koyu temada kontrol et.
- Windows'ta dosyalar CRLF; düzenleme betikleri satır sonlarını korumalı.

## Rapor: kullanıcı kararları (2026-11)

Bölümler: **Özet**, (yazar hedefi varsa) **Yazar hedefleri**, **Makaleler nerede?**, **Kişiler**, **Seriler**.

Kullanıcı isteğiyle kaldırılanlar (geri getirme): "Yayına alınanlar" listesi, "Bu raporda" içindekiler satırı,
"Makale süreleri", "Dikkat gerekenler", Özet'teki "Öne çıkanlar" kutusu, Yazar hedefleri altındaki "Biten/Puan"
açıklama notu, "Makaleler nerede?" bölümünün alt başlığı, üstteki kural notu, alttaki tanım notu ve "Nerede
takılıyorlar?" / "Makale makale…" ara başlıkları.

### Makaleler nerede?

- Yalnızca **yazar atanmış** ve **izlenen bir aşamada sınırı dolduran** makaleler gösterilir:
  Makaleye Başlananlar **14 gün**; İç Onay, İstanbul Onay, Yayın Öncesi SEO Ayarları **30 gün**.
  Ayar: `WATCH_STAGES` (varsayılan `Başlanan=14,İç Onay=30,İstanbul Onay=30,Yayın Öncesi SEO=30`; Vercel'de tanımlı değil).
- **Yayına Hazır izlenmez** (kullanıcı önce ekletti, sonra tamamen çıkarttı).
- Diğer aşamalardakiler ve yalnızca geri gönderilmiş olanlar gösterilmez; gösterilen kart geri gönderildiyse kırmızı
  "↩ N kez geri gönderildi" etiketi taşır.
- Bölüm: "Dikkat isteyen" kutusu, renk anahtarı, izlenen aşamaların sınırlarıyla grafiği ("İç Onay · 30+ gün"),
  projelere (seri etiketlerine) göre makale kartları, en uzun bekleyen önce.

### Bekleme sayacı

- Makalenin şu anki aşamaya **son girişinden** başlar; her aşama değişikliğinde sıfırlanır (revizeden geri dönüş dahil).
- Teslimden önceki aşamalarda (Transkript, Makaleye Başlananlar, Revize) seçili bir yazar karta aşamaya girdikten
  **sonra atandıysa** sayaç atandığı andan başlar. Etiket: "Eren Aksu atanalı N gün, hâlâ X aşamasında"; kartta
  "Son hareket <tarih>: Eren Aksu atandı (aşamaya giriş …)". Onay aşamalarında karta kişi eklemek sayacı sıfırlamaz.
- Kartta "Son hareket <tarih>: A → B" satırı sayacın başladığı anı gösterir; geri dönüşse "(geri döndü)".
- Gün sayısı aşama süreleriyle **aynı yuvarlanır** (önce 0,1 güne, sonra en yakın tam güne): etiketteki gün ile alttaki
  aşama süresi aynıdır; sınırlar gösterilen sayıya bakar (13,5 gün = 14).
- Bir aşamaya iki kez giren makalede etiket son girişi, alttaki süre iki girişin toplamını gösterir. Kullanıcı
  "böyle kalsın" dedi; **bir daha önerme**.

### Özet ve Kişiler

- Özet dört kutu (Yayına alındı, İlerledi, Geri gönderildi, Uzun süredir bekliyor) ve yayındaki pay çubuğudur.
- "Uzun süredir bekliyor" ve Kişiler'deki turuncu bekleyen payı da izlenen aşama kuralını kullanır.
- Özet'teki sayı **bütün panoyu** (atanmamış makaleler dahil) sayar; bölüm yalnızca yazarlıları gösterir. Kullanıcı
  "böyle kalsın" dedi; **bir daha önerme**.
- Kişiler: kişi başına kart, ortak ölçekte çubuklar (Üzerinde + turuncu bekleyen ucu, İlerleyen, Yayınlanan).
  Yalnızca panelde seçilen yazarlar ve "Atanmamış" gösterilir.
- Seriler: yayındaki oran çubukları, **en düşük oran önce**; eşitse büyük seri önce; "Serisiz" sonda.

### Yazar hedefleri ve puan

- Yazarlar panelde "Yazarları seç" ile işaretlenir (Trello verisi yazarı ayırt edemez; Kontrol Seo çoğu karta ortak atanır).
- "Biten" = makalenin yazım/transkript listesinden Makale Revize'ye ya da onay aşamalarına **ilk** girişi; revizeye
  gitmek görevin tamamlanması sayılır. Yeniden teslimler sayılmaz. O anda karta atanmış kişiye sayılır.
- Puan her zaman rapor anından geriye **son 7 güne** bakar; hedef haftalıktır, aylık raporda çarpılmaz.
- Puan = min(150, biten/hedef × 100) − 5 × (teslimden sonra yazım listesine geri gönderilen makale); en az 0.
  Onaydan revizeye gitmek ceza değildir.
