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
  /** Listedeki sırası (kendi pano sistemi için; rapor kullanmaz) */
  pos?: number;
  /** Şablon kart ("Bu kart bir şablondur"): raporda sayılmaz */
  isTemplate?: boolean;
  /** Kapak. size "full" olan, kimseye atanmamış kartlar liste içinde bölüm başlığı olarak kullanılır; sayılmaz. */
  cover?: { color?: string | null; size?: string | null; idAttachment?: string | null } | null;
}

interface Ref {
  id: string;
  name?: string;
}

/**
 * Pano hareketi. Rapor yalnızca kart oluşturma (createCard, şablondan/kopyalayarak copyCard, başka panodan
 * moveCardToBoard, maddeden convertToCardFromCheckItem), liste değiştirme (updateCard) ve karta üye ekleme/çıkarma
 * (addMemberToCard, removeMemberFromCard: sorumlu süresi için) hareketlerini kullanır.
 */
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
    /** Üye hareketlerinde eklenen/çıkarılan üye */
    idMember?: string;
    member?: Ref;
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
  /** Geçmiş penceresinin başından bu yana kart oluşturma, liste değiştirme ve üye hareketleri */
  actions: TrelloAction[];
  /** Hareketlerin hangi tarihten itibaren okunduğu. Yoksa analiz varsayılan geçmiş penceresini kullanır. */
  actionsSince?: string;
  fetchedAt: string;
}
