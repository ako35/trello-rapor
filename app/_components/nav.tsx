'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** Menü ikonları: 20px çizgi ikonlar (currentColor) */
const icon = (paths: ReactNode): ReactNode => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {paths}
  </svg>
);

const ITEMS = [
  {
    href: '/',
    // Kullanıcı isteğiyle 2026-11-26'da "Genel bakış" yerine
    label: 'Trello İş Raporu',
    short: 'İş Raporu',
    icon: icon(
      <>
        <rect x="3" y="3" width="7.5" height="9" rx="2" />
        <rect x="13.5" y="3" width="7.5" height="5" rx="2" />
        <rect x="13.5" y="11" width="7.5" height="10" rx="2" />
        <rect x="3" y="15" width="7.5" height="6" rx="2" />
      </>,
    ),
  },
  {
    href: '/pano',
    label: 'Pano',
    short: 'Pano',
    icon: icon(
      <>
        <rect x="3" y="4" width="5" height="16" rx="1.5" />
        <rect x="10" y="4" width="5" height="10" rx="1.5" />
        <rect x="17" y="4" width="4" height="13" rx="1.5" />
      </>,
    ),
  },
  {
    href: '/ayarlar',
    label: 'Rapor ayarları',
    short: 'Ayarlar',
    icon: icon(
      <>
        <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
        <circle cx="16" cy="6" r="2" />
        <circle cx="10" cy="12" r="2" />
        <circle cx="18" cy="18" r="2" />
      </>,
    ),
  },
  {
    href: '/arsiv',
    label: 'Arşiv',
    short: 'Arşiv',
    icon: icon(
      <>
        <rect x="3" y="4" width="18" height="5" rx="1.5" />
        <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" />
      </>,
    ),
  },
];

/**
 * side: geniş ekranda soldaki dikey menü. tabs: telefonda ekranın altına sabit sekme çubuğu (uygulama gibi);
 * ana ekrandan açılan uygulamada iPhone'un alt çizgisi için güvenli alan payı bırakır.
 */
export function Nav({ variant }: { variant: 'side' | 'tabs' }) {
  const path = usePathname();
  const active = (href: string): boolean => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

  if (variant === 'tabs') {
    return (
      <nav aria-label="Panel" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4">
          {ITEMS.map((item) => {
            const on = active(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={on ? 'page' : undefined}
                className={`relative flex min-w-0 flex-col items-center gap-1 px-2 pt-2 pb-2 text-[11px] font-medium transition ${on ? 'text-accent' : 'text-muted active:text-ink'}`}
              >
                {/* Etkin sekme: üst kenarda ince vurgu şeridi */}
                {on ? <span aria-hidden="true" className="absolute top-0 left-1/2 h-[3px] w-8 -translate-x-1/2 rounded-b-full bg-accent" /> : null}
                <span className={`grid h-7 w-14 place-items-center rounded-full transition ${on ? 'bg-accent-soft' : ''}`}>{item.icon}</span>
                <span className="max-w-full truncate">{item.short}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav aria-label="Panel" className="hidden flex-col gap-1 md:flex">
      {ITEMS.map((item) => {
        const on = active(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? 'page' : undefined}
            className={`group relative flex h-10 items-center gap-3 whitespace-nowrap rounded-xl px-3 text-sm font-medium transition ${
              on ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-sunken hover:text-ink'
            }`}
          >
            {/* Etkin sekme: menünün sol kenarına yaslanan ince vurgu şeridi */}
            {on ? <span aria-hidden="true" className="absolute top-1/2 -left-4 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" /> : null}
            <span className={`grid h-5 w-5 shrink-0 place-items-center ${on ? 'text-accent' : 'text-faint transition group-hover:text-ink'}`}>{item.icon}</span>
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
