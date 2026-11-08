import type { ReactNode } from 'react';
import { Brand } from '../_components/brand.tsx';
import { Nav } from '../_components/nav.tsx';
import { btn } from '../_components/ui.tsx';
import { requireLogin } from '../_lib/auth.ts';
import { logoutAction } from './actions.ts';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  await requireLogin();
  return (
    <div className="min-h-dvh md:flex">
      <aside className="flex flex-col gap-3 border-b border-line bg-surface px-4 py-3 md:sticky md:top-0 md:h-dvh md:w-60 md:shrink-0 md:border-r md:border-b-0 md:px-3 md:py-5">
        <div className="flex items-center justify-between md:px-3 md:pb-3">
          <Brand />
          <form action={logoutAction} className="md:hidden">
            <button type="submit" className={btn.quiet}>
              Çıkış
            </button>
          </form>
        </div>
        <Nav />
        <form action={logoutAction} className="mt-auto hidden md:block">
          <button type="submit" className={`${btn.quiet} w-full justify-start`}>
            Çıkış yap
          </button>
        </form>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>
    </div>
  );
}
