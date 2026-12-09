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
- Panoda iki ayrı etiket aynı adı taşıyor ("TESETTÜR RİSALESİ"); Seriler bölümü kaldırıldığı için raporda görünmez.
- Paneldeki rapor sayfasının menüdeki adı **"Trello İş Raporu"** (telefonda "İş Raporu"; eski adı "Genel bakış",
  kullanıcı isteğiyle 2026-11-26).
- Rapor sayfası **geniş** (kullanıcı kararı 2026-11-30, SaaS görünümü isteği: "sağda boşluk kalmasın"): en fazla 75rem
  (≈ 1200 px); Ayarlar ve Arşiv 64rem'de kalır (`app/(panel)/layout.tsx` → `has-[.rapor-sayfa]:max-w-[75rem]`). Önceki
  "uzaklaştırılmış gibi küçük ve dar" görünüm (CSS zoom `.rapor-olcek`, 2026-11-26) kaldırıldı.
- Panel ızgarası (yalnızca panel, tek pano; `panelGrid` in `src/report/html.ts`): Özet ve Yazar hedefleri yan yana (1 : 2,
  aynı boyda), Makale aşamaları altta tam genişlikte; raporun alanı 760 px'ten darsa alt alta (container query). Yazar
  hedefi yoksa Özet tam genişlikte. E-posta ve çok panolu rapor tablo düzeninde kalır.
- Sayfanın üstüne **başlık ya da dönem satırı eklenmez** (2026-11-30'da yeniden soruldu, kullanıcı "eklenmesin" dedi;
  raporda tek dönem yok: hedefler 7 gün, aşama süreleri 30 gün). Bir daha önerme.
- Menü (2026-11-30): etkin sekmenin solunda ince vurgu şeridi (telefondaki alt sekmelerde üst kenarda); "Çıkış yap" menüden
  ayrı, en altta. Koyu tema: sayfa #0b0f17, kart #131a26, gömük #0f141e, çizgi #263040 (grafik renkleri değişmedi).
- Rapor **dikeyde sıkıştırılmış** (kullanıcı isteği 2026-11-26: "satırlar arası boşlukları al, boydan sıkıştır";
  panel ve e-posta, `src/report/html.ts`): satır yükseklikleri 1,25–1,35; kart içi 16/14 px, kartlar arası 10 px,
  grafik satırları 4–5 px, yazar satırları 10/8 px, yazar halkası 48 px. Yazı boyutları ve yatay boşluklar aynı.
  Boşlukları yeniden açma (2026-11-30'da genişletirken de kullanıcı "sıkı kalsın" dedi).
- Mobil uygulama PWA olarak yapıldı (kullanıcı kararı; Expo/mağaza uygulaması yok). Oturum çerezi 7 gün.

## Kod ve doğrulama

- Node 24, TypeScript, Next.js 16 (App Router), React 19, Tailwind 4, Neon/pg, testler `node:test` + tsx.
- Rapor hesabı `src/report/analyze.ts`, HTML/düz metin `src/report/html.ts`, yazar puanı `src/report/writers.ts`,
  ayarlar `src/config.ts`.
- E-posta HTML'i tablo tabanlı ve satır içi stilli; Gmail sınırı nedeniyle **95 KB** altında kalmalı
  (`MAX_EMAIL_BYTES`; aşılırsa `renderWithinBudget` kademeli kısaltır).
- Renkler dataviz doğrulayıcısından geçmiş seri renkleri (`app/globals.css`: `--color-series-1..3`, `--color-series-other`).
- Gerçek veriyle kontrol: yerel `.env` Trello anahtarlarını içerir; `npm run preview` göndermeden gerçek rapor üretir.
  Panel görünümünü telefon genişliğinde (375 px) ve koyu temada kontrol et. Panel HTML'ini Next.js dışında (statik
  sayfada) önizlerken `:root{--font-inter:…}` tanımla ve `-webkit-text-size-adjust:100%` ver: `--font-sans`
  `var(--font-inter)`'a dayanır, tanımsızsa bütün `font:` kısaltmaları geçersiz olur ve yazılar 16 px serif görünür.
  Taşmayı `innerWidth` ile değil `scrollWidth > clientWidth` ile ölç (telefon taklidinde innerWidth içerikle büyür).
- Bu bilgisayarda bellek az: testleri dosya dosya çalıştır. `archive` ve `panel-report` gömülü WASM veritabanı (pglite)
  açar; boş bellek düşükse "WebAssembly.Memory(): could not allocate memory" ile düşer ya da takılır (kod hatası değil).
  Önizleme sunucusunu ve tarayıcı sekmesini kapatıp yeniden çalıştır; bunlara `--max-old-space-size` verme.
- Windows'ta dosyalar CRLF; düzenleme betikleri satır sonlarını korumalı.

## Rapor: kullanıcı kararları (2026-11)

Bölümler: **Özet**, (yazar hedefi varsa) **Yazar hedefleri**, **Makale aşamaları** (eski adı "Makaleler nerede?",
kullanıcı isteğiyle 2026-11-26 değişti). **Seriler** bölümü kullanıcı isteğiyle kaldırıldı (2026-11-29, "buna gerek
yok"; geri getirme; seri sayıları analizde ve arşivde kalır).

Kullanıcı isteğiyle kaldırılanlar (geri getirme): **en üstteki başlık bandı** (dönem, rapor adı, pano, "Yayında %…"
rozeti; panel, e-posta ve düz metin; 2026-11-26), panel sayfasının **başlığı ve "Son güncelleme" satırı** (yalnızca
yenilenirken kısa durum satırı kalır), **"Kişiler" bölümü** (2026-11-26, "ona gerek yok"; önce sadeleştirilip
"Yayına alındı" sütunu çıkarılmıştı), "Yayına alınanlar" listesi, "Bu raporda" içindekiler satırı,
"Makale süreleri", "Dikkat gerekenler", Özet'teki "Öne çıkanlar" kutusu, Yazar hedefleri altındaki "Biten/Puan"
açıklama notu, **bütün bölüm başlıklarının altındaki açıklama yazıları** (Özet, Yazar hedefleri "Son 7 günde … kim
haftalık hedefini tutturdu", Seriler "Her serinin … yüzde kaçı yayında"; düz metindeki karşılıkları dahil; 2026-11-26),
Yazar hedefleri üstündeki **üç kutu** (yazar sayısı, hedefini tutan, ortalama puan; 2026-11-26), "Makale aşamaları"
üstündeki **"Dikkat isteyen (yazar atanmış N makaleden)" kutusu** (2026-11-26), üstteki kural notu, alttaki tanım notu ve "Nerede
takılıyorlar?" / "Makale makale…" ara başlıkları. "Makale aşamaları" bölümündeki projelere göre makale kartları
(bekleme ve "geri gönderildi" etiketleri, "Son hareket" satırı, zaman çubuğu, toplam süre) ve aşama başına sayı
grafiği 2026-11-25'te tek uyarı grafiğiyle değiştirildi. Grafiğin altındaki "En son atamadan bu yana" tablosu
2026-11-26'da kaldırıldı (grafikle iki ayrı gün sayısı kafa karıştırıyordu). **Uyarı grafiğinin kendisi de kaldırıldı**
(2026-11-30, kullanıcı ekran görüntüsüyle "bu bölümü kaldır"; renk anahtarı, izlenen aşama grupları, grup ortalamaları,
makale satırları; panel, e-posta, düz metin; geri getirme). Bölümde yalnızca "Ortalama kalma süresi" karşılaştırması kalır.

### Makale aşamaları (eski adı "Makaleler nerede?")

Bölümde yalnızca aşağıdaki "Ortalama kalma süresi" var. Uyarı grafiği 2026-11-30'da kaldırıldı; aşağıdaki kurallar
analizde (`articles`, `stale`, `totals.stale`, arşiv) geçerli, raporda gösterilmez. Grafik geri istenirse bu kurallarla
kurulur (git geçmişinde `waitChart`, `problemArticles`).

- Sınırı dolduran: **yazar atanmış** ve **izlenen bir aşamada sınırı dolduran** makaleler (kullanıcı kararı
  2026-11-25): Makaleye Başlananlar **7 gün**; İç Onay, İstanbul Onay, Yayın Öncesi SEO Ayarları **15 gün**.
  Ayar: `WATCH_STAGES` (varsayılan `Başlanan=7,İç Onay=15,İstanbul Onay=15,Yayın Öncesi SEO=15`; Vercel'de tanımlı değil).
- **Yayına Hazır izlenmez** (kullanıcı önce ekletti, sonra tamamen çıkarttı).
- **Kartta şu an kimse yoksa** (yazar kendini çıkardıysa) makale kimsede değildir: sayacı işlemez, bölüme (grafik,
  düz metin) girmez; yoksa yazarda sorun varmış gibi görünür (kullanıcı kararı 2026-11-26).
  Biri yeniden atanırsa teslimden önceki
  aşamalarda sayaç atandığı andan başlar.
- Diğer aşamalardakiler ve yalnızca geri gönderilmiş olanlar gösterilmez.
- Bölüm: renk anahtarı ("Makaleye Başlananlar 7+ gün") ve uyarı grafiği ("Dikkat isteyen" kutusu kaldırıldı); **her izlenen aşama
  ayrı grup** (kullanıcı isteği 2026-11-26), hat sırasıyla: Makaleye Başlananlar, İç Onay, İstanbul Onay, Yayın Öncesi
  SEO. Grubun başlığında aşama ve makale sayısı, kendi ölçeğinde grafiği ("Sınırı dolduran makale yok." boşsa). Her
  makale bir satır, grup içinde en uzun bekleyen önce; adın altında **yalnızca en son kimde** (aşama grubun
  başlığında; satırda tek kişi, tek aşama), sağda **kaç gündür o aşamada**. E-posta kısaltması grup başına. Önceki
  "Makaleye Başlananlar / Diğer aşamalar" ikili gruplaması bunun yerine geçti.
- "En son kimde" (`CardRef.holder`): karta **en son eklenen** ve hâlâ kartta olan kişi, kim olursa olsun (yazar
  seçimine bakılmaz; Kontrol Seo en son eklendiyse Kontrol Seo görünür). Ekleme okunan geçmişte yoksa en uzun yazan,
  yazar yoksa karttaki ilk kişi. Kullanıcı kararı (2026-11-25): "en son hangi aşamada ve kimdeyse onu göstersin";
  yazarla sınırlamayı **bir daha önerme**.

### Ortalama kalma süresi (kullanıcı isteği 2026-11-29)

- Grup başlığındaki ortalama (`İç Onay · 9 makale · ort. 34,9 gün`) uyarı grafiğiyle birlikte kaldırıldı (2026-11-30).
- Bölümün tek içeriği karşılaştırma: "Ortalama kalma süresi · son 30 günde aşamadan çıkanlar" ve
  her aşama bir satır: ad, çubuk, ortalama gün (`stageDwell` in `analyze.ts`, `dwellRows`/`dwellText` in `html.ts`).
  Kullanıcı kararı 2026-11-30: **son bir ay (30 gün)** (`DWELL_WINDOW_DAYS`; önce 90 gündü). Eski arşiv kaydı kendi
  dönemini yazar ("son 90 günde"). Her geçiş ayrı; girişi geçmişten eski ve bir dakikadan kısa (yanlış taşıma) kalışlar
  girmez; arşivlenen ve yayına alınanlar dahil.
- **Satırlar ortalaması kısadan uzuna sıralı** (kullanıcı isteği 2026-12-09; eşitlikte hat sırası; `byShortest` in `html.ts`; panel,
  e-posta, düz metin). Önceden hat sırasıydı.
- **"En uzun bekleme: … · ort. … gün" satırı kaldırıldı** (kullanıcı isteği 2026-12-01, "bunu yazmana gerek yok";
  panel, e-posta, düz metin; geri getirme). Satırdaki amber **"En uzun" rozeti de kaldırıldı** (kullanıcı isteği
  2026-12-01; `slowestStage` silindi; geri getirme): en uzun aşama yalnızca çubuğun boyundan anlaşılır.
- **Gün sayıları küsuratsız** (kullanıcı isteği 2026-12-01: "ondalıksız sayı olsun"): `durationText` ile en yakın tam
  güne (60,5 → 61), bir günden kısaysa "1 günden az"; analiz ve arşiv `avgDays`'i 0,1 güne yuvarlı tutar.
- (Geçmiş) "En uzun" seçiminde önceden Transkript ve 3'ten az geçişli aşamalar seçilmiyordu; Transkript en uzun çubukken satır Makaleye Başlananlar'ı
  gösterdi ve kullanıcının kafası karıştı. Transkript'i ya da az geçişli aşamaları dışlamayı **bir daha önerme**.
- Kullanıcı kararı (2026-11-30): **geri dönüş yeni iş gibi sıfırdan sayılır**, her aşamada (revizeden dönen makalenin
  İç Onay'a ikinci girişi ayrı iş; önceki kalışın üstüne eklenmez). **Atama süreye eklenmez**, sayacı bölmez: süre
  aşamaya girişten çıkışa kadar. Ortalama işlerin ortalaması. Test: "geri dönüş yeni iş gibi sıfırdan sayılır".
  Gerçek veride bağımsız hesapla birebir aynı çıktı (90 ve 30 günle, 2026-11-30).
- **Her aşamada süre yazarın karta eklendiği andan başlar** (kullanıcı kararı 2026-12-09:
  3 Kasım'da toplu taşınan ~17 kart yazarı beklerken 16–36 gün sayılıp ortalamayı 16 güne çıkarıyordu; atamadan sayınca
  ≈ 3 gün). Aşamaya giriş ile çıkışta kartta olan yazarın (panelde seçilen yazarlar; seçim yoksa herkes) son eklenişinden
  yeni olan başlangıçtır; çıkışta kartta yazar yoksa kalış ortalamaya girmez. **Aynı gün kullanıcı "hepsine uygula"
  dedi: kural bütün aşamalara uygulanır** (önce yalnızca yazım aşamasındaydı; Transkript 400 gün → ≈ 0, Revize 10→13,
  İstanbul Onay 27→8). Aşamaya girişten değil, atamadan sayılır. `writerStart` in `analyze.ts`.
- Satırın altındaki iş sayısı ve panelde üzerine gelince açılan açıklama **kaldırıldı** (kullanıcı isteği 2026-11-30,
  "iş sayısını yazdırmana gerek yok"; panel, e-posta, düz metin; geri getirme). Sayılar analizde ve arşivde kalır.
- Özet'teki "Öne çıkanlar" kutusu yine kaldırılmış durumda; raporda "En uzun bekleme" ya da "En uzun" yazısı hiçbir yerde yok.
- Gerçek panoda son 30 gün (2026-11-30): Transkript 60,5 (en uzun bekleme); Yayına Hazır 24,2; İstanbul Onay 22,7;
  Yayın Öncesi SEO 17,4; Makaleye Başlananlar 10,9; İç Onay 10; Revize 9,2 gün.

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

### Özet

- Özet **yayındaki pay grafiğidir** ("Yayında: 82 / 213 makale", yüzde ve çubuk; kullanıcı isteği 2026-11-26); altında tek
  satır "141 makale yayına hazırlanıyor" (`totals.active`; kullanıcı kararı 2026-11-30; panel, e-posta, düz metin).
  Kaldırılanlar (geri getirme): dört kutu (Yayına alındı, İlerledi, Geri gönderildi, Uzun süredir bekliyor), önceki
  döneme göre değişim okları, "Oklar … değişimi gösterir" notu ve başlığın altındaki "Makalelerin ne kadarı canlı
  yayında" alt yazısı. Sayılar yine hesaplanır; arşive ve e-postanın konu
  satırına ("4 makale yayına alındı, 13 makale ilerledi") yazılır.

### Yazar hedefleri ve puan

- **Puan raporda gösterilmez** (kullanıcı isteği 2026-11-29: "atanan hedeften kaç tanesini gerçekleştirdiğini görmemiz
  yeterli"; panel, e-posta, düz metin; Ayarlar'daki puan açıklaması da çıktı). Geri gönderilen sayısı, puan cezası ve
  "Biten: …" / "Geri gönderilen: …" satırları da kaldırıldı (geri getirme). Puan yine hesaplanır ve arşive yazılır.
- Her yazar **bir kart, kartlar yan yana tek satırda ve eşit yükseklikte** (kullanıcı isteği 2026-11-29): ad, öne çıkan
  **"yazılan / hedef"** oranı (büyük, durum renginde) ve ince ilerleme çubuğu; sıra hedefin tamamlanma oranı. **Yüzde,
  halka ve "Hedef tuttu" yazısı yok** (kullanıcı isteği 2026-11-29; düz metinde de yok; geri getirme). Durum rengi kartın
  üst kenarında da (3 px); durum rozeti/yazısı istenmedi (kullanıcı kararı 2026-11-30: yalnızca renk). **Panelde karta
  tıklayınca** kartların altında **yalnızca o yazarın** bu hafta biten makaleleri açılır; başka karta tıklamak öncekini,
  aynı karta yeniden tıklamak listeyi kapatır (betiksiz: aynı gruptaki gizli radyo düğmeleri ve etiketler, CSS; seçili
  kartın vurgulu kopyası "hiçbiri" düğmesinin etiketi; `writerCards` in `src/report/html.ts`). E-postada yalnızca kartlar.
  Dar ekran (2026-11-29 düzeltmesi): ad `overflow-wrap:break-word` (anywhere değil; "Muhamme|d" diye bölüyordu), panelde
  kart dikey esnek kutu ve oran/çubuk `margin-top:auto` ile altta; mobileCss `.yz-p/.yz-n/.yz-k`. 320–1440 px arası ölçüldü.
- Yazarlar panelde "Yazarları seç" ile işaretlenir (Trello verisi yazarı ayırt edemez; Kontrol Seo çoğu karta ortak atanır).
- "Biten" = makalenin yazım/transkript listesinden Makale Revize'ye ya da onay aşamalarına **ilk** girişi; revizeye
  gitmek görevin tamamlanması sayılır. Kart **doğrudan İç Onay'da ya da Revize'de açılırsa** açıldığı an sayılır (kullanıcı
  kararı 2026-12-01; Mehmet Dulkadir sure makalelerini böyle açıyor). Yeniden teslimler (revizeden onaya dönüş dahil)
  sayılmaz: **her makale bir kez, yazıldığı haftada** (kullanıcı kararı 2026-12-01: revizyondan dönüşü de iş saydırdı,
  Mehmet bu hafta 3 görününce "bu sağlıklı olmadı, yazdığı makaleler sayılsın" dedi ve geri alındı). Revizyonu ya da
  yeniden ilerletmeyi iş saymayı **bir daha önerme**. "Nerede kart açarsa açsın" = kart transkriptte, yazımda ya da
  doğrudan İç Onay'da açılsa da makale ilk ilerletildiğinde (ya da teslim alanında açıldığında) bir kez sayılır. Teslim anında karta atanmış kişiye sayılır; o anda kartta kimse yoksa teslimden sonraki **24 saat içinde**
  karta eklenene (`LATE_ASSIGN_MS`). Kartı açana ya da taşıyana yazılmaz.
- Hafta **takvim haftası: Pazartesi 00:00 – Pazar 24:00** (İstanbul; kullanıcı kararı 2026-12-01; `writerWeek` in
  `src/schedule.ts`). **Panel bu hafta** (Pazartesi sıfırlanır), **e-posta biten hafta** (kullanıcı seçimi; Pazartesi
  giden e-posta önceki haftanın son durumu; `run.ts`: `o.panel ? 'current' : 'previous'`). Önceki "rapor anından geriye
  son 7 gün" kuralı bunun yerine geçti. Hedef haftalıktır, aylık raporda çarpılmaz.
- Gerçek veride doğrulandı (2026-12-01): 23–29 Kasım haftası Onur Yılmaz 3, Eren Aksu 2, Mehmet Dulkadir 2 (Zilzal,
  Adiyat; önceden 0), Muhammed Alan 2 (doğrudan İç Onay'da açtığı Siyer 21 dahil).
- **Devreden hedef** (kullanıcı kararı 2026-12-06): haftanın eksik kalanı sonraki haftanın hedefine eklenir ve
  **birikerek** devreder (hafta hedefi = sabit hedef + devreden; eksik = hedef − yazılan). **Fazla yazılan devretmez**
  (devreden 0'ın altına inmez). Devir **30 Kasım 2026 haftasından** başlar (`CARRY_FROM` in `src/report/writers.ts`).
  Geçmiş haftalar **o haftada geçerli hedefle** hesaplanır: panelde hedef değişince ayarlara o haftadan geçerli kayıt
  eklenir (`writerTargetHistory`, `nextTargetHistory` in `src/settings.ts`); geçmiş yoksa bugünkü hedef. Kartta hedef
  devredenle birlikte, altında amber "4 + 2 devreden" satırı (bir yazarda devreden varsa satırın yeri bütün kartlarda
  ayrılır); düz metinde "(4 + 2 devreden)". Panel bu haftanın hedefini (devredenle), e-posta biten haftanınkini gösterir.
- Puan = min(150, biten/hedef × 100) − 5 × (teslimden sonra yazım listesine geri gönderilen makale); en az 0. Hedef
  devredenle birlikte haftanın hedefidir.
  Onaydan revizeye gitmek ceza değildir.
- Makale, karta **üye olarak atanmış** kişiye sayılır; rapor kartı açan ya da taşıyanı yazar saymaz. Mehmet Dulkadir
  (Sureler) kartlara kendini eklemediği için raporda 0 görünüyordu (2026-11-26); kullanıcı "kendini eklesin" dedi,
  raporda "kimsesiz kartı teslim edene yaz" çözümünü istemedi. **Bir daha önerme.** 2026-12-01: kendini ekliyor ama
  teslimden birkaç dakika sonra; bu yüzden 24 saat içinde kendini ekleyen sayılır (teslim edene değil, kendini ekleyene).

## Kendi pano sistemi (büyük proje, başladı 2026-12-09)

Kullanıcı kararı: Trello'nun yerine geçecek, bütün süreç bu yazılımda izlenecek bir pano sistemi. Onaylanan plan ve
kararlar (bir daha sorma):
- **Geçiş kademeli, tek yönlü:** aşama 2–5'te gerçek kaynak Trello kalır, yeni sistem onu yansıtır; çift yönlü senkron
  yok. Aşama 6'da kaynak anahtarı (`DATA_SOURCE=internal`) çevrilir ve Trello bırakılır.
- **İlk sürüm kapsamı:** pano, liste, kart, sürükle-bırak; üyeler, etiketler, teslim tarihi; yorum, kontrol listesi,
  ek dosya; bildirim ve @anma. **Roller yok** (küçük ekip, herkes her şeyi görür/düzenler; kişi başına hesap, parolayı
  kişi kendisi belirler, Claude parola/anahtar girmez).
- **Trello'ya hiçbir şekilde müdahale edilmez** (kullanıcı kararı 2026-12-10): yalnızca okunur (GET), hiçbir yazma/
  değiştirme çağrısı yapılmaz; veri tek yönlü kendi sistemimize çekilir ve senkronize edilir. Uygulamadaki düzenlemeler
  (kart taşıma vb.) Trello'ya gitmez; bu yüzden **kart taşıma, geçiş gününe kadar kapalı** kalır (aksi hâlde günlük senkron
  değişikliği geri alırdı). Pano ekranı o zamana kadar Trello'nun yansıması olarak salt okunur; düzenleme geçişle açılır.
- **Her aşama ayrı onaylanır, test edilir, canlıya çıkar;** Trello raporu hiçbir noktada bozulmaz.
- Anlık güncelleme yok (Vercel): birkaç saniyelik yoklama. Ek dosyalar için Vercel Blob önerildi (anahtarı kullanıcı girer,
  aşama 4'te). E-posta bildirimi Resend'e bağlı (ertelenmişti): aşama 5'te önce uygulama içi bildirim.
- Sürükle-bırak için tek paket (dnd-kit) eklenebilir; parola özeti için Node `crypto`. Başka paket yok.

**Aşamalar:** 1 Temel (tablolar, görüntü üreticisi, rapor kaynağı seçimi) ✔ · 2 Trello'dan aktarım ve senkron (hareket
geçmişi dahil; iki kaynaktan rapor karşılaştırması, fark sıfır olmadan ilerleme) ✔ (Neon'da doğrulandı, fark yok) · 3 Pano ekranı ✔ (salt okunur, Trello'dakiyle aynı görünüyor; kullanıcı doğruladı) · 4 Kart detayı ✔ (kullanıcı doğruladı) · 5 Hesaplar ve bildirim (kod tamam) · 5 Hesaplar
ve bildirim · 6 Geçiş.

**Mimari (aşama 1):** rapor Trello'nun BoardSnapshot'ını kullanır; yeni sistem aynı sözleşmeyi Neon'daki tablolardan üretir
(`src/store/board-store.ts`: `loadSnapshot`, `importSnapshot`, `newId`; `Repository.boardSnapshot/importBoard`), böylece
analiz, süreler ve yazar sayımı hiç değişmez. Tablolar: boards, board_lists, members, board_members, labels, board_cards,
card_members, card_labels (`ord` = eklenme sırası, "en son kimde" için önemli), card_actions (Trello biçiminde hareketler).
Kimlikler Trello gibi 24 hane, ilk 8 hane Unix saniyesi (analiz oluşturulma anını kimlikten okur). `DATA_SOURCE=internal`
(varsayılan `trello`) raporun verisini tablolardan alır. Gidiş-dönüş testi (`test/board-store.test.ts`): örnek pano
yazılıp okununca analiz ve yazar sayımı birebir aynı. Şema yerelde PGlite (gerçek Postgres) ile doğrulandı; Neon'a ilk
bağlanışta `CREATE TABLE IF NOT EXISTS` ile kendiliğinden kurulur.

**Aşama 2 (aktarım ve karşılaştırma):** `src/store/trello-import.ts`: `importFromTrello` (Trello'dan tam geçmişle okur, Neon'a yazar;
yayına-alma penceresi 90 gün; tekrar çalıştırmak güvenli; Trello'da görünmeyen/arşivlenen kart kopyada kapanır) ve
`compareSources` (aynı seçeneklerle iki kaynaktan analiz + yazar sayımı üretip bölüm bölüm karşılaştırır). Panelde
**Ayarlar → "Trello'dan geçiş" (`/gecis`)**: "Trello'dan aktar" ve "Raporları karşılaştır" düğmeleri (yalnızca giriş yapmış kişi);
`/api/sync` (CRON_SECRET, günde bir 05:30; Hobby planda da çalışsın diye günlük) aynı aktarımı yapar. Pano, TRELLO_BOARD_IDS'teki
**kısa kimlikle** (`HxS6sOQw`) tanımlı ama Trello uzun kimliği döndürür: kopya uzun kimlikle saklanır, okurken url'deki
`/b/<kısa kimlik>` ile de bulunur. **Gerçek veride doğrulandı (2026-12-10, yerel Postgres):** 248 kart + 2.021 hareket
aktarıldı; kopyadan üretilen analiz ve yazar sayımı (bu hafta, biten hafta) Trello'dan canlı okunanla birebir aynı (7 aşama,
138 makale, 4 yazar; fark yok). **Neon'da doğrulandı (2026-12-10):** kullanıcı canlı panelde aktardı ve karşılaştırdı, sonuç "Fark yok"; aşama 2 bitti.

**Aşama 3 (Pano ekranı, salt okunur):** menüde ve telefon sekmelerinde "Pano" (`/pano`; `app/(panel)/pano/`). Listeler yan yana sütun,
kartlar `pos` sırasıyla (aktarım artık Trello'dan `pos` alanını da çeker), etiket renkleri, teslim tarihi (gecikmiş kırmızı,
tamamlanmış yeşil), üye baş harfleri, bölüm başlığı kartları ayraç; arama ve kişi süzgeci (istemci tarafı, Türkçe büyük/küçük
harf). Kart bağlantısı Trello'ya gider; **uygulamada düzenleme, taşıma ya da Trello'ya yazma yok** (test bunu denetler).
Hafif sorgu `loadBoardView` (hareket geçmişi yok). Sayfa genişliği `has-[.pano-sayfa]:max-w-none`. Gerçek veride (13 liste,
247 kart) masaüstü ve telefonda doğrulandı. **Sürükle-bırak ve kart düzenleme geçiş gününe kadar yapılmaz.**

**Aşama 4 (Kart detayı, salt okunur):** Pano'da karta tıklayınca pencere (`card-dialog.tsx`): açıklama, kontrol listeleri (ilerleme
çubuğu), ekler (Trello bağlantısı; **dosya kopyalanmaz**, yükleme geçişe kadar kapalı), yorumlar (yazar adıyla; panodan ayrılmış
üyelerin adı da Trello'dan gelir), "Trello'da aç". Kartta rozetler: açıklama ≡, yorum, ek, kontrol listesi. Aktarım artık
`CardDetails`'i de okur (`fetchCardDetails`: kartlar+ekler, kontrol listeleri, sayfalı yorum hareketleri; yalnızca GET; testle
denetlenir) ve her aktarımda panonun detaylarını **yeniler** (silinen yorum/ek kopyadan da gider). Sunucu eylemi
`cardDetailAction` yalnızca okur (giriş şart). Tablolar: card_comments (author), card_checklists, checklist_items, card_attachments;
açıklama board_cards.description. Yorumlar Trello'daki gibi markdown ham metin olarak gösterilir (biçimlendirme yok). Gerçek
veride (2026-12-10): 224 kartın açıklaması, 104 kartın yorumu (236 yorum, 13 yazar), 6 ek, kontrol listesi yok; aktarım ≈ 14 sn.

**Aşama 5 (Hesaplar ve bildirim):** kullanıcı kararları (2026-12-10): hesaplar **davet bağlantısıyla** açılır (e-posta yok, Resend ertelendi);
bildirim türleri **@anma, karta atanma, kartıma yorum, teslim tarihi yaklaştı/geçti**; veri **pano açılınca arka planda yenilenir**.
- **Hesap:** her hesap bir Trello üyesine bağlı (`accounts.member_id`); giriş = Trello kullanıcı adı + davetle belirlenen parola; kullanıcı adı
  boşsa yönetici şifresi (ADMIN_PASSWORD) çalışmaya devam eder. Parolayı **kişi kendisi belirler** (`/davet/<anahtar>`, en az 8 karakter,
  scrypt özeti; yönetici ve Claude görmez, günlüğe yazılmaz). Davet: 32 bayt rastgele anahtar, veritabanında yalnızca sha256 özeti,
  tek kullanımlık, 7 gün; yeni davet öncekini geçersiz kılar (aktif hesapta "şifreyi sıfırlat"). Oturum: ayrı çerez `tr_hesap`
  (`hesapKimliği.bitiş.imza`, ADMIN_PASSWORD'den türeyen anahtarla; yönetici çerezi ve hesap çerezi birbirinin yerine geçmez; yönetici
  şifresi değişince hepsi düşer). Hesap kapatılınca açık oturum da düşer (`currentUser` veritabanına bakar). Giriş hatası hangisinin
  yanlış olduğunu söylemez; var olmayan kullanıcıda da sahte doğrulama yapılır (süre farkı sızmasın).
- **Yetki:** roller yok (herkes her sayfayı görür), **tek istisna Hesaplar (`/hesaplar`) yalnızca yönetici** (davet üretir/hesap kapatır;
  Ayarlar sayfasında bağlantı). Bildirimler kişiye özel; menüdeki zil ve rozet yalnızca kişi hesabıyla girenlerde.
- **Bildirim üretimi** (`src/store/notifications.ts`): her Trello aktarımında, aktarım öncesi/sonrası farkından: yeni yorum → anılana
  `mention`, kartın diğer kişilerine `comment` (anılan ikinciyi almaz; kendini anma, @card/@all sayılmaz); yeni (kart,üye) çifti → `assigned`;
  teslimine <48 saat kalan ya da son 14 günde geçmiş, tamamlanmamış açık kart → `due_soon`/`overdue`. İlk aktarımda (pano daha önce
  aktarılmamışsa) yorum/atama bildirimi üretilmez (geçmiş boğmasın). (üye, tür, ref) tekil: aynı olay iki kez bildirilmez. 60 gün saklanır.
  Uygulamada yazma olmadığı için kendi eylemlerimizden bildirim yok. Bildirime tıklayınca `/pano?kart=<id>` kartın detayını açar.
- **Tazelik:** Pano ve Bildirimler açılınca son aktarım 10 dakikadan eskiyse yanıttan sonra arka planda Trello'dan yenilenir
  (`app/_lib/refresh.ts`: `after()`, `trello-sync` kilidi; yalnızca okuma); günlük 05:30 `/api/sync` de duruyor. Sayfa yenilenmeden yeni veri görünmez.
- Dosyalar: `src/web/password.ts`, `src/store/accounts.ts`, `src/store/notifications.ts`, `app/_lib/{auth,db,refresh}.ts`,
  `app/giris`, `app/davet/[token]`, `app/(panel)/{hesaplar,bildirimler}`. Tablolar: accounts, account_invites, notifications.
  Testler: accounts, notifications (PGlite) ve pwa (kaynak denetimi). **Canlıda hesap açma akışı henüz denenmedi** (Neon'da ilk kez çalışacak).
