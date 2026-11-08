import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Env } from '../config.ts';

/**
 * Panel oturumu: tek bir yönetici şifresi (ADMIN_PASSWORD). Çerez yalnızca bitiş zamanı ve
 * imzasından oluşur; imza anahtarı şifreden türetildiği için şifre değişince tüm oturumlar düşer.
 */
export const SESSION_COOKIE = 'tr_oturum';
export const SESSION_DAYS = 7;
const DAY = 86_400_000;

const sha256 = (s: string): Buffer => createHash('sha256').update(s).digest();
const mac = (key: string, exp: number): string => createHmac('sha256', key).update(`oturum:${exp}`).digest('base64url');

/** İmza anahtarı; ADMIN_PASSWORD tanımlı değilse null (panel kapalı). */
export function sessionKey(env: Env): string | null {
  const pw = env.ADMIN_PASSWORD?.trim();
  if (!pw) return null;
  return createHash('sha256').update(`trello-rapor|${pw}|${env.SESSION_SECRET?.trim() ?? ''}`).digest('base64url');
}

export function createToken(key: string, now = Date.now()): string {
  const exp = now + SESSION_DAYS * DAY;
  return `${exp}.${mac(key, exp)}`;
}

export function verifyToken(token: string | undefined, key: string | null, now = Date.now()): boolean {
  if (!token || !key) return false;
  const [expRaw, sig] = token.split('.');
  const exp = Number(expRaw);
  if (!sig || !Number.isFinite(exp) || exp <= now) return false;
  const got = Buffer.from(sig);
  const want = Buffer.from(mac(key, exp));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Sabit sürede karşılaştırır (özetler eşit uzunlukta olduğundan uzunluk bilgisi sızmaz). */
export function passwordMatches(input: string, env: Env): boolean {
  const pw = env.ADMIN_PASSWORD?.trim();
  if (!pw) return false;
  return timingSafeEqual(sha256(input), sha256(pw));
}
