import type { BoardSnapshot, TrelloAction, TrelloCard, TrelloLabel } from '../trello/types.ts';

export interface AnalyzeOptions {
  now: Date;
  periodDays: number;
  dueSoonDays: number;
  staleDays: number;
  doneListNames: string[];
}

export interface LabelTag {
  name: string;
  color: string | null;
}

export interface CardRef {
  id: string;
  name: string;
  url: string;
  listName: string;
  members: string[];
  labels: LabelTag[];
  due: string | null;
  /** Gecikme: teslim tarihinden bu yana geçen tam gün (0 = bugün gecikti) */
  daysLate?: number;
  /** Yaklaşan teslim: kalan tam gün (0 = bugün) */
  daysLeft?: number;
  /** Tamamlanan: tamamlanan listeye taşındığı an */
  completedAt?: string;
  /** Bekleyen: son hareketten bu yana geçen gün */
  idleDays?: number;
}

export interface ListStat {
  id: string;
  name: string;
  count: number;
  done: boolean;
}

export interface LabelStat {
  key: string;
  name: string;
  color: string | null;
  /** Açık (tamamlanmamış) kart sayısı */
  open: number;
  /** Dönem içinde tamamlanan kart sayısı */
  completed: number;
}

export interface MemberStat {
  id: string;
  name: string;
  open: number;
  overdue: number;
  completed: number;
}

export interface Totals {
  /** Tamamlanmamış listelerdeki açık kartlar */
  active: number;
  /** Tamamlanan listelerde duran kartlar */
  done: number;
  /** done / (active + done) */
  progressPct: number;
  created: number;
  completed: number;
  overdue: number;
  dueSoon: number;
  unassigned: number;
  stale: number;
}

export interface BoardStats {
  board: { id: string; name: string; url: string };
  period: { start: string; end: string; days: number };
  doneListNames: string[];
  totals: Totals;
  lists: ListStat[];
  labels: LabelStat[];
  members: MemberStat[];
  overdue: CardRef[];
  dueSoon: CardRef[];
  completed: CardRef[];
  stale: CardRef[];
}

const DAY = 86_400_000;
export const NO_LABEL = '__none__';
export const UNASSIGNED = '__none__';

/** Karşılaştırma için sadeleştirir: küçük harf (Türkçe kurallarıyla), aksan ve ı/i farkı yok. */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

/** Liste adı anahtar kelimelerden birini içeriyorsa o liste "tamamlandı" sayılır. */
export function makeDoneMatcher(keywords: string[]): (listName: string) => boolean {
  const keys = keywords.map(fold).filter(Boolean);
  return (name) => {
    const n = fold(name);
    return keys.some((k) => n.includes(k));
  };
}

const COLOR_NAMES: Record<string, string> = {
  green: 'Yeşil',
  yellow: 'Sarı',
  orange: 'Turuncu',
  red: 'Kırmızı',
  purple: 'Mor',
  blue: 'Mavi',
  sky: 'Açık mavi',
  lime: 'Fıstık yeşili',
  pink: 'Pembe',
  black: 'Siyah',
};

export function labelName(label: Pick<TrelloLabel, 'name' | 'color'>): string {
  const base = label.color?.replace(/_(dark|light)$/, '') ?? '';
  return label.name.trim() || COLOR_NAMES[base] || 'Adsız etiket';
}

const isDueComplete = (c: TrelloCard): boolean => c.dueComplete ?? c.badges?.dueComplete ?? false;
const time = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

export function analyze(snap: BoardSnapshot, o: AnalyzeOptions): BoardStats {
  const now = o.now.getTime();
  const start = now - o.periodDays * DAY;
  const inPeriod = (iso: string): boolean => {
    const t = time(iso);
    return t >= start && t <= now;
  };

  const isDoneName = makeDoneMatcher(o.doneListNames);
  const listById = new Map(snap.lists.map((l) => [l.id, l]));
  const doneListIds = new Set(snap.lists.filter((l) => isDoneName(l.name)).map((l) => l.id));
  const labelById = new Map(snap.labels.map((l) => [l.id, l]));
  const memberById = new Map(snap.members.map((m) => [m.id, m]));
  const cardById = new Map(snap.cards.map((c) => [c.id, c]));

  const memberName = (id: string): string => {
    const m = memberById.get(id);
    return m?.fullName.trim() || m?.username || 'Panodan ayrılmış üye';
  };
  const isVisible = (c: TrelloCard): boolean => {
    const list = listById.get(c.idList);
    return !c.closed && !!list && !list.closed;
  };

  const ref = (c: TrelloCard, extra: Partial<CardRef> = {}): CardRef => ({
    id: c.id,
    name: c.name,
    url: c.shortUrl,
    listName: listById.get(c.idList)?.name ?? '',
    members: c.idMembers.map(memberName),
    labels: c.idLabels
      .map((id) => labelById.get(id))
      .filter((l): l is TrelloLabel => !!l)
      .map((l) => ({ name: labelName(l), color: l.color })),
    due: c.due,
    ...extra,
  });

  const visible = snap.cards.filter(isVisible);
  const active = visible.filter((c) => !doneListIds.has(c.idList));
  const doneNow = visible.filter((c) => doneListIds.has(c.idList));

  // --- Gecikenler, yaklaşan teslimler, bekleyen işler ---
  const withOpenDue = active.filter((c) => c.due && !isDueComplete(c) && Number.isFinite(time(c.due)));
  const overdueCards = withOpenDue.filter((c) => time(c.due) < now).sort((a, b) => time(a.due) - time(b.due));
  const dueSoonCards = withOpenDue
    .filter((c) => time(c.due) >= now && time(c.due) <= now + o.dueSoonDays * DAY)
    .sort((a, b) => time(a.due) - time(b.due));
  const staleCards = active
    .filter((c) => time(c.dateLastActivity) < now - o.staleDays * DAY)
    .sort((a, b) => time(a.dateLastActivity) - time(b.dateLastActivity));

  // --- Dönem içinde tamamlananlar: bir karta ait dönemdeki SON liste değişikliği tamamlanan listeye ise ---
  const lastMove = new Map<string, TrelloAction>();
  for (const a of [...snap.actions].sort((x, y) => time(x.date) - time(y.date))) {
    if (a.type !== 'updateCard' || !a.data.listAfter || !a.data.card?.id || !inPeriod(a.date)) continue;
    lastMove.set(a.data.card.id, a);
  }
  const completed: { ref: CardRef; card: TrelloCard | undefined }[] = [];
  for (const [cardId, a] of lastMove) {
    const after = a.data.listAfter!;
    if (!doneListIds.has(after.id) && !isDoneName(after.name ?? '')) continue;
    const card = cardById.get(cardId);
    // Tamamlandıktan sonra yeniden açılmış (hâlâ görünür ve tamamlanmamış bir listede) ise sayılmaz.
    if (card && isVisible(card) && !doneListIds.has(card.idList)) continue;
    completed.push({
      card,
      ref: card
        ? ref(card, { completedAt: a.date, listName: after.name ?? listById.get(card.idList)?.name ?? '' })
        : {
            id: cardId,
            name: a.data.card?.name ?? '(silinmiş kart)',
            url: a.data.card?.shortLink ? `https://trello.com/c/${a.data.card.shortLink}` : '',
            listName: after.name ?? '',
            members: [],
            labels: [],
            due: null,
            completedAt: a.date,
          },
    });
  }
  completed.sort((x, y) => time(y.ref.completedAt) - time(x.ref.completedAt));

  const created = new Set(
    snap.actions.filter((a) => a.type === 'createCard' && a.data.card?.id && inPeriod(a.date)).map((a) => a.data.card!.id),
  ).size;

  // --- Liste dağılımı ---
  const lists = snap.lists
    .filter((l) => !l.closed)
    .sort((a, b) => a.pos - b.pos)
    .map((l) => ({
      id: l.id,
      name: l.name,
      count: visible.filter((c) => c.idList === l.id).length,
      done: doneListIds.has(l.id),
    }));

  // --- Etiket dağılımı ---
  const labelStats = new Map<string, LabelStat>();
  const labelBucket = (id: string): LabelStat => {
    let s = labelStats.get(id);
    if (!s) {
      const l = labelById.get(id);
      s = l
        ? { key: id, name: labelName(l), color: l.color, open: 0, completed: 0 }
        : { key: NO_LABEL, name: 'Etiketsiz', color: null, open: 0, completed: 0 };
      labelStats.set(s.key, s);
    }
    return s;
  };
  const labelIds = (c: TrelloCard): string[] => {
    const ids = c.idLabels.filter((id) => labelById.has(id));
    return ids.length ? ids : [NO_LABEL];
  };
  for (const c of active) for (const id of labelIds(c)) labelBucket(id).open++;
  for (const { card } of completed) for (const id of card ? labelIds(card) : [NO_LABEL]) labelBucket(id).completed++;
  const labels = [...labelStats.values()].sort(
    (a, b) => b.open + b.completed - (a.open + a.completed) || a.name.localeCompare(b.name, 'tr'),
  );

  // --- Kişi bazlı iş yükü ---
  const memberStats = new Map<string, MemberStat>();
  const memberBucket = (id: string): MemberStat => {
    let s = memberStats.get(id);
    if (!s) {
      s = { id, name: id === UNASSIGNED ? 'Atanmamış' : memberName(id), open: 0, overdue: 0, completed: 0 };
      memberStats.set(id, s);
    }
    return s;
  };
  const assignees = (c: TrelloCard | undefined): string[] => (c && c.idMembers.length ? c.idMembers : [UNASSIGNED]);
  for (const c of active) for (const id of assignees(c)) memberBucket(id).open++;
  for (const c of overdueCards) for (const id of assignees(c)) memberBucket(id).overdue++;
  for (const { card } of completed) for (const id of assignees(card)) memberBucket(id).completed++;
  const members = [...memberStats.values()].sort((a, b) => {
    if (a.id === UNASSIGNED) return 1; // "Atanmamış" her zaman sonda
    if (b.id === UNASSIGNED) return -1;
    return b.open - a.open || b.completed - a.completed || a.name.localeCompare(b.name, 'tr');
  });

  const total = active.length + doneNow.length;
  return {
    board: snap.board,
    period: { start: new Date(start).toISOString(), end: new Date(now).toISOString(), days: o.periodDays },
    doneListNames: snap.lists.filter((l) => doneListIds.has(l.id) && !l.closed).map((l) => l.name),
    totals: {
      active: active.length,
      done: doneNow.length,
      progressPct: total ? Math.round((doneNow.length / total) * 100) : 0,
      created,
      completed: completed.length,
      overdue: overdueCards.length,
      dueSoon: dueSoonCards.length,
      unassigned: active.filter((c) => c.idMembers.length === 0).length,
      stale: staleCards.length,
    },
    lists,
    labels,
    members,
    overdue: overdueCards.map((c) => ref(c, { daysLate: Math.floor((now - time(c.due)) / DAY) })),
    dueSoon: dueSoonCards.map((c) => ref(c, { daysLeft: Math.floor((time(c.due) - now) / DAY) })),
    completed: completed.map((x) => x.ref),
    stale: staleCards.map((c) => ref(c, { idleDays: Math.floor((now - time(c.dateLastActivity)) / DAY) })),
  };
}

/** Birden çok panonun toplamı (raporun en üstündeki özet kutuları için). */
export function sumTotals(stats: BoardStats[]): Totals {
  const t: Totals = { active: 0, done: 0, progressPct: 0, created: 0, completed: 0, overdue: 0, dueSoon: 0, unassigned: 0, stale: 0 };
  for (const s of stats) {
    for (const k of Object.keys(t) as (keyof Totals)[]) if (k !== 'progressPct') t[k] += s.totals[k];
  }
  const total = t.active + t.done;
  t.progressPct = total ? Math.round((t.done / total) * 100) : 0;
  return t;
}
