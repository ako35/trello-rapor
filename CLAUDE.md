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
takılıyorlar?" / "Makale makale…" ara başlıkları. "Makaleler nerede?" bölümündeki projelere göre makale kartları
(bekleme ve "geri gönderildi" etiketleri, "Son hareket" satırı, zaman çubuğu, toplam süre) ve aşama başına sayı
grafiği 2026-11-25'te tek uyarı grafiğiyle değiştirildi. Grafiğin altındaki "En son atamadan bu yana" tablosu
2026-11-26'da kaldırıldı (grafikle iki ayrı gün sayısı kafa karıştırıyordu); bölümde başka bir gün sayısı gösterme.

### Makaleler nerede?

- Yalnızca **yazar atanmış** ve **izlenen bir aşamada sınırı dolduran** makaleler gösterilir (kullanıcı kararı
  2026-11-25): Makaleye Başlananlar **7 gün**; İç Onay, İstanbul Onay, Yayın Öncesi SEO Ayarları **15 gün**.
  Ayar: `WATCH_STAGES` (varsayılan `Başlanan=7,İç Onay=15,İstanbul Onay=15,Yayın Öncesi SEO=15`; Vercel'de tanımlı değil).
- **Yayına Hazır izlenmez** (kullanıcı önce ekletti, sonra tamamen çıkarttı).
- **Kartta şu an kimse yoksa** (yazar kendini çıkardıysa) makale kimsede değildir: sayacı işlemez, bölüme (grafik,
  tablo, "N makaleden" sayısı) girmez; yoksa yazarda sorun varmış gibi görünür (kullanıcı kararı 2026-11-26).
  Özet'teki "Uzun süredir bekliyor" bütün panoyu saymaya devam eder. Biri yeniden atanırsa teslimden önceki
  aşamalarda sayaç atandığı andan başlar.
- Diğer aşamalardakiler ve yalnızca geri gönderilmiş olanlar gösterilmez.
- Bölüm: "Dikkat isteyen" kutusu, renk anahtarı ("Makaleye Başlananlar 7+ gün") ve uyarı grafiği **iki grupta**
  (kullanıcı isteği 2026-11-26): önce **Makaleye Başlananlar**, sonra **Diğer aşamalar** (İç Onay, İstanbul Onay, Yayın
  Öncesi SEO); her grubun başlığında makale sayısı, kendi ölçeğinde grafiği ("Sınırı dolduran makale yok." boşsa).
  Her makale bir satır, grup içinde en uzun bekleyen önce; adın altında **en son kimde** ve hangi aşamada, sağda
  **kaç gündür o aşamada**. E-posta kısaltması grup başına uygulanır.
- "En son kimde" (`CardRef.holder`): karta **en son eklenen** ve hâlâ kartta olan kişi, kim olursa olsun (yazar
  seçimine bakılmaz; Kontrol Seo en son eklendiyse Kontrol Seo görünür). Ekleme okunan geçmişte yoksa en uzun yazan,
  yazar yoksa karttaki ilk kişi. Kullanıcı kararı (2026-11-25): "en son hangi aşamada ve kimdeyse onu göstersin";
  yazarla sınırlamayı **bir daha önerme**.

### Bekleme sayacı

- Kullanıcı kararı (2026-11-26): makale **en son kime atandıysa ve hangi aşamadaysa**, o kişide ve o aşamada geçen
  süre; **öncesi sayılmaz**. Sayaç, şu anki aşamaya **son giriş** ile karta **en son eklenen** (bugün de kartta olan)
  kişinin eklenişinden hangisi daha yeniyse oradan başlar; her aşamada (onay aşamaları dahil). 7/15 günlük sınırlar
  bu sayaca bakar. Grafikteki kişi ("en son kimde") ile sayacı başlatan atama aynıdır.
- Kart birine atanmadan sayaç işlemez (kimsesiz geçen süre de öncesidir); kartta bugün kimse yoksa makale bölüme girmez.
- Sayaç atamadan başladıysa panelde çubuğun üzerine gelince "Eren Aksu atanalı N gün, hâlâ X aşamasında" yazar.
- Gün sayısı aşama süreleriyle **aynı yuvarlanır** (önce 0,1 güne, sonra en yakın tam güne); sınırlar gösterilen
  sayıya bakar (6,5 gün = 7).
- Bir aşamaya iki kez giren makalede sayaç son girişten başlar. Kullanıcı "böyle kalsın" dedi; **bir daha önerme**.

### Özet ve Kişiler

- Özet dört kutu (Yayına alındı, İlerledi, Geri gönderildi, Uzun süredir bekliyor) ve yayındaki pay çubuğudur.
- "Uzun süredir bekliyor" de izlenen aşama kuralını kullanır.
- Özet'teki sayı **bütün panoyu** (atanmamış makaleler dahil) sayar; bölüm yalnızca yazarlıları gösterir. Kullanıcı
  "böyle kalsın" dedi; **bir daha önerme**.
- Kişiler (kullanıcı kararı 2026-11-26: "sadeleştir", "3. bölüm ile 4. bölüm tutarlı olsun"): kişi başına **tek
  satırlık tablo**: Üzerinde · Sınırı aşan · İlerledi · Yayına alındı (teslim tarihi varsa Geciken). **Her makale bir
  kez, en son kimdeyse ona** sayılır ("Makaleler nerede?" ile aynı kişi); kartta kimse yoksa "Atanmamış". "Sınırı
  aşan" o kişide "Makaleler nerede?" bölümünde görünen makale sayısıdır; "Atanmamış"ta "–" (sayaç işlemez).
  Yazar seçimi Kişiler'i daraltmaz: 3. bölümde görünen herkes (Kontrol Seo dahil) burada da görünür. Kaldırılanlar
  (geri getirme): kişi kartları, çubuklar, renk anahtarı, "birden çok kişiye atanmış makale her birinde sayılır".
- Seriler: yayındaki oran çubukları, **en düşük oran önce**; eşitse büyük seri önce; "Serisiz" sonda.

### Yazar hedefleri ve puan

- Yazarlar panelde "Yazarları seç" ile işaretlenir (Trello verisi yazarı ayırt edemez; Kontrol Seo çoğu karta ortak atanır).
- "Biten" = makalenin yazım/transkript listesinden Makale Revize'ye ya da onay aşamalarına **ilk** girişi; revizeye
  gitmek görevin tamamlanması sayılır. Yeniden teslimler sayılmaz. O anda karta atanmış kişiye sayılır.
- Puan her zaman rapor anından geriye **son 7 güne** bakar; hedef haftalıktır, aylık raporda çarpılmaz.
- Puan = min(150, biten/hedef × 100) − 5 × (teslimden sonra yazım listesine geri gönderilen makale); en az 0.
  Onaydan revizeye gitmek ceza değildir.
