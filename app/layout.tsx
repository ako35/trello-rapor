import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

// Panel yazısı: Inter (Türkçe karakterler için latin-ext); --font-sans bunu kullanır (globals.css)
const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Trello Rapor', template: '%s · Trello Rapor' },
  description: 'Trello panolarından otomatik iş raporu: gönderim takvimi, önizleme ve arşiv.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
