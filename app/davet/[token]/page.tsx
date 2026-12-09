import type { Metadata } from 'next';
import { loadConfig } from '../../../src/config.ts';
import { Brand } from '../../_components/brand.tsx';
import { Notice } from '../../_components/ui.tsx';
import { repositoryFor } from '../../_lib/db.ts';
import { InviteForm } from './invite-form.tsx';

export const metadata: Metadata = { title: 'Davet', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let invite: { name: string } | null = null;
  let failed = false;
  try {
    const repo = await repositoryFor(loadConfig());
    invite = repo ? await repo.findInvite(token) : null;
  } catch {
    failed = true;
  }
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <div aria-hidden="true" className="pointer-events-none absolute -top-48 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-linear-to-br from-accent/25 via-accent-2/15 to-transparent blur-3xl" />
      <div className="relative w-full max-w-sm rounded-3xl border border-line bg-surface/90 p-8 shadow-card backdrop-blur">
        <Brand subtitle={null} />
        {invite ? (
          <>
            <h1 className="mt-7 text-2xl font-semibold tracking-tight">Hoş geldiniz, {invite.name}</h1>
            <p className="mt-1 mb-6 text-sm text-muted">Hesabınız için bir şifre belirleyin. Sonraki girişlerde Trello kullanıcı adınız ve bu şifreyle girersiniz.</p>
            <InviteForm token={token} />
          </>
        ) : (
          <div className="mt-7">
            <Notice tone="warn" title={failed ? 'Şu an açılamıyor' : 'Davet bağlantısı geçersiz'}>
              {failed ? 'Veritabanına ulaşılamadı. Biraz sonra tekrar deneyin.' : 'Bağlantı kullanılmış ya da süresi dolmuş olabilir. Yöneticiden yeni bir davet bağlantısı isteyin.'}
            </Notice>
          </div>
        )}
      </div>
    </main>
  );
}
