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
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-7">
        <Brand />
        <h1 className="mt-6 text-xl font-bold">Yönetim paneline giriş</h1>
        <p className="mt-1 mb-6 text-sm text-muted">Raporlanacak panoları, gönderim takvimini ve alıcıları buradan yönetirsiniz.</p>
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
