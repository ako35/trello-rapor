# Trello Rapor

Makale üretim panosunu (transkriptten canlı yayına kadar listeler) okuyup bir HTML raporu üretir: bu dönem yayına alınan, aşama ilerleyen ve revizyona dönen makaleler, aşamalardaki birikme ve bekleme, seri ve kişi bazında durum. Raporu seçilen gün e-postayla gönderir, Neon'da arşivler ve önceki dönemle karşılaştırır ("geçen haftaya göre ▲3"). Gönderim takvimi, alıcılar ve rapor ayarları **yönetim panelinden** değiştirilir; raporlanacak pano `TRELLO_BOARD_IDS` ortam değişkeninde durur.

Proje Trello'ya yalnızca **okuma** yapar; hiçbir şeyi değiştirmez.

| Parça | Ne yapar |
|---|---|
| **Yönetim paneli** (Next.js) | **Trello İş Raporu** sayfasında (menüdeki eski adı "Genel bakış") raporun gerçek veriyle güncel hâli (sayfa geniş: en fazla 75rem ≈ 1200 px, sağda boşluk kalmaz; Ayarlar ve Arşiv 64rem'de kalır; kullanıcı isteği 2026-11-30, `app/(panel)/layout.tsx` → `has-[.rapor-sayfa]`. Önceki "uzaklaştırılmış gibi küçük ve dar" görünüm (CSS zoom, 2026-11-26) kaldırıldı. Geniş alanda **Özet ve Yazar hedefleri yan yana** (1 : 2, aynı boyda), Makale aşamaları altta tam genişlikte; raporun alanı 760 px'ten darsa (telefon, dar pencere) kartlar alt alta. Bu ızgara yalnızca panelde ve tek panoda; e-posta tablo düzeninde kalır. Rapor dikeyde sıkıştırılmış kalır: satır aralıkları ve kart, başlık, satır arası boşluklar dar, yazı boyutları aynı. Sol menüde etkin sekmenin solunda ince vurgu şeridi, telefondaki alt sekmelerde üst kenarda; "Çıkış yap" menüden ayrı, en altta. Koyu temada sayfa zemini #0b0f17, kartlar #131a26; grafik renkleri değişmedi. Sayfanın üstüne başlık ya da dönem satırı eklenmez (kullanıcı kararı 2026-11-30)); rapor ayarları (gönderim takvimi, alıcılar, liste adları); arşiv |
| **`/api/report`** | Vercel Cron her gün 09:00'da (İstanbul) çağırır. Gün paneldeki takvime uyuyorsa raporu gönderir. |
| **Worker** (isteğe bağlı) | Vercel yerine kendi sunucunuzda: `npm run start:worker` |

## Raporda neler var?

Pano bir **üretim hattı** olarak okunur: listeler soldan sağa aşamalardır, "yayında" listesi (örn. *Makale Canlı Yayında*) hattın sonudur, etiketler serileri gösterir.

Rapor iki numaralı bölümden oluşur (yazar hedefi tanımlıysa üç: Özet'ten sonra **Yazar hedefleri** gelir ve sonraki numaralar bir kayar). Bölüm başlıklarının altında açıklama yazısı yoktur (kullanıcı isteği 2026-11-26); en üstte başlık bandı ve içindekiler satırı da yoktur.

| Bölüm | Ne gösterir, nasıl hesaplanır |
|---|---|
| 1. Özet | **Yayındaki pay** (kullanıcı isteği 2026-11-26): "Yayında", canlı yayındaki makale sayısı / hattaki ve yayındaki bütün makaleler, büyük yüzde ve 12 px çubuk; altında **kaç makalenin yayına hazırlandığı** ("141 makale yayına hazırlanıyor", hattaki yayına girmemiş makaleler; kullanıcı kararı 2026-11-30; düz metinde de). Sayılar eşit genişlikte (tabular-nums). Başlığın altında alt yazı yok ("Makalelerin ne kadarı canlı yayında" kullanıcı isteğiyle kaldırıldı, 2026-11-26). Kaldırılanlar: dört sayı (Yayına alındı, İlerledi, Geri gönderildi, Uzun süredir bekliyor) ve önceki rapora göre değişim okları; bu sayılar yine hesaplanır, arşive ve e-postanın konu satırına ("4 makale yayına alındı, 13 makale ilerledi") yazılır. |
| 2. Makale aşamaları | (Eski adı "Makaleler nerede?"; kullanıcı isteğiyle 2026-11-26 değişti.) Yalnızca **aşamalarda ortalama kalma süresi** (kullanıcı isteği 2026-11-29). Başlık "Ortalama kalma süresi · son 30 günde aşamadan çıkanlar"; altında her aşama için bir satır: **ortalaması kısa olan önce** (kısadan uzuna; kullanıcı isteği 2026-12-09, eşitlikte hat sırası) aşama adı, aşamanın türünün renginde çubuk (en uzun ortalamaya göre ölçekli) ve ortalama gün. Çubuk renkleri: **Hazırlık** (gri), **Yazım** (mavi), **Revize** (turuncu), **Onay ve yayın hazırlığı** (yeşil); dataviz doğrulayıcısından açık ve koyu temada geçti. Aşama adları emojisiz ve baştaki "Makale" olmadan kısaltılır. Hesap: son bir ayda, yani 30 günde (`DWELL_WINDOW_DAYS`; kullanıcı kararı 2026-11-30, önce 90 gündü) aşamadan çıkan bütün makalelerin (yayına alınan ve arşivlenenler dahil) o aşamaya girişten çıkışa kadar kaldığı süre; Trello hareket geçmişinden çıkarılır. **Her aşamada süre, yazarın karta eklendiği andan başlar** (kullanıcı kararı 2026-12-09; toplu taşınan ya da sırada bekleyen kartlar yazar eklenene kadar sayılmaz; çıkışta kartta yazar yoksa kalış girmez). Her geçiş ayrı bir iş sayılır (kullanıcı kararı 2026-11-30): revizeden ya da başka bir aşamadan geri dönen makalenin sayacı yeni bir işmiş gibi sıfırdan başlar, önceki kalışın üstüne eklenmez; tabloda ortalama bu işlerin ortalamasıdır. Karta kişi atanması süreye bir şey eklemez ve sayacı bölmez: süre aşamaya girişten çıkışa kadardır. Gerçek panoda analizden bağımsız ikinci bir hesapla birebir aynı çıktığı doğrulandı (2026-11-30). Girişi okunan geçmişten eski olan kalışlar, bir dakikadan kısa kalışlar (yanlış taşıma), yayın listesi ve rapor dışı listeler sayılmaz. Son 90 günde çıkışı olmayan aşama tabloya girmez. En uzun bekleyen aşamanın satırındaki amber **"En uzun" rozeti** de kullanıcı isteğiyle kaldırıldı (2026-12-01); en uzun aşama yalnızca çubuğunun boyundan anlaşılır. **Gün sayıları küsuratsız**: en yakın tam güne yuvarlanır (60,5 → 61 gün), bir günden kısa ortalama "1 günden az" yazar (kullanıcı isteği 2026-12-01; analiz ve arşiv 0,1 güne yuvarlı değeri tutar). Tablonun üstündeki **"En uzun bekleme: … · ort. … gün" satırı kullanıcı isteğiyle kaldırıldı** (2026-12-01; panel, e-posta ve düz metin). Satırın altındaki iş sayısı ve panelde çubuğun üzerine gelince açılan açıklama kullanıcı isteğiyle kaldırıldı (2026-11-30); satırda yalnızca aşama, çubuk ve ortalama gün var. Hiç çıkış yoksa "Son 30 günde aşamadan çıkan makale yok.", eski arşiv kaydında "Bu rapor kaydında aşama süreleri yok." yazar; sıfıra bölme olmaz. E-postada ve düz metinde de aynı satırlar var. Başlığın altında soru satırı yok (kullanıcı isteği). **İzlenen aşamada sınırı dolduran makalelerin uyarı grafiği** (renk anahtarı "Makaleye Başlananlar 7+ gün", izlenen her aşama için grup ve grup başlığındaki ortalama, makale satırları, en son kimde ve kaç gündür) **kullanıcı isteğiyle kaldırıldı** (2026-11-30; panel, e-posta ve düz metin). Analiz bu makaleleri, bekleme sayacını (`WATCH_STAGES` sınırları; en son atamadan ya da aşamaya son girişten) ve "en son kimde"yi hesaplamaya ve arşive yazmaya devam eder; "uzun süredir bekleyen" sayısı çok panolu özette kullanılır. E-postada makale listesi kalmadığı için liste kısaltma kademeleri de yok: boyut sınırı aşılırsa (çok pano) doğrudan pano başına özete geçilir. |
| ~~Seriler~~ | Kullanıcı isteğiyle kaldırıldı (2026-11-29: "buna gerek yok"; panel, e-posta ve düz metin). Seri (etiket) sayıları analizde hesaplanmaya devam eder ve arşive yazılır. |

Kullanıcı isteğiyle kaldırılan bölümler: en üstteki başlık bandı (dönem, rapor adı, pano adı ve "Yayında %…" rozeti; 2026-11-26, panel, e-posta ve düz metinden; dönem ve rapor adı e-postanın konu satırında kalır, yayındaki pay Özet'te) ve panel sayfasının başlığı ile "Son güncelleme" satırı (yeni rapor hazırlanırken yalnızca kısa bir durum satırı görünür), "Kişiler" (2026-11-26; kişi başına sayılar hesaplanır ve arşive yazılır ama raporda gösterilmez), dönemde yayına alınan makalelerin ayrı listesi (eski "Yayına alınanlar"; sayısı e-postanın konu satırında kalır), "Makale süreleri" (aşamalarda geçen süre, yazar süreleri) ve "Dikkat gerekenler" (uzun süredir bekleyen, geri gönderilen, teslimi geçen ve yaklaşan makalelerin listeleri; sayıları hesaplanır ve arşive yazılır), Özet'teki "Öne çıkanlar" kutusu (en kalabalık ve en uzun bekleyen aşama, yayına alınanların ortalama süresi, yeni ve atanmamış makaleler). Süreler ve bu listeler yine hesaplanır ve arşive yazılır, ama raporda gösterilmez. "Makale aşamaları" bölümündeki aşama çubukları ve proje kartları da kaldırıldı; bölümde yalnızca uyarı grafiği var. Grafiğin altındaki "En son atamadan bu yana" tablosu da kaldırıldı (grafikle iki ayrı gün sayısı kafa karıştırıyordu). 2026-11-29'da kullanıcı isteğiyle bölüme aşamalarda ortalama kalma süresi eklendi; 2026-11-30'da uyarı grafiği (grup başlıklarındaki ortalamalarla birlikte) kaldırıldı, bölümde yalnızca bu karşılaştırma kaldı.

Uzun listeler ve tablolar e-posta boyut sınırına (Gmail 102 KB'ı aşan iletiyi kırpar) sığacak kadar kısaltılır; kalanı için "+ N makale daha — panoda görün" bağlantısı verilir.

**Sayılmayanlar:**
- **Rapor dışı listeler** (varsayılan: *Onaylanmış Seriler*): makale değil seri kataloğu tutan listeler. `IGNORE_LIST_NAMES` ortam değişkeninden değiştirilebilir.
- **Şablon kartlar** ("Bu kart bir şablondur") ve **bölüm başlığı kartları** (tam boy renkli kapaklı, kimseye atanmamış kartlar; örn. listedeki "FIKIH" başlığı).

Şablondan oluşturulan kartlar da "yeni eklenen" sayılır.

**Dönem:** Haftalık raporda son 7 gün, aylık raporda geçen ayın aynı gününden bugüne kadar (28–31 gün).

### Yazar hedefleri

Raporda her yazar **bir kart**; bütün kartlar **yan yana tek satırda** ve **eşit yükseklikte** (kullanıcı isteği 2026-11-29). Kartta yalnızca yazarın adı, öne çıkan **yazılan / hedef** oranı (büyük, durum renginde: hedefi tutunca yeşil, yarısını geçince turuncu, altında kırmızı; altında "yazılan / hedef" yazısı) ve ince bir ilerleme çubuğu var. Dar ekranda ad 13 px olur ve yalnızca kelime aralarından kırılır; oran, açıklama ve çubuk kartın altına yaslanır, böylece ad kaç satır olursa olsun bütün kartlarda aynı hizada durur (kullanıcının telefon ekran görüntüsündeki "Muhamme|d Alan" bölünmesi ve kaymış oranlar 2026-11-29 tarihinde düzeltildi). Durum rengi kartın **üst kenarında** da (3 px) görünür; durum yazısı ("Hedef tuttu", "Tamamlandı" gibi) yoktur (kullanıcı kararı 2026-11-30: yalnızca renk). Yüzde, halka ve "Hedef tuttu" yazısı kullanıcı isteğiyle kaldırıldı (2026-11-29). Kartlar hedefin tamamlanma oranına göre sıralanır. **Panelde bir karta tıklayınca** kartların altında **yalnızca o yazarın** bu hafta biten makaleleri (Trello bağlantılarıyla) açılır; başka bir karta tıklamak öncekini kapatır, aynı karta yeniden tıklamak listeyi kapatır (kullanıcı isteği 2026-11-29). Panel HTML'i betiksiz gömüldüğü için bu, aynı gruptaki gizli radyo düğmeleri ve etiketlerle yalnızca CSS ile yapılır (seçili kartın vurgulu kopyası "hiçbiri" düğmesinin etiketidir). E-postada tıklama çalışmadığı için yalnızca kartlar görünür; düz metinde her yazar bir satırdır: "Ayşe Yılmaz: 1 / 2 makale". **Puan raporda gösterilmez** (kullanıcı isteği 2026-11-29: "atanan hedeften kaç tanesini gerçekleştirdiğini görmemiz yeterli"); geri gönderilen makale sayısı, puan cezası ve kartlardaki "Biten: …" listesi de kaldırıldı. Puan aşağıdaki kurallarla hesaplanmaya devam eder ve arşive yazılır.

Panelde **Rapor ayarları → Yazar hedefleri** bölümünde önce **Yazarları seç** listesinden yazarlar işaretlenir; hedef satırları yalnızca yazarlar için görünür ve yalnızca onların hedefi kaydedilir (Kontrol, SEO ya da kurum hesapları gibi yazar olmayan pano üyeleri listede çıkmaz). Her yazara haftalık hedef girilir; hedefi boş bırakılan yazar raporda yer almaz. Yazar seçimi hiç kaydedilmemişse hedefi olan kişiler yazar sayılır. Yerel denemede `WRITER_TARGETS` ortam değişkeni de kullanılabilir.

| Kural | Açıklama |
|---|---|
| Biten makale | Makalenin **yazım ya da transkript listesinden** revize listesine (*Makale Revize*) ya da onay aşamalarına (yazım listesinden sonraki ilk onay listesi, örn. *Makale İç Onay*, ve sonrası) **ilk kez** girişi. Kart yazım listesine hiç konmadan **doğrudan** İç Onay'da ya da Revize'de açılırsa açıldığı an teslim sayılır (kullanıcı kararı 2026-12-01; bazı yazarlar makaleyi yazıp kartı doğrudan İç Onay'da açıyor). **Revizeye gitmek görevin tamamlandığı anlamına gelir**: hedefi 3 olan yazarın 3 makalesi de revizeye gittiyse hedef tutmuş olur. Zaten revizede ya da onayda olan makalenin ilerlemesi (örn. revizeden onaya geçiş) ve geri gönderildikten sonra yeniden teslim ikinci kez sayılmaz: **her makale bir kez, yazıldığı haftada** sayılır; revizyon iş sayılmaz (kullanıcı kararı 2026-12-01: kısa süre revizyondan dönüş de sayıldı, sayılar şiştiği için geri alındı). |
| Kime sayılır | Teslim anında karta atanmış kişiye (sonradan el değiştirse de). O anda kartta kimse yoksa, teslimden sonraki **24 saat içinde karta eklenen** kişiye (kullanıcı kararı 2026-12-01: Mehmet Dulkadir kartı İç Onay'a taşıyıp kendini 7 dakika sonra ekliyordu ve makaleleri sayılmıyordu). Kartı açan ya da taşıyan kişiye yazılmaz; kimse eklenmezse makale kimseye sayılmaz. Hedefi olmayan kişiler (örn. kontrol hesapları) puanlanmaz. |
| Hedef ve dönem | Hedef haftalıktır: **takvim haftası, Pazartesi 00:00 – Pazar 24:00** (İstanbul saati; kullanıcı kararı 2026-12-01). **Panel bu haftayı** gösterir: Pazartesi 00:00'da sayım sıfırlanır, o hafta teslim edilen makaleler eklenir. **E-posta biten haftayı** gösterir: Pazartesi giden e-posta önceki Pazartesi–Pazar'ın son durumunu. Rapor sıklığından bağımsızdır (aylık raporda da hedef çarpılmaz). Raporda tarih aralığı ayrıca yazmaz (başlığın altındaki "Son 7 günde (…) kim haftalık hedefini tutturdu" yazısı kullanıcı isteğiyle kaldırıldı, 2026-11-26). |
| Devreden hedef | Kullanıcı kararı 2026-12-06: bir haftada hedefin **eksik kalan kısmı sonraki haftanın hedefine eklenir** ve kapanana kadar **birikerek** devreder (haftanın hedefi = sabit hedef + devreden; örnek: hedef 4, 1. hafta 2 yazıldı → 2. haftanın hedefi 6; 2. hafta 3 yazıldı → 3. haftanın hedefi 4 + 3 = 7). **Fazla yazılan devretmez** (sonraki haftanın hedefi sabit hedefin altına inmez). Devir **30 Kasım 2026 haftasından** başlar (`CARRY_FROM`); önceki haftalar sayılmaz. Her geçmiş hafta **o haftada geçerli hedefle** hesaplanır: panelde hedef değişince o haftadan geçerli kayıt ayarlardaki hedef geçmişine eklenir (`writerTargetHistory`); o hafta hedefi olmayan yazarın devredeni sıfırlanır. Kartta hedef devredenle birlikte yazar, altında "4 + 2 devreden" (panel, e-posta, düz metin; panelde açılan listede "hedef 6 (4 + 2 devreden)"). Yazılan makaleler Trello geçmişinden her hafta için yeniden sayılır. |
| Puan | Hedefe ulaşma oranı × 100 (hedefin tamamı 100, hedef devredenle birlikte), en fazla 150. |
| Ceza | Son 7 günde teslimden sonra (revizeden ya da onaydan) **yazım listesine** geri gönderilen her makale için −5 (makale başına bir kez). Onaydan revizeye gitmek ceza değildir. Puan sıfırın altına inmez. |

Puanlar (raporda gösterilmez) raporla birlikte Neon arşivine (`board_stats.stats`) yazılır. Raporda bu kurallar ayrıca açıklanmaz (kullanıcı isteğiyle bölümün altındaki açıklama notu kaldırıldı). Üstteki üç kutu (yazar sayısı, hedefini tutan, ortalama puan) da kullanıcı isteğiyle kaldırıldı (2026-11-26).

## Kurulum

```bash
npm install
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
```

1. **Panel şifresi:** `ADMIN_PASSWORD` satırına uzun bir şifre yazın.
2. **Trello:** https://trello.com/power-ups/admin adresinde bir Power-Up oluşturun. "API key" sekmesindeki anahtarı `TRELLO_API_KEY` satırına yazın. Aynı sayfadaki "Token" bağlantısıyla bir token üretip `TRELLO_TOKEN` satırına yazın. `npm run boards` erişebildiğiniz panoları kodlarıyla listeler; raporlanacak panonun kodunu `TRELLO_BOARD_IDS` satırına yazın (birden çok pano virgülle).
3. **Neon:** https://console.neon.tech adresinde bir proje açın ve bağlantı dizesini `DATABASE_URL` satırına yazın. Kontrol için `npm run migrate` çalıştırın.
4. **Resend:** Alan adınızı doğrulayıp bir API anahtarı oluşturun. `RESEND_API_KEY` ve `REPORT_FROM` (doğrulanmış alan adından bir adres) satırlarını doldurun.
5. **Kontrol:** `npm run check` çalıştırın. Komut hiçbir şey göndermez; bütün kurulumu denetleyip eksikleri, ne yapılması gerektiğiyle birlikte listeler.
6. `npm run dev` ile paneli açın. Sonra:
   - **Rapor ayarları** sayfasında takvimi ve alıcıları girin. Liste adları ortam değişkenlerindedir: `DONE_LIST_NAMES`, `IGNORE_LIST_NAMES`, `REVISE_LIST_NAMES` (varsayılanlar: *Yayında*, *Onaylanmış Seriler* ve *Revize*); panonuzla eşleşmiyorsa bunları değiştirin.
   - **Trello İş Raporu** sayfasında raporu kontrol edin. Kendinize test göndermek için `npm run send -- --test adres@ornek.com`, ilk raporu hemen göndermek için `npm run send` çalıştırın (ya da takvimi bekleyin).

## Kurulum kontrolü

`npm run check` komutu (bu bilgisayarda çalışır) şunları denetler. Hiçbir şey göndermez, hiçbir şey kaydetmez.

| Alan | Neye bakar |
|---|---|
| Panel ve güvenlik | Panel şifresinin uzunluğu, `CRON_SECRET` biçimi |
| Veritabanı | Neon bağlantısı ve son rapor kaydı |
| Trello | Anahtarın geçerliliği. Her seçili pano için: aşama ve makale sayıları, dönemde yayına alınan / ilerleyen / geri gönderilen, "yayında" listesinin bulunup bulunmadığı (bulunamazsa panodaki liste adlarını gösterir), rapor dışı listeler, sayılmayan şablon ve başlık kartları, atanmamış makale oranı |
| E-posta | Alıcılar, gönderen adres (gmail.com gibi ücretsiz adresler kullanılamaz), Resend'de alan adının doğrulanma durumu, DKIM ve DMARC kayıtları, raporun boyutu (Gmail 102 KB üstünü kırpar) |
| Zamanlama | Otomatik gönderim açık mı, sıradaki gönderim günü |

Bir hata varsa komutun çıkış kodu 1 olur.

## E-posta teslimi: spam'e düşmemek için

1. **Kendi alan adınızdan gönderin.** Resend → Domains'te alan adınızı ekleyip verilen DNS kayıtlarının tamamını girin. Resend genellikle `updates.sirketiniz.com` gibi bir alt alan adı önerir.
2. **DMARC kaydı ekleyin.** Gmail ve Yahoo, DMARC kaydı olmayan alan adlarından gelen e-postaları spam'e atabilir. Başlangıç için `_dmarc` adında bir TXT kaydı: `v=DMARC1; p=none;`. Teslimler düzgün gittiğinde `p=quarantine` yapılabilir.
3. **Test edin.** `npm run send -- --test adres@ornek.com` raporu yalnızca o adrese, konusu "[Test]" ile gönderir; arşive girmez. Şunları deneyin:
   - Kendi Gmail ve Outlook kutunuz, ve telefonunuz.
   - https://www.mail-tester.com: sayfadaki adrese test gönderip spam puanını görün (10/10 hedefleyin).
4. **Alıcılara "güvenilir gönderen" ekletin.** İlk raporlarda alıcıların gönderen adresi kişilerine eklemesi teslimi iyileştirir.

Raporun kendisi teslim için hazırlandı:
- HTML'in yanında düz metin sürümü de gönderilir.
- Görsel, dış dosya ya da betik içermez.
- Telefonda özet kutuları 2×2 dizilir.
- Gmail'in kırpmaması için boyut 95 KB altında tutulur: rapor büyürse kart listeleri kademeli olarak kısaltılır, çok pano seçilirse pano başına özet gösterilir. Bu durumda raporun altında not yer alır.

## Vercel'e yayın

**Bu proje yayında:** https://trello-rapor.vercel.app. GitHub deposu (`ako35/trello-rapor`) Vercel'e bağlı; `main` dalına her gönderim siteyi yeniden yayınlar.

**Ortam değişkenlerini kurmanın en kolay yolu:**

```bash
npm run setup:vercel
```

Komut her değeri tek tek sorar. Gizli değerler ekranda `*` olarak görünür ve Vercel'e "sensitive" olarak kaydedilir. `CRON_SECRET` kendiliğinden üretilir. Sonunda site yeniden yayınlanır ve canlı ayar durumu gösterilir. Bir değeri boş bırakırsanız atlanır (ya da mevcut değer korunur); komutu istediğiniz kadar tekrar çalıştırabilirsiniz. `-- --dry-run` ile hiçbir şey kaydetmeden deneyebilirsiniz.

Elle kurmak isterseniz:

1. Kodu (özel) bir GitHub deposuna gönderin. `.env` dosyası git'e girmez.
2. Vercel → **Add New Project** → depoyu seçin. Next.js otomatik tanınır; bölge (`fra1`) ve Cron `vercel.json` dosyasındadır.
3. **Settings → Environment Variables** (Production) bölümüne şunları ekleyin: `ADMIN_PASSWORD`, `DATABASE_URL` (Neon'un havuzlu/pooled dizesi önerilir), `CRON_SECRET`, `TRELLO_API_KEY`, `TRELLO_TOKEN`, `RESEND_API_KEY`, `REPORT_FROM`. `CRON_SECRET` yalnızca harf ve rakamdan oluşmalı, en az 16 karakter olmalı. Üretmek için PowerShell:
   ```powershell
   -join ((48..57)+(65..90)+(97..122) | Get-Random -Count 32 | ForEach-Object {[char]$_})
   ```
4. Deploy sonrası `https://<proje>.vercel.app/api/health` adresini açın: tüm değişkenler `true` olmalı. Sonra `https://<proje>.vercel.app` adresinden panele girin; pano, takvim ve alıcıları ayarlayın.
5. Otomatik gönderimi elle denemek isterseniz (PowerShell):
   ```powershell
   $h = @{ Authorization = "Bearer <CRON_SECRET>" }
   Invoke-RestMethod https://<proje>.vercel.app/api/report -Headers $h            # bugün gönderim günü değilse: skipped = not-due
   Invoke-RestMethod "https://<proje>.vercel.app/api/report?force=1" -Headers $h  # takvime bakmadan hemen gönderir
   ```

**Zamanlama nasıl çalışır?** Vercel Cron saati değiştirilemez bir şekilde `vercel.json` içindedir: `"0 6 * * *"`, yani her gün 06:00 UTC = 09:00 İstanbul. Her gün uyanan uç nokta, paneldeki takvime (her pazartesi, her ayın 1'i…) bakıp bugün gönderim günü değilse hiçbir şey yapmaz. Böylece takvim panelden değiştirilebilir.
- **Hobby (ücretsiz) planda** Cron günde bir kez çalışabilir; bu kurgu için yeterlidir. Ancak çalışma saati yalnızca saat düzeyinde kesindir: rapor 09:00 ile 09:59 arasında gelebilir.
- Cron yalnızca **Production** deploy'unda çalışır.
- Vercel bir Cron olayını nadiren iki kez iletebilir. Aynı günün raporu Neon'daki kayıt ve kilit sayesinde ikinci kez gönderilmez.

**Hata olursa:** Uç nokta 500 döner ve hata Vercel'in Cron günlüklerinde görünür. Arşivde o gönderim "Hata" olarak, nedeniyle birlikte listelenir. Bu bilgisayardan `npm run send` ile yeniden denenebilir.

## Telefona uygulama olarak yükleme

Panel, telefona kurulan bir web uygulamasıdır (PWA). Mağaza ya da ayrı bir indirme yoktur; her güncelleme bir sonraki açılışta gelir.

- **iPhone / iPad:** Safari'de https://trello-rapor.vercel.app adresini açın → **Paylaş** simgesi → **Ana Ekrana Ekle** → **Ekle**.
- **Android:** Chrome'da adresi açın. Panelin üstünde çıkan **Yükle** düğmesine dokunun ya da Chrome menüsünden (⋮) **Ana ekrana ekle / Uygulamayı yükle**'yi seçin.

Ana ekrandaki "Trello Rapor" simgesi paneli adres çubuğu olmadan, tam ekran açar. Telefonda menü ekranın altındadır (İş Raporu · Ayarlar · Arşiv). Giriş bir kez yapılır; oturum 7 gün sürer. Uygulama 5 dakikadan uzun arka planda kaldıysa dönüşte sayfa kendiliğinden tazelenir. Bağlantı yokken boş ekran yerine "Bağlantı yok" sayfası görünür. Rapor ve ayarlar telefonda saklanmaz; her açılışta sunucudan gelir.

Parçaları: `app/manifest.ts` (uygulama tanımı), `public/sw.js` (çevrimdışı sayfa), `app/_components/pwa.tsx` (kayıt, yükleme önerisi, dönüşte tazeleme). Simgeler `npm run icons` ile üretilir.

## Güvenlik

- Panel tek bir yönetici şifresiyle (`ADMIN_PASSWORD`) korunur. Oturum çerezi `httpOnly` ve imzalıdır, 7 gün geçerlidir. Şifreyi değiştirmek tüm oturumları kapatır. Yanlış şifre denemeleri yavaşlatılır.
- Gizli anahtarlar (Trello token, Resend anahtarı, Neon dizesi) yalnızca ortam değişkenlerinde durur; panelde gösterilmez ve veritabanına yazılmaz.
- `/api/report` uç noktası `CRON_SECRET` olmadan 401 döner. `/api/health` yalnızca hangi değişkenlerin tanımlı olduğunu söyler, değerlerini söylemez.
- Arşivdeki raporlar panel içinde yalıtılmış bir çerçevede (sandbox) gösterilir.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `npm run dev` | Paneli geliştirme modunda açar (http://localhost:3000) |
| `npm run build` / `npm start` | Paneli üretim için derler / çalıştırır |
| `npm run preview` | Gerçek veriyle rapor dosyası üretir (göndermez, arşivlemez) |
| `npm run send` | Raporu hemen gönderir ve arşivler (`-- --force`: aynı günü yeniden gönderir) |
| `npm run send -- --test adres@ornek.com` | Yalnızca o adrese "[Test]" konusuyla gönderir; arşivlenmez |
| `npm run check` | Kurulum kontrolü (Trello, Resend + DNS, Neon, şifreler, takvim) |
| `npm run setup:vercel` | Vercel ortam değişkenlerini sorarak kaydeder ve siteyi yeniden yayınlar |
| `npm run boards` | Token'ın erişebildiği panoları ve kodlarını listeler |
| `npm run migrate` | Şemayı Neon'a uygular ve bağlantıyı doğrular |
| `npm run schema:print` | Şemayı yazdırır (Neon SQL Editor'e yapıştırmak için) |
| `npm run history` | Son 20 gönderimi listeler |
| `npm run icons` | Uygulama simgelerini (PWA) yeniden üretir |
| `npm run dev:worker` / `npm run build:worker && npm run start:worker` | Vercel olmadan, kendi sunucunuzda her gün `REPORT_HOUR`'da çalışan zamanlayıcı |
| `npm test` | Tüm testler (gerçek Postgres/PGlite dahil) |
| `npm run typecheck` | Tip denetimi |

## Veritabanı (Neon)

| Tablo | İçerik |
|---|---|
| `settings` | Panelde kaydedilen ayarlar (takvim, alıcılar, rapor görünümü, liste adları) |
| `report_runs` | Her gönderim: dönem, durum (gönderildi / hata / hazırlanıyor), konu, alıcılar, Resend kimliği, raporun HTML'i |
| `board_stats` | Her gönderimdeki her panonun istatistikleri. Karşılaştırma ve paneldeki grafik buradan okunur. |
| `job_locks` | Aynı raporun çakışan çağrılarını engelleyen kısa süreli kilit |

## Proje yapısı

```
app/                     Next.js yönetim paneli
  giris/                 Giriş sayfası
  (panel)/               Trello İş Raporu sayfası (önizleme ve gönderim dahil), rapor ayarları, arşiv + sunucu eylemleri (actions.ts)
  api/report/route.ts    Otomatik gönderim uç noktası (Vercel Cron)
  api/health/route.ts    Ayar durumu (hangi ortam değişkenleri tanımlı)
  _components/ _lib/     Ortak bileşenler, oturum ve panel yardımcıları
  manifest.ts            Telefona kurulan uygulamanın tanımı (simgeler public/icons, app/icon.png, app/apple-icon.png)
public/sw.js             Hizmet çalışanı: bağlantı yokken bilgi sayfası (içerik önbelleğe alınmaz)
src/                     Rapor motoru (panelden ve komut satırından kullanılır)
  config.ts              Ortam değişkenleri ve doğrulama
  settings.ts            Panel ayarları: form doğrulama, .env üzerine uygulama
  schedule.ts            Takvim: gönderim günü mü, dönem uzunluğu, sonraki gönderimler
  trello/                Trello REST istemcisi (yalnızca okuma) ve veri modeli
  report/                İstatistikler ve e-posta HTML şablonu
  mail/resend.ts         Resend ile gönderim
  db/                    Neon bağlantısı, şema, sorgular
  run.ts                 Akış: kilit → Trello → analiz → karşılaştırma → gönderim → arşiv
  serverless.ts          /api/report mantığı (CRON_SECRET doğrulaması)
  web/session.ts         Panel oturumu (imzalı çerez)
  index.ts               Worker (node-cron)
test/                    node:test testleri (PGlite ile gerçek SQL; fixture.ts: test için kurgusal makale panosu)
```

## Yol haritası

- [x] Adım 1 — Kapsam ve veri modeli
- [x] Adım 3 — MVP: Trello entegrasyonu, istatistikler, HTML e-posta şablonu, zamanlayıcı
- [x] Neon: arşiv, önceki dönemle karşılaştırma, çift gönderim koruması
- [x] Vercel: `/api/report` + Vercel Cron
- [x] Yönetim paneli: takvim, alıcılar, önizleme, şimdi gönder, arşiv
- [x] Adım 4: farklı pano türleri için testler, Gmail boyut sınırı, mobil görünüm, test e-postası, kurulum kontrolü
- [x] Mobil uygulama: telefona kurulan web uygulaması (PWA), alt sekme menüsü, çevrimdışı sayfa
- [ ] Canlıya alma: aşağıdaki kontrol listesi (hesap gerektirir)

## Canlıya alma kontrol listesi

1. [ ] Neon projesi açıldı, `DATABASE_URL` alındı (Vercel için havuzlu/pooled dize).
2. [ ] Trello API anahtarı ve token alındı.
3. [ ] Resend'de alan adı eklendi ve **Verified** durumunda; DMARC kaydı eklendi.
4. [ ] Yerelde `.env` dolduruldu, `npm run check` hatasız (uyarılar okundu).
5. [ ] Panelden takvim ve alıcılar girildi; test e-postası Gmail, Outlook ve telefonda kontrol edildi; mail-tester puanı alındı.
6. [ ] Kod özel bir GitHub deposuna gönderildi.
7. [ ] Vercel'de proje içe aktarıldı ve ortam değişkenleri girildi: `ADMIN_PASSWORD`, `DATABASE_URL`, `CRON_SECRET`, `TRELLO_API_KEY`, `TRELLO_TOKEN`, `RESEND_API_KEY`, `REPORT_FROM`.
8. [ ] `https://<proje>.vercel.app/api/health` adresinde tüm değerler `true`.
9. [ ] `npm run check` hatasız; canlıda `/api/health` tüm ayarları tanımlı gösteriyor.
10. [ ] İlk otomatik gönderim gününün ertesi sabahı: arşivde "Gönderildi" kaydı ve Vercel → Cron Jobs günlüğü kontrol edildi.
