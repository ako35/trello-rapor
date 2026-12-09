import type {
  BoardSnapshot,
  TrelloAction,
  TrelloBoard,
  TrelloCard,
  TrelloLabel,
  TrelloList,
  TrelloMember,
} from './types.ts';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class TrelloError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'TrelloError';
  }
}

export interface TrelloClientOptions {
  key: string;
  token: string;
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  /** 429 / 5xx / ağ hatasında en fazla kaç kez yeniden denenecek */
  maxRetries?: number;
}

export interface BoardSummary {
  id: string;
  name: string;
  url: string;
  shortLink: string;
}

export interface SnapshotOptions {
  /** Hareketler bu tarihten itibaren çekilir (dönemden uzun bir geçmiş: aşamada bekleme süresi için). */
  since: Date;
  /**
   * Açık listelerde bulunmayan (arşivlenmiş) kartlardan hangilerinin ayrıca çekileceği.
   * Verilmezse hareketlerde geçen tüm eksik kartlar çekilir.
   */
  wantsMissingCard?: (action: TrelloAction) => boolean;
  /**
   * Kartlar okunduktan sonra geçmişin daha geriye uzatılması gerekiyorsa en erken tarih (örn. hattaki en eski
   * kartın oluşturulduğu gün: sorumlu ve revize süreleri kartın ilk gününden hesaplanabilsin diye).
   */
  historyFrom?: (cards: TrelloCard[], lists: TrelloList[]) => Date | null;
}

const BASE = 'https://api.trello.com/1';
/** `dueComplete` Trello'nun fields listesinde belgelenmiyor; `badges.dueComplete` yedek olarak okunur. */
const CARD_FIELDS = 'name,idList,idLabels,idMembers,due,dueComplete,badges,dateLastActivity,shortUrl,closed,isTemplate,cover,pos';
/** Trello `dueComplete`'i reddederse (400) kullanılan yedek: aynı bilgi `badges.dueComplete`'ten okunur. */
const SAFE_CARD_FIELDS = 'name,idList,idLabels,idMembers,due,badges,dateLastActivity,shortUrl,closed,isTemplate,cover,pos';
/** Kart oluşturma (şablondan ya da kopyalayarak, başka panodan taşıyarak, maddeden çevirerek), liste değiştirme, üye ekleme/çıkarma */
const ACTION_FILTER = 'createCard,copyCard,moveCardToBoard,convertToCardFromCheckItem,updateCard:idList,addMemberToCard,removeMemberFromCard';
const ACTION_PAGE = 1000; // Trello'nun tek seferde döndürdüğü en fazla hareket
const MAX_ACTION_PAGES = 20;
const MISSING_CARD_LIMIT = 300;
const CONCURRENCY = 4;

/** Kart detayı (kendi pano sistemi, aşama 4): açıklama, ekler, kontrol listeleri, yorumlar. Yalnızca okunur. */
export interface CardDetails {
  /** Açıklaması dolu kartlar */
  descriptions: { id: string; desc: string }[];
  attachments: { id: string; cardId: string; name: string; url: string; mimeType: string | null; bytes: number | null; date: string; isUpload: boolean }[];
  checklists: { id: string; cardId: string; name: string; pos: number; items: { id: string; name: string; done: boolean; pos: number }[] }[];
  comments: { id: string; cardId: string; memberId: string | null; author: string | null; text: string; date: string }[];
}

const brief = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function describeFailure(status: number, path: string, body: string): string {
  if (status === 401) {
    return 'Trello yetkilendirmesi reddedildi (401). TRELLO_API_KEY ve TRELLO_TOKEN değerlerini kontrol edin; token iptal edilmiş ya da süresi dolmuş olabilir.';
  }
  if (status === 404) {
    return `Trello'da bulunamadı (404): ${path}. Pano kodunu kontrol edin ve token'ın bu panoya erişimi olduğundan emin olun.`;
  }
  return `Trello isteği başarısız (${status}) ${path}${body ? `: ${body.slice(0, 200)}` : ''}`;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function normalizeCard(c: TrelloCard): TrelloCard {
  return {
    ...c,
    idLabels: Array.isArray(c.idLabels) ? c.idLabels : [],
    idMembers: Array.isArray(c.idMembers) ? c.idMembers : [],
    due: c.due ?? null,
    closed: Boolean(c.closed),
  };
}

export function createTrelloClient(opts: TrelloClientOptions) {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxRetries = opts.maxRetries ?? 4;
  // Anahtar ve token adres satırına değil başlığa konur: loglarda ve hata mesajlarında görünmez.
  const authorization = `OAuth oauth_consumer_key="${opts.key}", oauth_token="${opts.token}"`;

  const backoff = (attempt: number): number => Math.min(10_000, 1_000 * 2 ** attempt) + Math.floor(Math.random() * 250);

  async function get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(url.toString(), {
          headers: { Authorization: authorization, Accept: 'application/json' },
          signal: AbortSignal.timeout(30_000),
        });
      } catch (err) {
        if (attempt < maxRetries) {
          await sleep(backoff(attempt));
          continue;
        }
        throw new TrelloError(`Trello'ya ulaşılamadı (${path}): ${brief(err)}`, 0);
      }
      if (res.ok) return (await res.json()) as T;
      // 429: token başına 10 saniyede 100 istek sınırı aşıldı; 5xx: geçici sunucu hatası
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        await sleep(backoff(attempt));
        continue;
      }
      const body = await res.text().catch(() => '');
      throw new TrelloError(describeFailure(res.status, path, body), res.status);
    }
  }

  const board = (id: string): string => `/boards/${encodeURIComponent(id)}`;

  let cardFields = CARD_FIELDS;
  /** Kart isteği; alan listesi reddedilirse bir kez yedek alanlarla tekrarlar ve bundan sonra onları kullanır. */
  async function getCards<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    try {
      return await get<T>(path, { ...params, fields: cardFields });
    } catch (err) {
      if (!(err instanceof TrelloError) || err.status !== 400 || cardFields === SAFE_CARD_FIELDS) throw err;
      cardFields = SAFE_CARD_FIELDS;
      return get<T>(path, { ...params, fields: cardFields });
    }
  }

  async function fetchActions(boardId: string, since: Date | undefined, filter: string = ACTION_FILTER, extra: Record<string, string> = {}): Promise<TrelloAction[]> {
    const all: TrelloAction[] = [];
    let before: string | undefined;
    for (let page = 0; page < MAX_ACTION_PAGES; page++) {
      const batch = await get<TrelloAction[]>(`${board(boardId)}/actions`, {
        filter,
        ...extra,
        since: since?.toISOString(),
        before,
        limit: ACTION_PAGE,
      });
      all.push(...batch);
      if (batch.length < ACTION_PAGE) break;
      before = batch[batch.length - 1]!.id; // en eski hareketin kimliği: bir önceki sayfa
    }
    return all;
  }

  return {
    get,

    /**
     * Panodaki kartların açıklaması, ekleri, kontrol listeleri ve yorumları (GET; Trello'ya hiçbir şey yazılmaz).
     * Birkaç istekle: kartlar (açıklama + ekler), kontrol listeleri ve yorum hareketleri (sayfalı).
     */
    async fetchCardDetails(boardId: string): Promise<CardDetails> {
      type RawCard = { id: string; desc?: string; attachments?: { id: string; name?: string; url?: string; mimeType?: string | null; bytes?: number | null; date?: string; isUpload?: boolean }[] };
      type RawList = { id: string; idCard: string; name: string; pos: number; checkItems?: { id: string; name: string; state: string; pos: number }[] };
      const [cards, lists, comments] = await Promise.all([
        get<RawCard[]>(`${board(boardId)}/cards`, { filter: 'visible', fields: 'desc', attachments: 'true', attachment_fields: 'name,url,mimeType,bytes,date,isUpload' }),
        get<RawList[]>(`${board(boardId)}/checklists`, { checkItems: 'all', checkItem_fields: 'name,state,pos', fields: 'name,idCard,pos' }),
        fetchActions(boardId, undefined, 'commentCard', { memberCreator_fields: 'fullName,username' }),
      ]);
      return {
        descriptions: cards.filter((c) => (c.desc ?? '').trim()).map((c) => ({ id: c.id, desc: c.desc! })),
        attachments: cards.flatMap((c) =>
          (c.attachments ?? []).map((a) => ({ id: a.id, cardId: c.id, name: a.name ?? '', url: a.url ?? '', mimeType: a.mimeType ?? null, bytes: a.bytes ?? null, date: a.date ?? '', isUpload: !!a.isUpload })),
        ),
        checklists: lists.map((l) => ({
          id: l.id,
          cardId: l.idCard,
          name: l.name,
          pos: l.pos,
          items: (l.checkItems ?? []).map((i) => ({ id: i.id, name: i.name, done: i.state === 'complete', pos: i.pos })),
        })),
        comments: (comments as unknown as { id: string; date: string; idMemberCreator?: string; memberCreator?: { fullName?: string; username?: string }; data: { text?: string; card?: { id: string } } }[])
          .filter((a) => a.data.card?.id && a.data.text)
          .map((a) => ({ id: a.id, cardId: a.data.card!.id, memberId: a.idMemberCreator ?? null, author: a.memberCreator?.fullName?.trim() || a.memberCreator?.username || null, text: a.data.text!, date: a.date })),
      };
    },

    /** Token sahibinin erişebildiği açık panolar (kurulumda pano kodunu bulmak için). */
    async myBoards(): Promise<BoardSummary[]> {
      return get<BoardSummary[]>('/members/me/boards', { filter: 'open', fields: 'name,url,shortLink' });
    },

    async fetchSnapshot(boardId: string, options: SnapshotOptions): Promise<BoardSnapshot> {
      const [info, lists, labels, members, cards] = await Promise.all([
        get<TrelloBoard>(board(boardId), { fields: 'name,url' }),
        get<TrelloList[]>(`${board(boardId)}/lists`, { filter: 'all', fields: 'name,closed,pos' }),
        get<TrelloLabel[]>(`${board(boardId)}/labels`, { fields: 'name,color', limit: 1000 }),
        get<TrelloMember[]>(`${board(boardId)}/members`, { fields: 'fullName,username' }),
        getCards<TrelloCard[]>(`${board(boardId)}/cards`, { filter: 'visible' }),
      ]);
      const extended = options.historyFrom?.(cards, lists);
      const since = extended && extended < options.since ? extended : options.since;
      const actions = await fetchActions(boardId, since);

      // Dönem içinde tamamlanıp sonra arşivlenen kartlar açık kart listesinde yoktur: tek tek çekilir.
      const known = new Set(cards.map((c) => c.id));
      const wants = options.wantsMissingCard ?? (() => true);
      const missing = [
        ...new Set(
          actions
            .filter((a) => a.data.card?.id && !known.has(a.data.card.id) && wants(a))
            .map((a) => a.data.card!.id),
        ),
      ].slice(0, MISSING_CARD_LIMIT);
      const extra = await mapLimit(missing, CONCURRENCY, async (id) => {
        try {
          return await getCards<TrelloCard>(`/cards/${encodeURIComponent(id)}`);
        } catch (err) {
          if (err instanceof TrelloError && err.status === 404) return null; // kart silinmiş
          throw err;
        }
      });

      return {
        board: { id: info.id, name: info.name, url: info.url },
        lists,
        labels,
        members,
        cards: [...cards, ...extra.filter((c): c is TrelloCard => c !== null)].map(normalizeCard),
        actions,
        actionsSince: since.toISOString(),
        fetchedAt: new Date().toISOString(),
      };
    },
  };
}

export type TrelloClient = ReturnType<typeof createTrelloClient>;
