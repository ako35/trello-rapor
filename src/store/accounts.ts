import type { Db } from '../db/client.ts';
import { newInviteToken, tokenHash } from '../web/password.ts';

/**
 * Kişi hesapları (aşama 5): her hesap bir Trello üyesine bağlıdır; parolayı kişi davet bağlantısıyla kendisi belirler
 * (yönetici ya da Claude parolayı hiç görmez). Davet bağlantısı tek kullanımlık ve 7 gün geçerlidir; veritabanında yalnızca
 * özeti (sha256) durur.
 */
export const INVITE_DAYS = 7;

export interface AccountUser {
  accountId: string;
  memberId: string;
  name: string;
  username: string;
}

export type AccountState = 'yok' | 'davet-bekliyor' | 'aktif';

export interface MemberAccount {
  memberId: string;
  name: string;
  username: string;
  state: AccountState;
  lastLoginAt: string | null;
}

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

/** Kullanıcı adıyla (Trello kullanıcı adı, büyük/küçük harf önemsiz) parolası belirlenmiş hesap; yoksa null */
export async function findLoginAccount(db: Db, username: string): Promise<(AccountUser & { passwordHash: string }) | null> {
  const r = await db.query<{ id: string; member_id: string; full_name: string; username: string; password_hash: string }>(
    `SELECT a.id::text AS id, a.member_id, m.full_name, m.username, a.password_hash
     FROM accounts a JOIN members m ON m.id = a.member_id
     WHERE lower(m.username) = lower($1) AND a.password_hash IS NOT NULL LIMIT 1`,
    [username.trim()],
  );
  const x = r.rows[0];
  return x ? { accountId: x.id, memberId: x.member_id, name: x.full_name || x.username, username: x.username, passwordHash: x.password_hash } : null;
}

/** Oturumdaki hesap (silinmiş ya da kapatılmışsa null) */
export async function loadAccountUser(db: Db, accountId: string): Promise<AccountUser | null> {
  const r = await db.query<{ id: string; member_id: string; full_name: string; username: string }>(
    `SELECT a.id::text AS id, a.member_id, m.full_name, m.username FROM accounts a JOIN members m ON m.id = a.member_id WHERE a.id = $1 AND a.password_hash IS NOT NULL`,
    [accountId],
  );
  const x = r.rows[0];
  return x ? { accountId: x.id, memberId: x.member_id, name: x.full_name || x.username, username: x.username } : null;
}

export async function touchLogin(db: Db, accountId: string): Promise<void> {
  await db.query(`UPDATE accounts SET last_login_at = now() WHERE id = $1`, [accountId]);
}

/** Panodaki üyeler ve hesap durumları (yönetici ekranı) */
export async function listMemberAccounts(db: Db): Promise<MemberAccount[]> {
  const r = await db.query<{ id: string; full_name: string; username: string; password_hash: string | null; has_account: boolean; last_login_at: unknown }>(
    `SELECT m.id, m.full_name, m.username, a.password_hash, a.id IS NOT NULL AS has_account, a.last_login_at
     FROM members m LEFT JOIN accounts a ON a.member_id = m.id
     WHERE EXISTS (SELECT 1 FROM board_members bm WHERE bm.member_id = m.id)
     ORDER BY m.full_name`,
  );
  return r.rows.map((x) => ({
    memberId: x.id,
    name: x.full_name || x.username,
    username: x.username,
    state: !x.has_account ? 'yok' : x.password_hash ? 'aktif' : 'davet-bekliyor',
    lastLoginAt: iso(x.last_login_at),
  }));
}

/**
 * Üye için hesap açar (yoksa) ve yeni bir davet bağlantısı anahtarı üretir; önceki kullanılmamış davetler geçersiz olur.
 * Anahtar yalnızca burada döner (veritabanında özeti durur). Parolası olan hesapta yeni davet parolayı sıfırlatır.
 */
export async function createInvite(db: Db, memberId: string, now: Date = new Date()): Promise<string> {
  const known = await db.query(`SELECT 1 FROM members WHERE id = $1`, [memberId]);
  if (!known.rows.length) throw new Error('Üye bulunamadı.');
  const acc = await db.query<{ id: string }>(
    `INSERT INTO accounts (member_id) VALUES ($1) ON CONFLICT (member_id) DO UPDATE SET member_id = EXCLUDED.member_id RETURNING id::text AS id`,
    [memberId],
  );
  const accountId = acc.rows[0]!.id;
  await db.query(`DELETE FROM account_invites WHERE account_id = $1 AND used_at IS NULL`, [accountId]);
  const token = newInviteToken();
  await db.query(`INSERT INTO account_invites (token_hash, account_id, expires_at) VALUES ($1, $2, $3)`, [
    tokenHash(token),
    accountId,
    new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString(),
  ]);
  return token;
}

/** Geçerli (kullanılmamış, süresi dolmamış) davet: kişinin adı; yoksa null */
export async function findInvite(db: Db, token: string, now: Date = new Date()): Promise<{ accountId: string; name: string; username: string } | null> {
  const r = await db.query<{ account_id: string; full_name: string; username: string }>(
    `SELECT i.account_id::text AS account_id, m.full_name, m.username
     FROM account_invites i JOIN accounts a ON a.id = i.account_id JOIN members m ON m.id = a.member_id
     WHERE i.token_hash = $1 AND i.used_at IS NULL AND i.expires_at > $2`,
    [tokenHash(token), now.toISOString()],
  );
  const x = r.rows[0];
  return x ? { accountId: x.account_id, name: x.full_name || x.username, username: x.username } : null;
}

/** Daveti kullanır: parola özetini yazar. Davet geçersizse (kullanılmış/süresi dolmuş) null; başarılıysa hesap kimliği. */
export async function acceptInvite(db: Db, token: string, passwordHash: string, now: Date = new Date()): Promise<string | null> {
  const used = await db.query<{ account_id: string }>(
    `UPDATE account_invites SET used_at = $3 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 RETURNING account_id::text AS account_id`,
    [tokenHash(token), now.toISOString(), now.toISOString()],
  );
  const id = used.rows[0]?.account_id;
  if (!id) return null;
  await db.query(`UPDATE accounts SET password_hash = $2, last_login_at = $3 WHERE id = $1`, [id, passwordHash, now.toISOString()]);
  return id;
}

/** Hesabı kapatır (parola ve bekleyen davetler silinir); üye ve bildirimleri kalır */
export async function closeAccount(db: Db, memberId: string): Promise<void> {
  await db.query(`DELETE FROM accounts WHERE member_id = $1`, [memberId]);
}
