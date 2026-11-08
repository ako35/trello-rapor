'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ITEMS = [
  { href: '/', label: 'Genel bakış' },
  { href: '/panolar', label: 'Panolar' },
  { href: '/ayarlar', label: 'Rapor ayarları' },
  { href: '/onizleme', label: 'Önizleme ve gönderim' },
  { href: '/arsiv', label: 'Arşiv' },
  { href: '/kontrol', label: 'Kurulum kontrolü' },
];

export function Nav() {
  const path = usePathname();
  const active = (href: string): boolean => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  return (
    <nav aria-label="Panel" className="-mx-1 flex gap-1 overflow-x-auto md:mx-0 md:flex-col md:overflow-visible">
      {ITEMS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={active(item.href) ? 'page' : undefined}
          className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
            active(item.href) ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-sunken hover:text-ink'
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
