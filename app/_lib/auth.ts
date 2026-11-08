import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createToken, SESSION_COOKIE, SESSION_DAYS, sessionKey, verifyToken } from '../../src/web/session.ts';

export async function isLoggedIn(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifyToken(token, sessionKey(process.env));
}

/** Her sayfa ve her sunucu eyleminin ilk satırı: oturum yoksa giriş sayfasına yönlendirir. */
export async function requireLogin(): Promise<void> {
  if (!(await isLoggedIn())) redirect('/giris');
}

export async function startSession(): Promise<void> {
  const key = sessionKey(process.env);
  if (!key) throw new Error('ADMIN_PASSWORD tanımlı değil');
  (await cookies()).set(SESSION_COOKIE, createToken(key), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
