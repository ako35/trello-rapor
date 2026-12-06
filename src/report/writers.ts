import type { BoardSnapshot, TrelloAction, TrelloCard } from '../trello/types.ts';
import { nextWeekStart, writerWeek, type WriterWeek } from '../schedule.ts';
import { fold, isSeparator, makeNameMatcher, type AnalyzeOptions } from './analyze.ts';

/**
 * Yazar hedefleri ve puanlama.
 *
 * - Teslim alanı: revize listeleri ve onay aşamaları (yazım aşamasından sonraki ilk onay listesi ve sonrası, yayın
 *   dahil). Makalenin revizeye gitmesi de yazarın görevini tamamladığı anlamına gelir.
 * - Biten makale: makalenin teslim alanına İLK kez girişi: yazım ya da transkript aşamasından taşınarak ya da kartın
 *   doğrudan teslim alanında (İç Onay, Revize…) açılmasıyla (kullanıcı kararı 2026-12-01; bazı yazarlar makaleyi yazıp
 *   kartı doğrudan İç Onay'da açıyor). Okunan geçmişte teslim alanında zaten görünen makale (revizede bekleyen eski
 *   makale, revizeden onaya geçiş, geri gönderildikten sonra yeniden teslim) sayılmaz.
 * - Makale teslim anında karta atanmış kişilere sayılır; o anda kartta kimse yoksa teslimden sonraki LATE_ASSIGN_MS
 *   içinde karta eklenenlere (yazar kendini birkaç dakika sonra ekleyebiliyor; kullanıcı kararı "kendini eklesin").
 *   Kartı açan ya da taşıyan kişiye yazılmaz.
 * - Geri gönderilen: teslim alanından yazım listesine geri taşınan makale (hafta içinde makale başına bir kez), o anda
 *   karta atanmış kişilere sayılır. Onaydan revizeye gitmek geri gönderme sayılmaz.
 * - Hedef haftalıktır: takvim haftası, Pazartesi 00:00 – Pazar 24:00 (rapor saat dilimi; kullanıcı kararı 2026-12-01).
 *   Panel bu haftayı gösterir (Pazartesi sıfırlanır), e-posta biten haftayı. Rapor sıklığından bağımsızdır; aylık
 *   raporda da hedef çarpılmaz.
 * - Devreden hedef (kullanıcı kararı 2026-12-06): bir haftada hedefin eksik kalan kısmı sonraki haftanın hedefine eklenir
 *   ve kapanana kadar birikerek devreder (haftanın hedefi = sabit hedef + devreden; eksik = hedef − biten). Fazla yazılan
 *   sonraki haftaya geçmez (devreden sıfırın altına inmez). Devir CARRY_FROM haftasından (30 Kasım 2026) başlar; daha
 *   önceki haftalar sayılmaz. Her haftanın sabit hedefi o haftada geçerli olan hedeftir (ayarlardaki hedef geçmişi);
 *   o hafta hedefi olmayan yazarın devredeni sıfırlanır.
 * - Puan: hedefe ulaşma oranı × 100 (hedefin tamamı 100), en fazla SCORE_CAP; her geri gönderilen makale için
 *   RETURN_PENALTY puan düşülür; puan sıfırın altına inmez. Hedef, devredenle birlikte haftanın hedefidir.
 * - Yalnızca hedefi olan kişiler puanlanır.
 */
export const SCORE_CAP = 150;
/** Devreden hedefin başladığı hafta (bu tarihin Pazartesi–Pazar haftası; kullanıcı kararı 2026-12-06: "bu haftanın eksiği devretsin") */
export const CARRY_FROM = '2026-11-30';
export const RETURN_PENALTY = 5;
/** Teslim anında kartta kimse yoksa, teslimden sonra bu süre içinde karta eklenen kişiye sayılır */
export const LATE_ASSIGN_MS = 24 * 3_600_000;

/** Kişi → haftalık hedef. Anahtar Trello üye kimliği, tam adı ya da kullanıcı adı olabilir. */
export type WriterTargets = Record<string, number>;

/**
 * Hedef geçmişi: her kayıt, `from` haftasından (Pazartesi 00:00) bir sonraki kayda kadar geçerli hedefler. Panelde hedef
 * değişince o haftadan geçerli yeni kayıt eklenir; geçmiş haftaların devredeni kendi hedefiyle hesaplanır.
 */
export type TargetHistory = { from: string; targets: WriterTargets }[];

export interface WriterCardRef {
  id: string;
  name: string;
  url: string;
  at: string;
  /** Teslimde/geri göndermede makalenin geldiği liste (örn. "Makaleye Başlananlar", "Makale Revize") */
  from?: string;
}

export interface WriterScore {
  id: string;
  name: string;
  weeklyTarget: number;
  /** Önceki haftalardan devreden eksik (eski arşiv kayıtlarında yoktur) */
  carried?: number;
  /** Haftanın hedefi: sabit haftalık hedef + devreden */
  target: number;
  /** Hafta içinde biten (revizeye ya da onaya ilk kez teslim edilen ya da doğrudan orada açılan) makale */
  delivered: number;
  /** Hafta içinde teslimden sonra yazım listesine geri gönderilen makale */
  returned: number;
  /** delivered / target (yüzde, sınırsız) */
  ratioPct: number;
  score: number;
  met: boolean;
  deliveredCards: WriterCardRef[];
  returnedCards: WriterCardRef[];
}

export interface WriterScores {
  /** Puanın baktığı takvim haftası: Pazartesi 00:00 ve bitiş (bu haftada rapor anı, biten haftada sonraki Pazartesi 00:00) */
  windowStart: string;
  windowEnd: string;
  /** current: bu hafta (panel), previous: biten hafta (e-posta); eski arşiv kayıtlarında yoktur */
  week?: WriterWeek;
  /** Teslimin sayıldığı ilk onay aşaması; panoda yazım aşaması bulunamazsa null */
  approvalStage: string | null;
  /** Teslim sayılan revize listeleri (örn. "Makale Revize"); eski arşiv kayıtlarında yoktur */
  reviseStages?: string[];
  /** Puanı yüksekten düşüğe */
  writers: WriterScore[];
  /** Hedefi verilmiş ama panoda bulunamayan kişiler (yanlış ad ya da panodan ayrılmış) */
  unknownTargets: string[];
  scoreCap: number;
  returnPenalty: number;
}

type Opts = Pick<AnalyzeOptions, 'now' | 'doneListNames' | 'ignoreListNames' | 'reviseListNames' | 'writerListNames'>;

const time = (iso: string): number => Date.parse(iso);
const isMove = (a: TrelloAction): boolean => a.type === 'updateCard' && !!a.data.listAfter && !!a.data.listBefore;
const isMemberAction = (a: TrelloAction): boolean => a.type === 'addMemberToCard' || a.type === 'removeMemberFromCard';
const isCreate = (a: TrelloAction): boolean => a.type === 'createCard' && !!a.data.list;
const memberOf = (a: TrelloAction): string | undefined => a.data.idMember ?? a.data.member?.id;

/** Hedef anahtarlarını panodaki üyelere eşler (kimlik, ad ya da kullanıcı adıyla; büyük/küçük harf ve Türkçe karakter önemsiz). */
export function resolveTargets(targets: WriterTargets, members: BoardSnapshot['members']): { byId: Map<string, number>; unknown: string[] } {
  const byId = new Map<string, number>();
  const unknown: string[] = [];
  for (const [key, weekly] of Object.entries(targets)) {
    if (!(weekly > 0)) continue;
    const k = fold(key);
    const m = members.find((x) => x.id === key || fold(x.fullName) === k || fold(x.username) === k);
    if (m) byId.set(m.id, weekly);
    else unknown.push(key);
  }
  return { byId, unknown };
}

export function scoreFor(delivered: number, target: number, returned: number): number {
  if (target <= 0) return 0;
  const base = Math.min(SCORE_CAP, Math.round((delivered / target) * 100));
  return Math.max(0, base - RETURN_PENALTY * returned);
}

export function scoreWriters(
  snap: BoardSnapshot,
  o: Opts,
  targets: WriterTargets,
  {
    timezone = 'Europe/Istanbul',
    week = 'current',
    history,
    carryFrom = CARRY_FROM,
  }: { timezone?: string; week?: WriterWeek; history?: TargetHistory; carryFrom?: string } = {},
): WriterScores {
  const { start, end } = writerWeek(o.now, timezone, week);
  const { byId, unknown } = resolveTargets(targets, snap.members);
  const empty: WriterScores = {
    windowStart: new Date(start).toISOString(),
    windowEnd: new Date(end).toISOString(),
    week,
    approvalStage: null,
    reviseStages: [],
    writers: [],
    unknownTargets: unknown,
    scoreCap: SCORE_CAP,
    returnPenalty: RETURN_PENALTY,
  };
  if (!byId.size) return empty;

  const isDone = makeNameMatcher(o.doneListNames);
  const isIgnored = makeNameMatcher(o.ignoreListNames ?? []);
  const isRevise = makeNameMatcher(o.reviseListNames ?? []);
  const isWriter = makeNameMatcher(o.writerListNames ?? []);
  type Kind = 'off' | 'done' | 'revise' | 'writer' | 'other';
  const kindOf = (name: string): Kind =>
    isIgnored(name) ? 'off' : isDone(name) ? 'done' : isRevise(name) ? 'revise' : isWriter(name) ? 'writer' : 'other';

  const listById = new Map(snap.lists.map((l) => [l.id, l]));
  const open = snap.lists.filter((l) => !l.closed).sort((a, b) => a.pos - b.pos);
  const writerLists = open.filter((l) => kindOf(l.name) === 'writer');
  const lastWriter = writerLists.at(-1);
  const approval = lastWriter ? open.find((l) => l.pos > lastWriter.pos && (kindOf(l.name) === 'other' || kindOf(l.name) === 'done')) : undefined;

  const memberName = (id: string): string => {
    const m = snap.members.find((x) => x.id === id);
    return m?.fullName.trim() || m?.username || 'Panodan ayrılmış üye';
  };
  const scores = new Map<string, WriterScore>(
    [...byId].map(([id, weekly]) => {
      const target = Math.max(1, Math.round(weekly));
      return [id, { id, name: memberName(id), weeklyTarget: weekly, carried: 0, target, delivered: 0, returned: 0, ratioPct: 0, score: 0, met: false, deliveredCards: [], returnedCards: [] }];
    }),
  );
  if (!approval) return finish(empty, scores);

  // Yayın listelerinden sonra duran listeler (kişisel ya da arşiv listeleri) teslim sayılmaz
  const lastDone = open.filter((l) => kindOf(l.name) === 'done').at(-1);
  const posOf = (ref: { id: string; name?: string } | undefined): number | undefined => (ref ? listById.get(ref.id)?.pos : undefined);
  const kindOfRef = (ref: { id: string; name?: string } | undefined): Kind => kindOf(listById.get(ref?.id ?? '')?.name ?? ref?.name ?? '');
  const isApproval = (ref: { id: string; name?: string } | undefined): boolean => {
    const p = posOf(ref);
    if (p === undefined || p < approval.pos) return false;
    if (lastDone && p > lastDone.pos) return false;
    return kindOfRef(ref) !== 'off';
  };
  /** Teslim alanı: revize listeleri ve onay aşamaları */
  const inZone = (ref: { id: string; name?: string } | undefined): boolean => !!ref && (kindOfRef(ref) === 'revise' || isApproval(ref));
  const reviseStages = open.filter((l) => kindOf(l.name) === 'revise').map((l) => l.name);

  const cardById = new Map(snap.cards.map((c) => [c.id, c]));
  const byCard = new Map<string, TrelloAction[]>();
  for (const a of snap.actions) {
    const id = a.data.card?.id;
    if (!id || !(isMove(a) || isMemberAction(a) || isCreate(a))) continue;
    let list = byCard.get(id);
    if (!list) byCard.set(id, (list = []));
    list.push(a);
  }
  for (const list of byCard.values()) list.sort((x, y) => time(x.date) - time(y.date));

  /** Karta t anında atanmış kişiler: bugünkü üyelerden sonraki hareketler geri alınır; kart yoksa baştan yürünür. */
  const assigneesAt = (cardId: string, card: TrelloCard | undefined, t: number): string[] => {
    const acts = (byCard.get(cardId) ?? []).filter(isMemberAction);
    if (card) {
      const set = new Set(card.idMembers);
      for (const a of [...acts].reverse()) {
        if (time(a.date) <= t) break;
        const m = memberOf(a);
        if (!m) continue;
        if (a.type === 'addMemberToCard') set.delete(m);
        else set.add(m);
      }
      return [...set];
    }
    const set = new Set<string>();
    for (const a of acts) {
      if (time(a.date) > t) break;
      const m = memberOf(a);
      if (!m) continue;
      if (a.type === 'addMemberToCard') set.add(m);
      else set.delete(m);
    }
    return [...set];
  };
  /**
   * Teslimin sayılacağı kişiler: teslim anında kartta olanlar; kimse yoksa teslimden sonraki LATE_ASSIGN_MS içinde karta
   * eklenenler (Mehmet Dulkadir kartı İç Onay'a taşıyıp kendini 7 dakika sonra ekledi; 2026-12-01).
   */
  const creditedAt = (cardId: string, card: TrelloCard | undefined, t: number): string[] => {
    const now = assigneesAt(cardId, card, t);
    if (now.length) return now;
    const late = (byCard.get(cardId) ?? []).filter((a) => a.type === 'addMemberToCard' && time(a.date) > t && time(a.date) - t <= LATE_ASSIGN_MS);
    return [...new Set(late.map(memberOf).filter((m): m is string => !!m))];
  };

  // Bu hafta: Pazartesi 00:00'dan rapor anına kadar (dahil); biten hafta: sonraki Pazartesi 00:00 hariç
  const inPeriod = (iso: string): boolean => {
    const t = time(iso);
    return t >= start && (week === 'current' ? t <= end : t < end);
  };
  const refOf = (cardId: string, card: TrelloCard | undefined, a: TrelloAction): WriterCardRef => ({
    id: cardId,
    name: card?.name ?? a.data.card?.name ?? '(silinmiş kart)',
    url: card?.shortUrl ?? (a.data.card?.shortLink ? `https://trello.com/c/${a.data.card.shortLink}` : ''),
    at: a.date,
    from: listById.get(a.data.listBefore?.id ?? '')?.name ?? a.data.listBefore?.name,
  });

  /** Bütün teslimler (okunan geçmişin tamamı): bu haftanın biten listesi ve önceki haftaların devredeni için */
  const deliveries: { t: number; members: string[] }[] = [];
  for (const [cardId, acts] of byCard) {
    const card = cardById.get(cardId);
    if (card && (card.isTemplate || isSeparator(card))) continue;
    const moves = acts.filter(isMove);

    // Biten: teslim alanına (revize ya da onay) ilk giriş: dışarıdan taşınma ya da kartın doğrudan orada açılması. Okunan
    // geçmişte teslim alanına dokunan ilk hareket bir giriş değilse (makale zaten revizede/onaydaydı) yeniden teslim
    // sayılır ve puana yazılmaz.
    const first = acts.find((a) => (isCreate(a) && inZone(a.data.list)) || (isMove(a) && (inZone(a.data.listBefore) || inZone(a.data.listAfter))));
    if (first && (isCreate(first) || !inZone(first.data.listBefore))) {
      const members = creditedAt(cardId, card, time(first.date));
      deliveries.push({ t: time(first.date), members });
      if (inPeriod(first.date)) {
        for (const id of members) {
          const s = scores.get(id);
          if (s) s.deliveredCards.push(refOf(cardId, card, first));
        }
      }
    }

    // Geri gönderilen: teslim alanından yazım listesine (hafta içinde makale başına bir kez); revizeye gitmek ceza değil
    const back = moves.find((a) => inPeriod(a.date) && inZone(a.data.listBefore) && kindOfRef(a.data.listAfter) === 'writer');
    if (back) {
      for (const id of assigneesAt(cardId, card, time(back.date))) {
        const s = scores.get(id);
        if (s) s.returnedCards.push(refOf(cardId, card, back));
      }
    }
  }

  // Devreden hedef: CARRY_FROM haftasından puanlanan haftaya kadar her haftanın eksiği birikerek sonrakine geçer
  const carryStart = writerWeek(new Date(`${carryFrom}T12:00:00Z`), timezone, 'current').start;
  const periods = (history ?? [])
    .map((e) => ({ from: time(e.from), byId: resolveTargets(e.targets, snap.members).byId }))
    .filter((e) => Number.isFinite(e.from))
    .sort((a, b) => a.from - b.from);
  /** O haftada geçerli sabit hedef: hedef geçmişinde o haftadan önceki son kayıt; geçmiş yoksa bugünkü hedef */
  const weeklyAt = (weekStart: number, id: string): number => {
    let found: Map<string, number> | undefined;
    for (const p of periods) if (p.from <= weekStart) found = p.byId;
    return (found ?? byId).get(id) ?? 0;
  };
  for (const s of scores.values()) {
    let carry = 0;
    for (let w = carryStart; w < start; ) {
      const next = nextWeekStart(w, timezone);
      const weekly = weeklyAt(w, s.id);
      if (weekly > 0) {
        const goal = Math.max(1, Math.round(weekly)) + carry;
        const done = deliveries.filter((d) => d.t >= w && d.t < next && d.members.includes(s.id)).length;
        carry = Math.max(0, goal - done); // fazla yazılan devretmez
      } else carry = 0; // o hafta hedefi yoktu
      w = next;
    }
    s.carried = carry;
    s.target += carry;
  }

  return finish({ ...empty, approvalStage: approval.name, reviseStages }, scores);
}

function finish(base: WriterScores, scores: Map<string, WriterScore>): WriterScores {
  const writers = [...scores.values()].map((s) => {
    const delivered = s.deliveredCards.length;
    const returned = s.returnedCards.length;
    const byNewest = (x: WriterCardRef, y: WriterCardRef): number => time(y.at) - time(x.at);
    return {
      ...s,
      delivered,
      returned,
      ratioPct: Math.round((delivered / s.target) * 100),
      score: scoreFor(delivered, s.target, returned),
      met: delivered >= s.target,
      deliveredCards: [...s.deliveredCards].sort(byNewest),
      returnedCards: [...s.returnedCards].sort(byNewest),
    };
  });
  writers.sort((a, b) => b.score - a.score || b.delivered - a.delivered || a.name.localeCompare(b.name, 'tr'));
  return { ...base, writers };
}
