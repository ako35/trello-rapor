/**
 * Trello'dan okunan ham veri. Yalnızca raporun kullandığı alanlar tanımlıdır.
 * Trello bazı alanları belgelemeden döndürebildiği ya da döndürmeyebildiği için
 * (örn. `dueComplete`) bunlar isteğe bağlıdır; analiz kodu her ikisini de karşılar.
 */
export interface TrelloBoard {
  id: string;
  name: string;
  url: string;
}

export interface TrelloList {
  id: string;
  name: string;
  closed: boolean;
  pos: number;
}

export interface TrelloLabel {
  id: string;
  name: string;
  /** green, yellow, orange, red, purple, blue, sky, lime, pink, black (+ _dark/_light) ya da null */
  color: string | null;
}

export interface TrelloMember {
  id: string;
  fullName: string;
  username: string;
}

export interface TrelloCard {
  id: string;
  name: string;
  idList: string;
  idLabels: string[];
  idMembers: string[];
  /** ISO tarih ya da null */
  due: string | null;
  dueComplete?: boolean;
  badges?: { dueComplete?: boolean };
  dateLastActivity: string;
  shortUrl: string;
  closed: boolean;
}

interface Ref {
  id: string;
  name?: string;
}

/** Pano hareketi. Rapor yalnızca kart oluşturma ve liste değiştirme hareketlerini kullanır. */
export interface TrelloAction {
  id: string;
  type: string;
  date: string;
  idMemberCreator?: string;
  data: {
    card?: Ref & { shortLink?: string };
    list?: Ref;
    listBefore?: Ref;
    listAfter?: Ref;
  };
}

/** Bir panonun rapor anındaki görüntüsü: analiz bu nesne üzerinden, ağdan bağımsız çalışır. */
export interface BoardSnapshot {
  board: TrelloBoard;
  lists: TrelloList[];
  labels: TrelloLabel[];
  members: TrelloMember[];
  /** Açık listelerdeki kartlar + dönem içinde tamamlanıp sonradan arşivlenen kartlar */
  cards: TrelloCard[];
  /** Dönem başından bu yana: createCard ve updateCard:idList */
  actions: TrelloAction[];
  fetchedAt: string;
}
