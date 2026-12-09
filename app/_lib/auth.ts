import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { loadConfig } from '../../src/config.ts';
import type { AccountUser } from '../../src/store/accounts.ts';
import { ACCOUNT_COOKIE, createAccountToken, createToken, SESSION_COOKIE, SESSION_DAYS, sessionKey, verifyAccountToken, verifyToken } from '../../src/web/session.ts';
import { repositoryFor } from './db.ts';

/** Oturumdaki kişi: yönetici (ADMIN_PASSWORD) ya da bir Trello üyesine bağlı kişi hesabı (aşama 5) */
export type User = { kind: 'admin' } | ({ kind: 'account' } & AccountUser);

/** Hızlı denetim (yalnızca imza): yönetici ya da kişi hesabı çerezi geçerli mi. Hesabın hâlâ açık olduğu currentUser'da denetlenir. */
export async function isLoggedIn(): Promise<boolean> {
  const jar = await cookies();
  const key = sessionKey(process.env);
  return verifyToken(jar.get(SESSION_COOKIE)?.value, key) || verifyAccountToken(jar.get(ACCOUNT_COOKIE)?.value, key) !== null;
}

/** Her sayfa ve her sunucu eyleminin ilk satırı: oturum yoksa giriş sayfasına yönlendirir. */
export async function requireLogin(): Promise<void> {
  if (!(await isLoggedIn())) redirect('/giris');
}

/** Oturumdaki kişi; hesap kapatılmışsa ya da veritabanına ulaşılamıyorsa null (yönetici çerezi her zaman geçerli sayılır). */
export async function currentUser(): Promise<User | null> {
  const jar = await cookies();
  const key = sessionKey(process.env);
  if (verifyToken(jar.get(SESSION_COOKIE)?.value, key)) return { kind: 'admin' };
  const id = verifyAccountToken(jar.get(ACCOUNT_COOKIE)?.value, key);
  if (!id) return null;
  try {
    const repo = await repositoryFor(loadConfig());
    const acc = repo ? await repo.loadAccountUser(id) : null;
    return acc ? { kind: 'account', ...acc } : null;
  } catch {
    return null;
  }
}

/** Yalnızca yönetici (hesap yönetimi gibi): kişi hesabıyla girenler ana sayfaya döner. */
export async function requireAdmin(): Promise<void> {
  await requireLogin();
  if ((await currentUser())?.kind !== 'admin') redirect('/');
}

const cookieOptions = (): { httpOnly: true; secure: boolean; sameSite: 'lax'; path: string; maxAge: number } => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: SESSION_DAYS * 86_400,
});

export async function startSession(): Promise<void> {
  const key = sessionKey(process.env);
  if (!key) throw new Error('ADMIN_PASSWORD tanımlı değil');
  const jar = await cookies();
  jar.delete(ACCOUNT_COOKIE);
  jar.set(SESSION_COOKIE, createToken(key), cookieOptions());
}

/** Kişi hesabı oturumu (parolasını doğrulamış ya da davetini kabul etmiş kişi için) */
export async function startAccountSession(accountId: string): Promise<void> {
  const key = sessionKey(process.env);
  if (!key) throw new Error('ADMIN_PASSWORD tanımlı değil');
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.set(ACCOUNT_COOKIE, createAccountToken(key, accountId), cookieOptions());
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(ACCOUNT_COOKIE);
}
