import type { MetadataRoute } from 'next';

/**
 * Telefona kurulan uygulamanın (PWA) tanımı: /manifest.webmanifest olarak sunulur, giriş gerektirmez.
 * Simgeler src/scripts/icons.ts ile üretilir (npm run icons).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Trello Rapor',
    short_name: 'Trello Rapor',
    description: 'Trello panolarından iş raporu: makale aşamaları, yazar hedefleri ve arşiv.',
    lang: 'tr',
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    // Açılış ekranı ve üst çubuk: panelin açık tema renkleri (app/globals.css)
    background_color: '#f3f5f9',
    theme_color: '#ffffff',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    // Simgeye uzun basınca çıkan kısayollar (Android)
    shortcuts: [
      { name: 'Rapor ayarları', short_name: 'Ayarlar', url: '/ayarlar', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'Arşiv', url: '/arsiv', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
    ],
  };
}
