import type { Db } from '../db/client.ts';

/**
 * Bildirimler (aşama 5). Trello'ya hiçbir şey yazılmadığı için bildirimler Trello'daki DEĞİŞİKLİKLERDEN, her aktarımda üretilir:
 *  - mention  : birinin yorumunda @kullanıcıadı geçince
 *  - assigned : bir kartta adın eklenince
 *  - comment  : sana atanmış bir karta yeni yorum yazılınca (zaten anıldıysan ayrıca gelmez)
 *  - due_soon : sana atanmış, tamamlanmamış kartın teslimine 48 saatten az kala
 *  - overdue  : teslim tarihi geçmiş (son 14 gün içinde) tamamlanmamış kart
 * İlk aktarımda (kopya boşken) yorum/atanma bildirimi üretilmez: bütün geçmiş bir anda bildirim olup boğmasın.
 * (member_id, kind, ref) tekil olduğundan aynı olay iki kez bildirilmez.
 */
export interface NotificationBefore {
  /** Pano bu aktarımdan önce de aktarılmış mıydı */
  seen: boolean;
  commentIds: Set<string>;
  /** "kartKimliği|üyeKimliği" */
  assigned: Set<string>;
}

export interface Notification {
  id: string;
  kind: 'mention' | 'assigned' | 'comment' | 'due_soon' | 'overdue';
  cardId: string;
  text: string;
  createdAt: string;
  read: boolean;
}

const KEEP_DAYS = 60;
const DUE_SOON_HOURS = 48;
const OVERDUE_DAYS = 14;
/** Yorumda @kart, @herkes gibi Trello'nun kendi anma sözcükleri kişi değildir */
const NOT_PEOPLE = new Set(['card', 'board', 'all', 'channel', 'everyone']);

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const snippet = (t: string): string => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > 90 ? `${s.slice(0, 90)}…` : s;
};

/** Aktarımdan ÖNCE çağrılır: mevcut yorum ve atamalar */
export async function notificationsBefore(db: Db, boardId: string): Promise<NotificationBefore> {
  const known = await db.query(`SELECT 1 FROM boards WHERE id = $1 AND synced_at IS NOT NULL`, [boardId]);
  const comments = await db.query<{ id: string }>(`SELECT id FROM card_comments WHERE board_id = $1`, [boardId]);
  const assigned = await db.query<{ k: string }>(`SELECT cm.card_id || '|' || cm.member_id AS k FROM card_members cm JOIN board_cards c ON c.id = cm.card_id WHERE c.board_id = $1`, [boardId]);
  return { seen: known.rows.length > 0, commentIds: new Set(comments.rows.map((r) => r.id)), assigned: new Set(assigned.rows.map((r) => r.k)) };
}

/** Aktarımdan SONRA çağrılır: yeni olaylardan bildirim üretir; üretilen sayıyı döndürür */
export async function generateNotifications(db: Db, boardId: string, before: NotificationBefore, now: Date = new Date()): Promise<number> {
  const out: { member: string; kind: Notification['kind']; card: string; text: string; ref: string }[] = [];
  const people = (
    await db.query<{ id: string; username: string; full_name: string }>(`SELECT m.id, m.username, m.full_name FROM members m JOIN board_members bm ON bm.member_id = m.id WHERE bm.board_id = $1`, [boardId])
  ).rows;
  const byUsername = new Map(people.map((p) => [p.username.toLowerCase(), p]));
  const cards = new Map((await db.query<{ id: string; name: string }>(`SELECT id, name FROM board_cards WHERE board_id = $1`, [boardId])).rows.map((c) => [c.id, c.name]));
  const cardMembers = new Map<string, string[]>();
  for (const r of (await db.query<{ card_id: string; member_id: string }>(`SELECT cm.card_id, cm.member_id FROM card_members cm JOIN board_cards c ON c.id = cm.card_id WHERE c.board_id = $1 AND NOT c.closed ORDER BY cm.ord`, [boardId])).rows) {
    (cardMembers.get(r.card_id) ?? cardMembers.set(r.card_id, []).get(r.card_id)!).push(r.member_id);
  }

  if (before.seen) {
    // Yeni yorumlar: anılanlara @anma, kartın kişilerine "yorum"
    const fresh = (
      await db.query<{ id: string; card_id: string; member_id: string | null; author: string | null; text: string }>(`SELECT id, card_id, member_id, author, text FROM card_comments WHERE board_id = $1`, [boardId])
    ).rows.filter((c) => !before.commentIds.has(c.id));
    for (const c of fresh) {
      const who = c.author || 'Biri';
      const card = cards.get(c.card_id);
      if (!card) continue;
      const mentioned = new Set<string>();
      for (const m of c.text.matchAll(/@([A-Za-z0-9_]+)/g)) {
        const name = m[1]!.toLowerCase();
        const p = byUsername.get(name);
        if (!p || NOT_PEOPLE.has(name) || p.id === c.member_id) continue;
        mentioned.add(p.id);
        out.push({ member: p.id, kind: 'mention', card: c.card_id, text: `${who} seni "${card}" kartındaki bir yorumda andı: "${snippet(c.text)}"`, ref: `mention:${c.id}` });
      }
      for (const member of cardMembers.get(c.card_id) ?? []) {
        if (member === c.member_id || mentioned.has(member)) continue;
        out.push({ member, kind: 'comment', card: c.card_id, text: `${who}, "${card}" kartına yorum yazdı: "${snippet(c.text)}"`, ref: `comment:${c.id}` });
      }
    }
    // Yeni atamalar
    for (const [cardId, members] of cardMembers) {
      for (const member of members) {
        if (before.assigned.has(`${cardId}|${member}`)) continue;
        out.push({ member, kind: 'assigned', card: cardId, text: `"${cards.get(cardId) ?? ''}" kartına atandın`, ref: `assigned:${cardId}:${now.toISOString().slice(0, 10)}` });
      }
    }
  }

  // Teslim tarihi: yaklaşan ve geçen (tamamlanmamış, açık kartlar)
  const due = await db.query<{ id: string; name: string; due: unknown }>(
    `SELECT id, name, due FROM board_cards WHERE board_id = $1 AND NOT closed AND NOT is_template AND NOT due_complete AND due IS NOT NULL AND due < $2 AND due > $3`,
    [boardId, new Date(now.getTime() + DUE_SOON_HOURS * 3_600_000).toISOString(), new Date(now.getTime() - OVERDUE_DAYS * 86_400_000).toISOString()],
  );
  for (const c of due.rows) {
    const dueAt = new Date(iso(c.due));
    const late = dueAt.getTime() < now.getTime();
    const day = dueAt.toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long' });
    for (const member of cardMembers.get(c.id) ?? []) {
      out.push({
        member,
        kind: late ? 'overdue' : 'due_soon',
        card: c.id,
        text: late ? `"${c.name}" kartının teslim tarihi geçti (${day})` : `"${c.name}" kartının teslim tarihi yaklaşıyor (${day})`,
        ref: `${late ? 'overdue' : 'due'}:${c.id}:${dueAt.toISOString()}`,
      });
    }
  }

  let created = 0;
  if (out.length) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO notifications (member_id, kind, board_id, card_id, text, ref)
       SELECT x.member, x.kind, $1, x.card, x.text, x.ref FROM jsonb_to_recordset($2::jsonb) AS x(member text, kind text, card text, text text, ref text)
       ON CONFLICT (member_id, kind, ref) DO NOTHING RETURNING id::text AS id`,
      [boardId, JSON.stringify(out)],
    );
    created = r.rows.length;
  }
  await db.query(`DELETE FROM notifications WHERE created_at < $1`, [new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString()]);
  return created;
}

export async function listNotifications(db: Db, memberId: string, limit = 100): Promise<Notification[]> {
  const r = await db.query<{ id: string; kind: Notification['kind']; card_id: string; text: string; created_at: unknown; read_at: unknown }>(
    `SELECT id::text AS id, kind, card_id, text, created_at, read_at FROM notifications WHERE member_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
    [memberId, limit],
  );
  return r.rows.map((x) => ({ id: x.id, kind: x.kind, cardId: x.card_id, text: x.text, createdAt: iso(x.created_at), read: x.read_at != null }));
}

export async function unreadCount(db: Db, memberId: string): Promise<number> {
  const r = await db.query<{ n: string }>(`SELECT count(*) AS n FROM notifications WHERE member_id = $1 AND read_at IS NULL`, [memberId]);
  return Number(r.rows[0]!.n);
}

export async function markAllRead(db: Db, memberId: string): Promise<void> {
  await db.query(`UPDATE notifications SET read_at = now() WHERE member_id = $1 AND read_at IS NULL`, [memberId]);
}
