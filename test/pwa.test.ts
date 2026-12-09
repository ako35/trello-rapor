import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import manifest from '../app/manifest.ts';
import { ICONS, renderIcon } from '../src/scripts/icons.ts';

const root = new URL('../', import.meta.url);

/** PNG başlığından (IHDR) genişlik ve yükseklik */
function pngSize(buf: Buffer): [number, number] {
  assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('manifest: ana ekrandan tam ekran açılan uygulama tanımı', () => {
  const m = manifest();
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  assert.equal(m.scope, '/');
  assert.equal(m.lang, 'tr');
  assert.ok(m.name && m.short_name && m.short_name.length <= 12, 'kısa ad ana ekranda kesilmesin');
  const purposes = (m.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
  assert.ok(purposes.includes('192x192:any'));
  assert.ok(purposes.includes('512x512:any'));
  assert.ok(purposes.includes('512x512:maskable'), 'Android simge maskesi için');
});

test('manifest simgeleri public/ altında, bildirilen boyutta PNG', () => {
  const icons = [...(manifest().icons ?? []), ...(manifest().shortcuts ?? []).flatMap((s) => s.icons ?? [])];
  for (const icon of icons) {
    const buf = readFileSync(new URL(`public${icon.src}`, root));
    const [w, h] = pngSize(buf);
    assert.equal(`${w}x${h}`, icon.sizes, icon.src);
  }
});

/** Betiğin yazdığı PNG'nin pikselleri (tek IDAT, satır filtresi 0); zlib sürümünden bağımsız karşılaştırma için */
function pngPixels(buf: Buffer, size: number): Buffer {
  const idat = buf.indexOf('IDAT', 0, 'ascii');
  const raw = inflateSync(buf.subarray(idat + 4, idat + 4 + buf.readUInt32BE(idat - 4)));
  const stride = size * 4;
  return Buffer.concat(Array.from({ length: size }, (_, y) => raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))));
}

test('üretilen simge dosyaları betiğin çıktısıyla aynı (npm run icons çalıştırılmış)', () => {
  for (const spec of ICONS) {
    const onDisk = readFileSync(new URL(spec.file, root));
    assert.deepEqual(pngSize(onDisk), [spec.size, spec.size], spec.file);
    assert.ok(pngPixels(onDisk, spec.size).equals(renderIcon(spec)), `${spec.file} güncel değil: npm run icons`);
  }
});

test('simge: tam kare simgelerde saydam köşe yok, yuvarlak köşelilerde var', () => {
  const alphaAt = (rgba: Buffer, size: number, x: number, y: number): number => rgba[(y * size + x) * 4 + 3] ?? -1;
  const apple = ICONS.find((i) => i.file.endsWith('apple-icon.png'));
  const rounded = ICONS.find((i) => i.file.endsWith('icon-192.png'));
  assert.ok(apple && rounded);
  // iOS saydam pikseli siyaha çevirir: köşe tam dolu olmalı
  assert.equal(alphaAt(renderIcon(apple), apple.size, 0, 0), 255);
  assert.equal(alphaAt(renderIcon(rounded), rounded.size, 0, 0), 0);
  // Ortadaki işaret beyaza yakın, arka plan mavi-mor
  const px = renderIcon(rounded);
  const center = (Math.round(rounded.size * 0.36) * rounded.size + Math.round(rounded.size * 0.3)) * 4;
  assert.ok((px[center] ?? 0) > 200 && (px[center + 1] ?? 0) > 200, 'ilk sütun beyaz');
});

test('hizmet çalışanı yalnızca sayfa açılışlarına karışır, içerik önbelleğe almaz', () => {
  const sw = readFileSync(new URL('public/sw.js', root), 'utf8');
  assert.match(sw, /request\.mode !== 'navigate'/);
  assert.doesNotMatch(sw, /caches\.open|cache\.put/);
  assert.match(sw, /Bağlantı yok/);
});

test('rapor sayfası: başlık ve "Son güncelleme" satırı yok; menüde adı "Trello İş Raporu" (kullanıcı isteği 2026-11-26)', () => {
  const page = readFileSync(new URL('app/(panel)/page.tsx', root), 'utf8');
  assert.ok(!page.includes('<PageHeader') && !page.includes('Son güncelleme:'), 'sayfa başlığı ve güncelleme satırı kaldırıldı');
  assert.match(page, /title: 'Trello İş Raporu'/);
  const nav = readFileSync(new URL('app/_components/nav.tsx', root), 'utf8');
  assert.match(nav, /label: 'Trello İş Raporu'/);
  assert.ok(!/label: 'Genel bakış'/.test(nav));
});

test('rapor sayfası geniş (kullanıcı isteği 2026-11-30): uzaklaştırma yok; yalnızca rapor sayfası en fazla 75rem', () => {
  const page = readFileSync(new URL('app/(panel)/page.tsx', root), 'utf8');
  // Her iki yolda da (veritabanlı ve veritabanısız) sayfanın tamamı rapor sarmalayıcısında
  assert.equal(page.match(/<div className="rapor-sayfa">/g)?.length, 2);
  assert.ok(!page.includes('rapor-olcek'));
  // Önceki "uzaklaştırılmış gibi küçük ve dar" görünüm (CSS zoom, en fazla ≈ 870 px; 2026-11-26) kaldırıldı
  const css = readFileSync(new URL('app/globals.css', root), 'utf8');
  assert.ok(!/\bzoom\s*:/.test(css) && !css.includes('.rapor-olcek {'), 'uzaklaştırma kuralı yok');
  // Ayarlar ve Arşiv 64rem'de kalır; yalnızca rapor sayfası genişler
  const layout = readFileSync(new URL('app/(panel)/layout.tsx', root), 'utf8');
  assert.match(layout, /className="mx-auto max-w-5xl has-\[\.rapor-sayfa\]:max-w-\[75rem\]( has-\[\.pano-sayfa\]:max-w-none)?"/);
});

test('menü: etkin sekmede vurgu şeridi (yan menü ve telefondaki alt sekmeler); çıkış menüden ayrı', () => {
  const nav = readFileSync(new URL('app/_components/nav.tsx', root), 'utf8');
  assert.equal(nav.match(/\{on \? <span aria-hidden="true" className="absolute [^"]*bg-accent" \/> : null\}/g)?.length, 2);
  const layout = readFileSync(new URL('app/(panel)/layout.tsx', root), 'utf8');
  assert.match(layout, /<form action=\{logoutAction\} className="mt-auto hidden border-t border-line pt-4 md:block">/);
});

test('Pano sayfası (aşama 3): menüde ve telefondaki sekmelerde; salt okunur, Trello\'ya yazma ya da düzenleme yok', () => {
  const nav = readFileSync(new URL('app/_components/nav.tsx', root), 'utf8');
  assert.match(nav, /href: '\/pano',\s*label: 'Pano'/);
  assert.match(nav, /grid-cols-4/);
  const page = readFileSync(new URL('app/(panel)/pano/page.tsx', root), 'utf8');
  const view = readFileSync(new URL('app/(panel)/pano/board-view.tsx', root), 'utf8');
  assert.match(page, /boardView\(/);
  // Salt okunur: karta tıklayınca detay (yalnızca okuyan sunucu eylemi), Trello'ya bağlantı; sürükleme/düzenleme/yazma yok
  const dialog = readFileSync(new URL('app/(panel)/pano/card-dialog.tsx', root), 'utf8');
  const actions = readFileSync(new URL('app/(panel)/pano/actions.ts', root), 'utf8');
  assert.match(dialog, /target="_blank"/);
  assert.ok(!/draggable|onDrop|onDragStart|use server|fetch\(|method:|<form|contentEditable/.test(view + page + dialog), 'düzenleme ya da yazma yok');
  assert.match(actions, /requireLogin\(\)/);
  assert.ok(!/INSERT|UPDATE|DELETE|\.(importBoard|importCardDetails|saveSettings)\(/.test(actions), 'sunucu eylemi yalnızca okur');
  const layout = readFileSync(new URL('app/(panel)/layout.tsx', root), 'utf8');
  assert.match(layout, /has-\[\.pano-sayfa\]:max-w-none/);
});

test('kişi hesapları (aşama 5): giriş, davet, yönetici-yalnızca hesap ekranı, kişiye özel bildirim', () => {
  const read = (p: string): string => readFileSync(new URL(p, root), 'utf8');
  const login = read('app/giris/actions.ts');
  // Kullanıcı adı boşsa yönetici şifresi, doluysa hesap; hatada hangisinin yanlış olduğu söylenmez; parola günlüğe/yanıta yazılmaz
  assert.match(login, /if \(!username\)/);
  assert.match(login, /Kullanıcı adı ya da şifre yanlış\./);
  assert.match(login, /verifyPassword\(password, await dummyHash\)/, 'var olmayan kullanıcıda da doğrulama yapılır (süre farkı sızmasın)');
  assert.ok(!/console\.|log\.(info|warn|error)\(/.test(login), 'giriş eylemi günlüğe bir şey yazmaz');
  const accept = read('app/davet/[token]/actions.ts');
  assert.match(accept, /passwordProblem\(password\)/);
  assert.match(accept, /hashPassword\(password\)/);
  assert.ok(!/console\.|log\.(info|warn|error)\(/.test(accept));
  // Davet sayfası giriş gerektirmez (panel grubunun dışında); hesap ekranı yalnızca yönetici
  assert.ok(!read('app/davet/[token]/page.tsx').includes('requireLogin'));
  assert.match(read('app/(panel)/hesaplar/page.tsx'), /await requireAdmin\(\)/);
  assert.match(read('app/(panel)/hesaplar/actions.ts'), /await requireAdmin\(\)/);
  // Bildirimleri okundu işaretlemek yalnızca oturumdaki kişinin (üye kimliği formdan alınmaz)
  const mark = read('app/(panel)/bildirimler/actions.ts');
  assert.match(mark, /markAllRead\(user\.memberId\)/);
  assert.ok(!/formData|FormData|form\.get/.test(mark));
  // Menüde zil yalnızca kişi hesabıyla; hem 4 hem 5 sekme
  const nav = read('app/_components/nav.tsx');
  assert.match(nav, /grid-cols-5/);
  assert.match(nav, /grid-cols-4/);
  assert.match(read('app/(panel)/layout.tsx'), /bell = user\?\.kind === 'account'/);
  // Pano açılınca arka planda yenileme: kilitli ve yalnızca okuma
  const refresh = read('app/_lib/refresh.ts');
  assert.match(refresh, /tryAcquireLock\('trello-sync'/);
  assert.match(refresh, /releaseLock\('trello-sync'\)/);
  assert.match(refresh, /STALE_AFTER_MS = 10 \* 60_000/);
});
