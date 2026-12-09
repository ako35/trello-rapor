import type { ReactNode } from 'react';
import { Brand } from '../_components/brand.tsx';
import { Nav } from '../_components/nav.tsx';
import { InstallBanner, ResumeRefresh } from '../_components/pwa.tsx';
import { btn } from '../_components/ui.tsx';
import { loadConfig } from '../../src/config.ts';
import { currentUser, requireLogin } from '../_lib/auth.ts';
import { repositoryFor } from '../_lib/db.ts';
import { logoutAction } from './actions.ts';

const logoutIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" />
  </svg>
);

export default async function PanelLayout({ children }: { children: ReactNode }) {
  await requireLogin();
  const user = await currentUser();
  // Kişi hesabıyla girenlerin okunmamış bildirim sayısı (menüdeki rozet); veritabanı yoksa 0
  let unread = 0;
  if (user?.kind === 'account') {
    try {
      const repo = await repositoryFor(loadConfig());
      unread = repo ? await repo.unreadCount(user.memberId) : 0;
    } catch {
      unread = 0;
    }
  }
  const bell = user?.kind === 'account';
  return (
    <div className="min-h-dvh md:flex">
      {/* Dar ekranda üstte yapışkan logo çubuğu (menü altta), geniş ekranda solda sabit menü */}
      <aside className="safe-px sticky top-0 z-20 flex flex-col gap-3 border-b border-line bg-surface/85 py-3 backdrop-blur-md md:h-dvh md:w-64 md:shrink-0 md:border-r md:border-b-0 md:px-4 md:py-6">
        <div className="flex items-center justify-between md:px-2 md:pb-5">
          <Brand />
          <form action={logoutAction} className="md:hidden">
            <button type="submit" className={btn.quiet}>
              {logoutIcon}
              Çıkış
            </button>
          </form>
        </div>
        <p className="hidden px-3 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase md:block">Menü</p>
        <Nav variant="side" bell={bell} unread={unread} />
        {/* Hesap bölümü: menüden ayrı, en altta */}
        <form action={logoutAction} className="mt-auto hidden border-t border-line pt-4 md:block">
          <p className="mb-1 truncate px-3 text-xs text-muted" title={user?.kind === 'account' ? user.name : 'Yönetici'}>{user?.kind === 'account' ? user.name : 'Yönetici'}</p>
          <button type="submit" className={`${btn.quiet} w-full justify-start gap-3`}>
            <span className="grid h-5 w-5 shrink-0 place-items-center">{logoutIcon}</span>
            Çıkış yap
          </button>
        </form>
      </aside>
      {/* Telefonda alt sekme çubuğu içeriğin son satırını örtmesin diye altta pay */}
      <main className="safe-px min-w-0 flex-1 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-10 md:py-10">
        {/* Rapor sayfası geniş (en fazla 75rem ≈ 1200 px; kullanıcı isteği 2026-11-30), Ayarlar ve Arşiv 5xl'de kalır */}
        <div className="mx-auto max-w-5xl has-[.rapor-sayfa]:max-w-[75rem] has-[.pano-sayfa]:max-w-none">
          <InstallBanner />
          {children}
        </div>
      </main>
      <Nav variant="tabs" bell={bell} unread={unread} />
      <ResumeRefresh />
    </div>
  );
}
