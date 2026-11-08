import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Trello Rapor', template: '%s · Trello Rapor' },
  description: 'Trello panolarından otomatik iş raporu: pano seçimi, gönderim takvimi, önizleme ve arşiv.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
