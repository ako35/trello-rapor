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
    label: 'Genel bakış',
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
    href: '/ayarlar',
    label: 'Rapor ayarları',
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
    icon: icon(
      <>
        <rect x="3" y="4" width="18" height="5" rx="1.5" />
        <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" />
      </>,
    ),
  },
];

export function Nav() {
  const path = usePathname();
  const active = (href: string): boolean => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  return (
    <nav aria-label="Panel" className="-mx-1 flex gap-1 overflow-x-auto md:mx-0 md:flex-col md:overflow-visible">
      {ITEMS.map((item) => {
        const on = active(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? 'page' : undefined}
            className={`group flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium transition ${
              on ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-sunken hover:text-ink'
            }`}
          >
            <span className={on ? 'text-accent' : 'text-faint transition group-hover:text-ink'}>{item.icon}</span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
