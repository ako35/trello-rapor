import type { NextConfig } from 'next';

const securityHeaders = [
  // Panel başka sitelerin çerçevesine (iframe) alınamaz: tıklama tuzağına karşı
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

const nextConfig: NextConfig = {
  // pg yerel modül yükleyicisi kullanır; paketlenmeden Node'dan yüklenmeli
  serverExternalPackages: ['pg'],
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Hizmet çalışanı her açılışta denetlensin: yeni sürüm önbellekte takılı kalmasın
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
    ];
  },
};

export default nextConfig;
