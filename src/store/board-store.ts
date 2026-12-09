import { randomBytes } from 'node:crypto';
import type { Db } from '../db/client.ts';
import type { SnapshotOptions } from '../trello/client.ts';
import type { BoardSnapshot, TrelloAction, TrelloCard, TrelloLabel, TrelloList, TrelloMember } from '../trello/types.ts';

/**
 * Kendi pano sistemi: veri Neon'da (boards, board_lists, board_cards, members, labels, card_actions…) tutulur ve rapor
 * için Trello'nun verdiği BoardSnapshot'ın aynısı üretilir. Böylece analiz, yazar sayımı ve rapor hiç değişmez.
 *
 * - importSnapshot: bir BoardSnapshot'ı tablolara yazar (Trello'dan aktarım ve testler; tekrar çalıştırmak güvenlidir).
 * - loadSnapshot: tablolardan, Trello istemcisiyle aynı seçeneklerle (geçmiş penceresi, arşivlenen kartlar) görüntü üretir.
 * - newId: yeni kayıt kimliği; Trello gibi 24 hane ve ilk 8 hane Unix saniyesi (analiz kartın oluşturulma anını buradan okur).
 */

/** Trello biçiminde kimlik: 8 hane Unix saniyesi (hex) + 16 hane rastgele */
export function newId(now: Date = new Date()): string {
  return Math.floor(now.getTime() / 1000).toString(16).padStart(8, '0') + randomBytes(8).toString('hex');
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v));

/** Tek sorguda çok satır: jsonb_to_recordset (Neon'da satır başına gidiş-dönüş olmasın) */
const rows = (items: unknown[]): string => JSON.stringify(items);

export async function importSnapshot(db: Db, snap: BoardSnapshot): Promise<{ cards: number; actions: number }> {
  const boardId = snap.board.id;
  await db.query(
    `INSERT INTO boards (id, name, url, synced_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, url = EXCLUDED.url, synced_at = now()`,
    [boardId, snap.board.name, snap.board.url],
  );
  if (snap.lists.length) {
    await db.query(
      `INSERT INTO board_lists (id, board_id, name, closed, pos)
       SELECT x.id, $1, x.name, x.closed, x.pos FROM jsonb_to_recordset($2::jsonb) AS x(id text, name text, closed boolean, pos double precision)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, closed = EXCLUDED.closed, pos = EXCLUDED.pos`,
      [boardId, rows(snap.lists)],
    );
  }
  if (snap.labels.length) {
    await db.query(
      `INSERT INTO labels (id, board_id, name, color)
       SELECT x.id, $1, x.name, x.color FROM jsonb_to_recordset($2::jsonb) AS x(id text, name text, color text)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, color = EXCLUDED.color`,
      [boardId, rows(snap.labels)],
    );
  }
  if (snap.members.length) {
    await db.query(
      `INSERT INTO members (id, full_name, username)
       SELECT x.id, x."fullName", x.username FROM jsonb_to_recordset($1::jsonb) AS x(id text, "fullName" text, username text)
       ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, username = EXCLUDED.username`,
      [rows(snap.members)],
    );
    await db.query(
      `INSERT INTO board_members (board_id, member_id)
       SELECT $1, x.id FROM jsonb_to_recordset($2::jsonb) AS x(id text) ON CONFLICT DO NOTHING`,
      [boardId, rows(snap.members)],
    );
  }
  if (snap.cards.length) {
    const cards = snap.cards.map((c) => ({
      id: c.id,
      list: c.idList,
      name: c.name,
      due: c.due,
      dueComplete: c.dueComplete ?? c.badges?.dueComplete ?? false,
      closed: c.closed,
      pos: c.pos ?? 0,
      template: !!c.isTemplate,
      cover: c.cover ?? null,
      url: c.shortUrl,
      activity: c.dateLastActivity,
    }));
    await db.query(
      `INSERT INTO board_cards (id, board_id, list_id, name, due, due_complete, closed, pos, is_template, cover, short_url, last_activity)
       SELECT x.id, $1, x.list, x.name, x.due, x."dueComplete", x.closed, x.pos, x.template, x.cover, x.url, x.activity
       FROM jsonb_to_recordset($2::jsonb) AS x(id text, list text, name text, due timestamptz, "dueComplete" boolean, closed boolean, pos double precision, template boolean, cover jsonb, url text, activity timestamptz)
       ON CONFLICT (id) DO UPDATE SET list_id = EXCLUDED.list_id, name = EXCLUDED.name, due = EXCLUDED.due, pos = EXCLUDED.pos,
         due_complete = EXCLUDED.due_complete, closed = EXCLUDED.closed, is_template = EXCLUDED.is_template,
         cover = EXCLUDED.cover, short_url = EXCLUDED.short_url, last_activity = EXCLUDED.last_activity`,
      [boardId, rows(cards)],
    );
    const ids = snap.cards.map((c) => c.id);
    await db.query(`DELETE FROM card_members WHERE card_id = ANY($1::text[])`, [ids]);
    await db.query(`DELETE FROM card_labels WHERE card_id = ANY($1::text[])`, [ids]);
    const cm = snap.cards.flatMap((c) => c.idMembers.map((m, ord) => ({ card: c.id, ref: m, ord })));
    const cl = snap.cards.flatMap((c) => c.idLabels.map((l, ord) => ({ card: c.id, ref: l, ord })));
    if (cm.length) {
      await db.query(`INSERT INTO card_members (card_id, member_id, ord) SELECT x.card, x.ref, x.ord FROM jsonb_to_recordset($1::jsonb) AS x(card text, ref text, ord int) ON CONFLICT DO NOTHING`, [rows(cm)]);
    }
    if (cl.length) {
      await db.query(`INSERT INTO card_labels (card_id, label_id, ord) SELECT x.card, x.ref, x.ord FROM jsonb_to_recordset($1::jsonb) AS x(card text, ref text, ord int) ON CONFLICT DO NOTHING`, [rows(cl)]);
    }
  }
  // Görüntü panonun açık durumudur: içinde olmayan kart arşivlenmiş (ya da başka panoya taşınmış/silinmiş) demektir.
  // Önceki aktarımdan kalan açık kartlar kapatılır; yoksa Trello'da arşivlenen kart burada sonsuza dek açık kalırdı.
  await db.query(`UPDATE board_cards SET closed = true WHERE board_id = $1 AND NOT closed AND NOT (id = ANY($2::text[]))`, [boardId, snap.cards.map((c) => c.id)]);
  const actions = snap.actions
    .filter((a) => a.data.card?.id)
    .map((a) => ({ id: a.id, card: a.data.card!.id, type: a.type, date: a.date, by: a.idMemberCreator ?? null, data: a.data }));
  if (actions.length) {
    await db.query(
      `INSERT INTO card_actions (id, board_id, card_id, type, date, member_creator, data)
       SELECT x.id, $1, x.card, x.type, x.date, x.by, x.data
       FROM jsonb_to_recordset($2::jsonb) AS x(id text, card text, type text, date timestamptz, by text, data jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [boardId, rows(actions)],
    );
  }
  return { cards: snap.cards.length, actions: actions.length };
}

/** Pano ekranı için hafif görünüm (hareket geçmişi yok): açık listeler ve içlerindeki açık kartlar */
export interface BoardView {
  id: string;
  name: string;
  url: string;
  syncedAt: string | null;
  lists: { id: string; name: string; pos: number }[];
  labels: { id: string; name: string; color: string | null }[];
  members: { id: string; name: string }[];
  cards: {
    id: string;
    listId: string;
    name: string;
    url: string;
    pos: number;
    due: string | null;
    dueComplete: boolean;
    labels: string[];
    members: string[];
    /** Bölüm başlığı kartı (tam kapaklı, kimseye atanmamış): liste içinde ayraç olarak kullanılır */
    separator: boolean;
  }[];
}

/** Panonun ekran görünümü (Trello'nun yansıması; salt okunur). Pano uzun ya da kısa kimlikle bulunur; yoksa null. */
export async function loadBoardView(db: Db, boardId: string): Promise<BoardView | null> {
  const board = (
    await db.query<{ id: string; name: string; url: string; synced_at: unknown }>(
      `SELECT id, name, url, synced_at FROM boards WHERE id = $1 OR url LIKE '%/b/' || $1 || '/%' OR url LIKE '%/b/' || $1 ORDER BY (id = $1) DESC LIMIT 1`,
      [boardId],
    )
  ).rows[0];
  if (!board) return null;
  const id = board.id;
  const [lists, labels, members, cards] = await Promise.all([
    db.query<{ id: string; name: string; pos: number }>(`SELECT id, name, pos FROM board_lists WHERE board_id = $1 AND NOT closed ORDER BY pos`, [id]),
    db.query<{ id: string; name: string; color: string | null }>(`SELECT id, name, color FROM labels WHERE board_id = $1 ORDER BY id`, [id]),
    db.query<{ id: string; name: string }>(`SELECT m.id, m.full_name AS name FROM members m JOIN board_members bm ON bm.member_id = m.id WHERE bm.board_id = $1 ORDER BY m.full_name`, [id]),
    db.query<CardRow & { pos: number }>(
      `${CARD_SELECT_VIEW} WHERE c.board_id = $1 AND NOT c.closed AND NOT c.is_template AND c.list_id IN (SELECT id FROM board_lists WHERE board_id = $1 AND NOT closed) ORDER BY c.list_id, c.pos, c.id`,
      [id],
    ),
  ]);
  return {
    id,
    name: board.name,
    url: board.url,
    syncedAt: isoOrNull(board.synced_at),
    lists: lists.rows,
    labels: labels.rows,
    members: members.rows,
    cards: cards.rows.map((r) => ({
      id: r.id,
      listId: r.list_id,
      name: r.name,
      url: r.short_url,
      pos: r.pos,
      due: isoOrNull(r.due),
      dueComplete: r.due_complete,
      labels: r.labels ?? [],
      members: r.members ?? [],
      separator: r.cover?.size === 'full' && !(r.members ?? []).length,
    })),
  };
}

const CARD_SELECT_VIEW = `
  SELECT c.id, c.list_id, c.name, c.pos, c.due, c.due_complete, c.closed, c.is_template, c.cover, c.short_url, c.last_activity,
         COALESCE((SELECT array_agg(member_id ORDER BY ord, member_id) FROM card_members WHERE card_id = c.id), '{}') AS members,
         COALESCE((SELECT array_agg(label_id ORDER BY ord, label_id) FROM card_labels WHERE card_id = c.id), '{}') AS labels
  FROM board_cards c`;

export interface BoardStatus {
  id: string;
  name: string;
  cards: number;
  openCards: number;
  actions: number;
  syncedAt: string | null;
}

/** Aktarılan panoların özeti (Geçiş sayfası) */
export async function boardStatuses(db: Db): Promise<BoardStatus[]> {
  const r = await db.query<{ id: string; name: string; cards: string; open_cards: string; actions: string; synced_at: unknown }>(
    `SELECT b.id, b.name, b.synced_at,
            (SELECT count(*) FROM board_cards c WHERE c.board_id = b.id) AS cards,
            (SELECT count(*) FROM board_cards c WHERE c.board_id = b.id AND NOT c.closed) AS open_cards,
            (SELECT count(*) FROM card_actions a WHERE a.board_id = b.id) AS actions
     FROM boards b ORDER BY b.name`,
  );
  return r.rows.map((x) => ({ id: x.id, name: x.name, cards: Number(x.cards), openCards: Number(x.open_cards), actions: Number(x.actions), syncedAt: isoOrNull(x.synced_at) }));
}

interface CardRow {
  id: string;
  list_id: string;
  name: string;
  due: unknown;
  due_complete: boolean;
  closed: boolean;
  is_template: boolean;
  cover: TrelloCard['cover'];
  short_url: string;
  last_activity: unknown;
  members: string[] | null;
  labels: string[] | null;
}

const CARD_SELECT = `
  SELECT c.id, c.list_id, c.name, c.due, c.due_complete, c.closed, c.is_template, c.cover, c.short_url, c.last_activity,
         COALESCE((SELECT array_agg(member_id ORDER BY ord, member_id) FROM card_members WHERE card_id = c.id), '{}') AS members,
         COALESCE((SELECT array_agg(label_id ORDER BY ord, label_id) FROM card_labels WHERE card_id = c.id), '{}') AS labels
  FROM board_cards c`;

const toCard = (r: CardRow): TrelloCard => ({
  id: r.id,
  name: r.name,
  idList: r.list_id,
  idLabels: r.labels ?? [],
  idMembers: r.members ?? [],
  due: isoOrNull(r.due),
  dueComplete: r.due_complete,
  dateLastActivity: iso(r.last_activity),
  shortUrl: r.short_url,
  closed: r.closed,
  ...(r.is_template ? { isTemplate: true } : {}),
  ...(r.cover ? { cover: r.cover } : {}),
});

interface ActionRow {
  id: string;
  type: string;
  date: unknown;
  member_creator: string | null;
  data: TrelloAction['data'];
}

const toAction = (r: ActionRow): TrelloAction => ({
  id: r.id,
  type: r.type,
  date: iso(r.date),
  ...(r.member_creator ? { idMemberCreator: r.member_creator } : {}),
  data: r.data,
});

/**
 * Panonun rapor anındaki görüntüsü (Trello istemcisinin fetchSnapshot'ıyla aynı sözleşme):
 * açık kartlar + hareketlerinden biri wantsMissingCard'a uyan arşivlenmiş kartlar; hareketler since'ten (ve
 * historyFrom daha eskiyse ondan) itibaren, en yeniden eskiye.
 */
export async function loadSnapshot(db: Db, boardId: string, opts: SnapshotOptions): Promise<BoardSnapshot> {
  // Pano uzun kimliğiyle ya da Trello'nun kısa kimliğiyle (url'deki /b/<kısa kimlik>; TRELLO_BOARD_IDS bunu kullanır) bulunur
  const board = (
    await db.query<{ id: string; name: string; url: string }>(
      `SELECT id, name, url FROM boards WHERE id = $1 OR url LIKE '%/b/' || $1 || '/%' OR url LIKE '%/b/' || $1 ORDER BY (id = $1) DESC LIMIT 1`,
      [boardId],
    )
  ).rows[0];
  if (!board) throw new Error(`Pano bulunamadı: ${boardId}. Önce Trello'dan aktarın.`);
  boardId = board.id;
  const lists = (await db.query<TrelloList>(`SELECT id, name, closed, pos FROM board_lists WHERE board_id = $1 ORDER BY pos`, [boardId])).rows;
  const labels = (await db.query<TrelloLabel>(`SELECT id, name, color FROM labels WHERE board_id = $1 ORDER BY id`, [boardId])).rows;
  const members = (
    await db.query<{ id: string; fullName: string; username: string }>(
      `SELECT m.id, m.full_name AS "fullName", m.username FROM members m JOIN board_members bm ON bm.member_id = m.id WHERE bm.board_id = $1 ORDER BY m.id`,
      [boardId],
    )
  ).rows as TrelloMember[];

  const open = (await db.query<CardRow>(`${CARD_SELECT} WHERE c.board_id = $1 AND NOT c.closed`, [boardId])).rows.map(toCard);
  let since = opts.since;
  const extended = opts.historyFrom?.(open, lists);
  if (extended && extended.getTime() < since.getTime()) since = extended;

  const actions = (
    await db.query<ActionRow>(
      `SELECT id, type, date, member_creator, data FROM card_actions WHERE board_id = $1 AND date >= $2 ORDER BY date DESC, id DESC`,
      [boardId, since.toISOString()],
    )
  ).rows.map(toAction);

  // Arşivlenmiş kartlar: yalnızca hareketlerinden biri istenenlerden olanlar (örn. dönemde yayına alınıp sonra arşivlenen)
  const wanted = opts.wantsMissingCard ?? (() => true);
  const openIds = new Set(open.map((c) => c.id));
  const missing = [...new Set(actions.filter((a) => a.data.card?.id && !openIds.has(a.data.card.id) && wanted(a)).map((a) => a.data.card!.id))];
  const archived = missing.length
    ? (await db.query<CardRow>(`${CARD_SELECT} WHERE c.board_id = $1 AND c.closed AND c.id = ANY($2::text[])`, [boardId, missing])).rows.map(toCard)
    : [];

  return {
    board: { id: board.id, name: board.name, url: board.url },
    lists,
    labels,
    members,
    cards: [...open, ...archived],
    actions,
    actionsSince: since.toISOString(),
    fetchedAt: new Date().toISOString(),
  };
}
