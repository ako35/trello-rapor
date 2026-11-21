import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import { ServiceWorkerRegister } from './_components/pwa.tsx';
import './globals.css';

// Panel yazısı: Inter (Türkçe karakterler için latin-ext); --font-sans bunu kullanır (globals.css)
const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Trello Rapor', template: '%s · Trello Rapor' },
  description: 'Trello panolarından otomatik iş raporu: gönderim takvimi, önizleme ve arşiv.',
  applicationName: 'Trello Rapor',
  robots: { index: false, follow: false },
  // Telefona kurulan uygulama (app/manifest.ts): iOS'ta ana ekrandan tam ekran açılır
  appleWebApp: { capable: true, title: 'Trello Rapor', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Çentik ve alt çizgi bölgesine kadar çizilir; paylar safe-px ve env(safe-area-inset-*) ile bırakılır
  viewportFit: 'cover',
  // Telefonda üst çubuk rengi: panelin yüzey rengi (açık/koyu tema)
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#161c26' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={inter.variable}>
      <body>
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
