import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { sessionKey } from '../../src/web/session.ts';
import { Brand } from '../_components/brand.tsx';
import { Notice } from '../_components/ui.tsx';
import { isLoggedIn } from '../_lib/auth.ts';
import { LoginForm } from './login-form.tsx';

export const metadata: Metadata = { title: 'Giriş' };
export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await isLoggedIn()) redirect('/');
  const configured = sessionKey(process.env) !== null;

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      {/* Arka planda yumuşak renk geçişi */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-48 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-linear-to-br from-accent/25 via-accent-2/15 to-transparent blur-3xl" />
      <div className="relative w-full max-w-sm rounded-3xl border border-line bg-surface/90 p-8 shadow-card backdrop-blur">
        <Brand subtitle={null} />
        <h1 className="mt-7 text-2xl font-semibold tracking-tight">Yönetim paneline giriş</h1>
        <p className="mt-1 mb-6 text-sm text-muted">Raporu, gönderim takvimini ve alıcıları buradan yönetirsiniz.</p>
        {configured ? (
          <LoginForm />
        ) : (
          <Notice tone="warn" title="Panel şifresi tanımlı değil">
            <p>
              <code className="font-mono text-xs">ADMIN_PASSWORD</code> ortam değişkenine uzun bir şifre ekleyin (yerelde .env, Vercel'de Settings → Environment Variables), ardından sayfayı yenileyin.
            </p>
          </Notice>
        )}
      </div>
    </main>
  );
}
