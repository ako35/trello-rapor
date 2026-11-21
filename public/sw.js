/*
 * Trello Rapor hizmet çalışanı (service worker). Tek işi: bağlantı yokken boş hata ekranı yerine
 * Türkçe bir bilgi sayfası göstermek. Panel sayfaları ve rapor verisi önbelleğe ALINMAZ: her açılışta
 * güncel ve oturum korumalı içerik sunucudan gelir. Kayıt: app/_components/pwa.tsx
 */

const OFFLINE_HTML = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#161c26" media="(prefers-color-scheme: dark)">
<title>Bağlantı yok · Trello Rapor</title>
<style>
:root{color-scheme:light dark;--bg:#f3f5f9;--card:#fff;--ink:#172033;--muted:#5b6576;--line:#e4e7ec;--accent:#1f4ed8;--accent-ink:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#0e121a;--card:#161c26;--ink:#e6eaf1;--muted:#a3adbd;--line:#2a3341;--accent:#8ea6ff;--accent-ink:#0d1430}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:340px;text-align:center;background:var(--card);border:1px solid var(--line);border-radius:24px;padding:32px 24px}
.mark{width:52px;height:52px;margin:0 auto 18px;border-radius:15px;background:linear-gradient(135deg,#1f4ed8,#6d28d9);display:grid;place-items:center}
h1{font-size:20px;line-height:1.3;margin:0 0 6px;font-weight:600}
p{margin:0 0 22px;color:var(--muted);font-size:14px}
a{display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 22px;border-radius:12px;background:var(--accent);color:var(--accent-ink);font-weight:600;text-decoration:none}
</style>
</head>
<body>
<main>
<div class="mark"><svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><rect x="2.4" y="3.6" width="5.6" height="14" rx="1.6" fill="#fff"/><rect x="11.2" y="3.6" width="5.6" height="9" rx="1.6" fill="#fff" opacity=".85"/><rect x="20" y="3.6" width="5.6" height="19" rx="1.6" fill="#fff" opacity=".7"/></svg></div>
<h1>Bağlantı yok</h1>
<p>Rapor her açılışta sunucudan güncel olarak geldiği için internet bağlantısı gerekiyor. Bağlantı gelince yeniden deneyin.</p>
<a href="">Yeniden dene</a>
</main>
</body>
</html>`;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Sayfa isteği hizmet çalışanı açılırken bekletilmesin: tarayıcı isteği hemen başlatır
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  // Yalnızca sayfa açılışları; resim, betik ve sunucu eylemleri tarayıcının olağan yolundan gider
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse;
        if (preloaded) return preloaded;
        return await fetch(event.request);
      } catch {
        return new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
    })(),
  );
});
