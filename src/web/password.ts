import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Parola özeti (Node'un kendi scrypt'i; ek paket yok). Biçim: scrypt$N$tuz$özet (base64url). Parolanın kendisi hiçbir yerde
 * saklanmaz ve günlüğe yazılmaz.
 */
const N = 16_384;
const KEYLEN = 32;
export const MIN_PASSWORD_LENGTH = 8;

const derive = (password: string, salt: Buffer, n: number): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, KEYLEN, { N: n, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N);
  return `scrypt$${N}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const [kind, n, saltRaw, keyRaw] = (stored ?? '').split('$');
  if (kind !== 'scrypt' || !n || !saltRaw || !keyRaw) return false;
  const want = Buffer.from(keyRaw, 'base64url');
  const got = await derive(password, Buffer.from(saltRaw, 'base64url'), Number(n));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Yeni parola kuralları: en az 8 karakter; boşluktan ibaret olmasın. Hata metni ya da null. */
export function passwordProblem(password: string): string | null {
  if (password.trim().length < MIN_PASSWORD_LENGTH) return `Parola en az ${MIN_PASSWORD_LENGTH} karakter olmalı.`;
  if (password.length > 200) return 'Parola çok uzun.';
  return null;
}

/** Davet bağlantısı için rastgele, tahmin edilemez anahtar */
export const newInviteToken = (): string => randomBytes(32).toString('base64url');
export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');
