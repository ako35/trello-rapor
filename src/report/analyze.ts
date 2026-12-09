import type { Config } from '../config.ts';
import type { SnapshotOptions } from '../trello/client.ts';
import type { BoardSnapshot, TrelloAction, TrelloCard, TrelloLabel } from '../trello/types.ts';
import type { WriterScores } from './writers.ts';

/**
 * Pano bir üretim hattı olarak okunur: listeler soldan sağa aşamalardır, "tamamlandı" listesi (örn.
 * "Makale Canlı Yayında") hattın sonudur, etiketler serileri gösterir. Kart bir aşamadan sağdaki bir
 * aşamaya taşınınca "ilerledi", soldaki bir aşamaya taşınınca "revizyona döndü" sayılır.
 *
 * Her makale için süre tutulur: kart bir kişiye atanmışken revize ve yayın listeleri dışında geçen süre
 * "sorumluda", revize listelerinde geçen süre "revizede" sayılır. Revizeden çıkan kartta sorumlunun süresi
 * kaldığı yerden devam eder; kart yayına alınınca süreler durur.
 */
export interface AnalyzeOptions {
  now: Date;
  periodDays: number;
  dueSoonDays: number;
  /** Aynı aşamada bu kadar gün ya da daha uzun duran açık kartlar "bekleyen" sayılır */
  staleDays: number;
  doneListNames: string[];
  /** Adı bu kelimelerden birini içeren listeler rapora hiç girmez (örn. seri kataloğu "Onaylanmış Seriler") */
  ignoreListNames?: string[];
  /** Adı bu kelimelerden birini içeren listeler revize sayılır (örn. "Makale Revize") */
  reviseListNames?: string[];
  /**
   * Yazım aşamaları (örn. "Makaleye Başlananlar"): yazarın süresi yalnızca bu listelerde, kart bir kişiye
   * atanmışken işler. Panoda hiçbiri eşleşmezse revize ve yayın dışındaki tüm aşamalar yazım sayılır.
   */
  writerListNames?: string[];
  /**
   * Panelde yazar olarak seçilen üyeler (Trello üye kimliği). Makale listesinde "yazar" bu kişiler arasından
   * seçilir (örn. kartlara ortak atanan kontrol hesabı yazar sayılmaz). Boşsa yazım aşamasında atanmış herkes.
   */
  writerIds?: string[];
  /** "Makale aşamaları" bölümünde izlenen aşamalar (liste adı ya da parçası) ve gün sınırları */
  watchStages?: { name: string; days: number }[];
}

export interface LabelTag {
  name: string;
  color: string | null;
}

/** Bir aşamada geçen toplam süre (aynı aşamaya birden çok giriş toplanır) */
/**
 * Aşamanın hattaki yeri (grafik rengi için): yazımdan önceki hazırlık (örn. Transkript), yazım, revize ya da
 * teslimden sonraki onay ve yayın hazırlığı aşamaları.
 */
export type StagePhase = 'prep' | 'writer' | 'revise' | 'review';

export interface StageTime {
  name: string;
  days: number;
  /** Kart bu aşamadayken okunan geçmiş başladı: gerçek süre daha uzun */
  atLeast?: boolean;
  /** Aşamanın hattaki yeri; eski arşiv kayıtlarında yoktur */
  phase?: StagePhase;
}

/** Bir makalenin hatta geçirdiği süre (gün, ondalıklı), kartın oluşturulduğu andan yayına alınana ya da bugüne kadar. */
export interface CardTimes {
  /** Yazarın gerçek süresi: yazım aşamalarında, kart bir kişiye atanmışken geçen süre */
  writerDays: number;
  /** Revize listelerinde geçen süre */
  reviseDays: number;
  /** Revizeye kaç kez girdi */
  reviseCount: number;
  /** Diğer aşamalarda (onaylar, görsel, SEO, yayına hazır…) geçen süre */
  otherDays: number;
  /** Yazım aşamasında kimseye atanmamışken (örn. sıra beklerken) geçen süre */
  waitDays: number;
  /** Aşama başına süre, pano sırasıyla (yalnızca süre geçen aşamalar) */
  stages: StageTime[];
  /**
   * Kart okunan hareket geçmişinden eski: başlangıçtaki süre bilinmez, bu kalemdeki değer bir alt sınırdır
   * ("90+ gün" gibi gösterilir).
   */
  atLeast?: 'writer' | 'revise' | 'other' | 'wait';
}

/** Aşama başına ortalama süre: hattaki ve dönemde yayına alınan makalelerin o aşamada geçirdiği süre */
export interface StageTimeStat {
  name: string;
  avgDays: number;
  /** Ortalamaya giren makalelerden en az biri için süre alt sınır */
  atLeast: boolean;
  /** Bu aşamada süre geçirmiş makale sayısı */
  cards: number;
}

/**
 * Aşamada ortalama kalma süresi (kullanıcı isteği 2026-11-29, "Makale aşamaları" karşılaştırması): son
 * DWELL_WINDOW_DAYS günde aşamadan çıkan makalelerin o aşamaya girişten çıkışa kadar kaldığı süre. Her geçiş ayrı
 * sayılır (bekleme sayacı gibi son girişten); girişi okunan geçmişten eski ve bir dakikadan kısa (yanlış taşıma)
 * kalışlar girmez.
 */
export interface StageDwellStat {
  name: string;
  /** Geçiş başına ortalama gün (0,1 güne yuvarlı) */
  avgDays: number;
  /** Ortalamaya giren geçiş (aşamadan çıkış) sayısı; her zaman en az 1 */
  passes: number;
  /** Bu geçişleri yapan farklı makale sayısı */
  cards: number;
  /** Aşamanın hattaki yeri (renk ve "en uzun bekleme" seçimi: hazırlık aşaması seçilmez) */
  phase: StagePhase;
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
  /** Yayına alınan: tamamlanan listeye taşındığı an */
  completedAt?: string;
  /**
   * Bekleyen: bekleme sayacı, tam gün. Bulunduğu aşamaya girdiğinden bu yana; teslimden önceki aşamalarda (hazırlık,
   * yazım, revize) yazar karta sonradan atandıysa atandığından bu yana (assignedAt).
   */
  daysInStage?: number;
  /** true: aşamaya giriş, okunan hareket geçmişinden eski; gerçek süre daysInStage'den uzun */
  daysInStageAtLeast?: boolean;
  /** Makale listesi: şu anki aşamaya son giriş anı (her aşama değişikliğinde yenilenir; sayaç assignedAt yoksa buradan başlar) */
  stageSince?: string;
  /** Makale listesi: bu aşamaya hangi aşamadan gelindiği; yoksa kart bu aşamada oluşturuldu */
  stageFrom?: string;
  /** Makale listesi: teslimden önceki bir aşamada (hazırlık, yazım, revize) aşamaya girişten sonra yazarın karta atandığı an; bekleme sayacı buradan başlar */
  assignedAt?: string;
  /** Makale listesi: assignedAt anında atanan yazar */
  assignedTo?: string;
  /** Geri gönderilen: hangi aşamadan geri gönderildiği */
  returnedFrom?: string;
  /** Geri gönderilen: hangi aşamaya gönderildiği (kart sonradan ilerlemiş olabilir; şu anki aşaması listName) */
  returnedTo?: string;
  returnedAt?: string;
  /** Sorumluda ve revizede geçen süre (yayına alınanlarda yayın anına kadar) */
  times?: CardTimes;
  /** Makale listesi: yazan kişi(ler), yazım aşamasında en uzun atanmış olan önce (panelde seçilen yazarlar arasından) */
  writers?: string[];
  /** Makale listesi: teslimden sonra düzeltme için geri gönderilme sayısı (onaydan revizeye ya da revizeden yazım listesine) */
  sentBack?: number;
  /** Makale listesi: yazar başına yazım aşamasında karta atanmışken geçen süre (gün), en uzun önce */
  writerTimes?: { name: string; days: number }[];
  /**
   * Makale listesi: makale en son kimde. Karta en son eklenen ve hâlâ kartta olan kişi (yazar seçimine bakılmaz);
   * ekleme okunan geçmişte yoksa en uzun yazan, yazar yoksa karttaki ilk kişi. Kimse yoksa yok.
   */
  holder?: string;
}

export interface StageStat {
  id: string;
  name: string;
  /** Aşamadaki kart sayısı */
  count: number;
  /** Tamamlanan (yayın) aşaması mı */
  done: boolean;
  /** Dönem içinde bu aşamaya giren (taşınan ya da burada oluşturulan) kart; yayın aşamasında dönemde yayına alınan */
  entered: number;
  /** Dönem içinde bu aşamadan çıkan kart; yayın aşamasında yayından geri çekilen */
  left: number;
  /** Aşamadaki kartların bu aşamada bekleme süresinin ortancası (gün); boş ya da tamamlanan aşamada null */
  medianDays: number | null;
  /** true: ortanca kartın süresi okunan geçmişten uzun ("90+ gün") */
  medianAtLeast: boolean;
  /** Uzun süredir bekleyen kart: izlenen aşamaysa sınırını doldurmuş (izlenen aşama yoksa staleDays), değilse 0 */
  stale: number;
}

export interface SeriesStat {
  key: string;
  name: string;
  color: string | null;
  /** Hattaki (henüz yayında olmayan) kart */
  active: number;
  /** Yayında (tamamlanan listelerde) duran kart */
  done: number;
  /** Dönem içinde yayına alınan */
  completed: number;
  /** done / (active + done) */
  progressPct: number;
  /** Hattaki kartların en çok biriktiği aşama */
  topStage: { name: string; count: number } | null;
}

export interface MemberStat {
  id: string;
  name: string;
  /** Hattaki kartları */
  active: number;
  /** Dönem içinde en az bir aşama ilerleyen kartları */
  advanced: number;
  /** Dönem içinde yayına alınan kartları */
  completed: number;
  /** Bekleme sınırını aşmış kartları */
  stale: number;
  overdue: number;
}

export interface Totals {
  /** Hattaki (tamamlanmamış listelerdeki) kartlar */
  active: number;
  /** Tamamlanan (yayın) listelerinde duran kartlar */
  done: number;
  /** done / (active + done) */
  progressPct: number;
  /** Dönem içinde oluşturulan kart */
  created: number;
  /** Dönem içinde yayına alınan (tamamlanan listeye taşınan) kart */
  completed: number;
  overdue: number;
  dueSoon: number;
  unassigned: number;
  /** Aynı aşamada bekleme sınırını aşmış açık kart */
  stale: number;
  /** Dönem içinde en az bir aşama ilerleyen kart. Eski arşiv kayıtlarında yoktur. */
  advanced?: number;
  /** Dönem içinde önceki bir aşamaya geri gönderilen kart. Eski arşiv kayıtlarında yoktur. */
  returned?: number;
}

export interface BoardStats {
  board: { id: string; name: string; url: string };
  period: { start: string; end: string; days: number };
  doneListNames: string[];
  /** Rapora alınmayan listeler (ignoreListNames ile eşleşen) */
  ignoredListNames: string[];
  /** Revize sayılan listeler (reviseListNames ile eşleşen) */
  reviseListNames: string[];
  /** Yazım aşaması sayılan listeler (writerListNames ile eşleşen); boşsa yayın ve revize dışındaki tüm aşamalar */
  writerListNames: string[];
  /** "Makale aşamaları" bölümünde izlenen aşamalar (panodaki liste adıyla, hat sırasıyla) ve gün sınırları; eski kayıtlarda yok */
  watchStages?: { name: string; days: number }[];
  /** Aşama başına ortalama süre, pano sırasıyla */
  stageTimes: StageTimeStat[];
  /**
   * Aşamalarda ortalama kalma süresi (son windowDays günde aşamadan çıkanlar), pano sırasıyla; çıkış olmayan aşama
   * listede yoktur. Eski arşiv kayıtlarında yoktur.
   */
  stageDwell?: { windowDays: number; stages: StageDwellStat[] };
  /** Sayılmayan kartlar: şablonlar ve bölüm başlığı (tam kapaklı) kartlar */
  excluded: { templates: number; separators: number };
  /** Panoda teslim tarihi kullanılıyor mu; kullanılmıyorsa geciken/yaklaşan bölümleri gösterilmez */
  usesDue: boolean;
  /** Bekleme sınırı (gün) ve sürelerin hesaplandığı hareket geçmişi (gün) */
  staleDays: number;
  historyDays: number;
  totals: Totals;
  stages: StageStat[];
  series: SeriesStat[];
  /** Kişi bazlı sayılar (her makale bir kez, en son kimdeyse ona); raporda bölüm olarak gösterilmez, arşivde kalır */
  members: MemberStat[];
  completed: CardRef[];
  /** Hattaki makaleler, sorumluda geçen süreye göre (en uzun önce); hiç kimseye atanmamış olanlar hariç */
  durations: CardRef[];
  /**
   * Hattaki (yayına girmemiş) tüm makaleler, adına göre: aşaması, yazarı, yazarda geçen süre ve geri gönderilme
   * sayısıyla ("Makale aşamaları" bölümündeki proje listesi). Eski arşiv kayıtlarında yoktur.
   */
  articles?: CardRef[];
  stale: CardRef[];
  returned: CardRef[];
  overdue: CardRef[];
  dueSoon: CardRef[];
  /** Yazar hedefleri ve puanlar (hedef tanımlıysa; eski arşiv kayıtlarında yoktur) */
  writers?: WriterScores;
}

const DAY = 86_400_000;
/** Süreler için hareket geçmişi en fazla bu kadar geriye uzatılır */
export const MAX_HISTORY_DAYS = 730;
/**
 * Aşamalarda ortalama kalma süresi: son kaç günde aşamadan çıkan makalelere bakılır. Kullanıcı kararı 2026-11-30: son bir
 * ay (önce 90 gündü).
 */
export const DWELL_WINDOW_DAYS = 30;
/** Bundan kısa kalış yanlış taşıma sayılır, ortalamaya girmez */
const MIN_STAY_MS = 60_000;
const MEMBER_ACTIONS = new Set(['addMemberToCard', 'removeMemberFromCard']);
export const NO_LABEL = '__none__';
export const UNASSIGNED = '__none__';

/** Kart oluşturan hareketler (data.list: oluşturulduğu liste) */
export const CREATE_ACTIONS = new Set(['createCard', 'copyCard', 'moveCardToBoard', 'convertToCardFromCheckItem']);

/** Karşılaştırma için sadeleştirir: küçük harf (Türkçe kurallarıyla), aksan ve ı/i farkı yok. */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

/** Liste adı anahtar kelimelerden birini içeriyorsa eşleşir ("tamamlandı" ve "rapor dışı" listeler için). */
export function makeNameMatcher(keywords: string[]): (listName: string) => boolean {
  const keys = keywords.map(fold).filter(Boolean);
  return (name) => {
    const n = fold(name);
    return keys.some((k) => n.includes(k));
  };
}
export const makeDoneMatcher = makeNameMatcher;

/**
 * Hareket geçmişi kaç gün geriye okunur. Dönemden uzundur: bir kartın bulunduğu aşamaya ne zaman girdiği
 * (bekleme süresi) ancak böyle bilinir. Bundan eski girişler "90+ gün" gibi alt sınırla gösterilir.
 */
export function historyDaysFor(periodDays: number, staleDays: number): number {
  return Math.min(400, Math.max(90, periodDays, staleDays * 2));
}

/** Yapılandırmadan analiz seçenekleri (rapor, önizleme ve kurulum kontrolü aynı hesabı kullanır). */
export function analyzeOptions(
  config: Pick<Config, 'dueSoonDays' | 'staleDays' | 'doneListNames' | 'ignoreListNames' | 'reviseListNames' | 'writerListNames' | 'writers' | 'watchStages'>,
  now: Date,
  periodDays: number,
): AnalyzeOptions {
  return {
    now,
    periodDays,
    dueSoonDays: config.dueSoonDays,
    staleDays: config.staleDays,
    doneListNames: config.doneListNames,
    ignoreListNames: config.ignoreListNames,
    reviseListNames: config.reviseListNames,
    writerListNames: config.writerListNames,
    writerIds: config.writers,
    watchStages: config.watchStages,
  };
}

/**
 * Trello'dan bu analiz için ne çekileceği: geçmiş penceresi ve gereken arşivlenmiş kartlar.
 * Geçmiş, hattaki (ve dönemde yayına alınmış olabilecek) en eski kartın oluşturulduğu güne kadar uzatılır
 * (en fazla MAX_HISTORY_DAYS): sorumlu ve revize süreleri kartın ilk gününden hesaplanabilsin diye.
 */
export function snapshotOptions(
  o: Pick<AnalyzeOptions, 'now' | 'periodDays' | 'staleDays' | 'doneListNames' | 'ignoreListNames'>,
): SnapshotOptions {
  const now = o.now.getTime();
  const periodStart = now - o.periodDays * DAY;
  const isDone = makeNameMatcher(o.doneListNames);
  const isIgnored = makeNameMatcher(o.ignoreListNames ?? []);
  return {
    since: new Date(now - historyDaysFor(o.periodDays, o.staleDays) * DAY),
    // Arşivlenmiş kartlardan yalnızca dönem içinde tamamlanan listeye taşınanlar gerekir
    wantsMissingCard: (a) => a.type === 'updateCard' && Date.parse(a.date) >= periodStart && isDone(a.data.listAfter?.name ?? ''),
    historyFrom: (cards, lists) => {
      const listById = new Map(lists.map((l) => [l.id, l]));
      let earliest = Number.POSITIVE_INFINITY;
      for (const c of cards) {
        const list = listById.get(c.idList);
        if (!list || list.closed || c.closed || c.isTemplate || isSeparator(c)) continue;
        // Yayındaki kartlardan yalnızca dönem içinde hareket görmüş olanlar (yayına alınmış olabilir)
        if (isDone(list.name) ? Date.parse(c.dateLastActivity) < periodStart : isIgnored(list.name)) continue;
        const created = createdAtFromId(c.id);
        if (created < earliest) earliest = created;
      }
      if (!Number.isFinite(earliest)) return null;
      // Oluşturma hareketi de gelsin diye bir gün pay bırakılır
      return new Date(Math.max(earliest - DAY, now - MAX_HISTORY_DAYS * DAY));
    },
  };
}

/** Trello kimliğinin ilk 8 hanesi kartın oluşturulma anıdır (Unix saniyesi). */
export function createdAtFromId(id: string): number {
  return /^[0-9a-f]{24}$/i.test(id) ? parseInt(id.slice(0, 8), 16) * 1000 : Number.NaN;
}

/** Liste içinde bölüm başlığı olarak kullanılan kart: tam boy kapaklı ve kimseye atanmamış. */
export function isSeparator(c: TrelloCard): boolean {
  return c.cover?.size === 'full' && !!(c.cover.color || c.cover.idAttachment) && c.idMembers.length === 0;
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
  // Hareketlerin okunduğu ilk an: bundan eski girişler ve süreler alt sınırla ("90+ gün") gösterilir
  const fetchedFrom = time(snap.actionsSince);
  const historyStart = Number.isFinite(fetchedFrom) ? Math.min(fetchedFrom, now) : now - historyDaysFor(o.periodDays, o.staleDays) * DAY;
  const inPeriod = (iso: string): boolean => {
    const t = time(iso);
    return t >= start && t <= now;
  };

  const isDoneName = makeNameMatcher(o.doneListNames);
  const isIgnoredName = makeNameMatcher(o.ignoreListNames ?? []);
  const isReviseName = makeNameMatcher(o.reviseListNames ?? []);
  const listById = new Map(snap.lists.map((l) => [l.id, l]));
  const doneListIds = new Set(snap.lists.filter((l) => isDoneName(l.name)).map((l) => l.id));
  const ignoredListIds = new Set(snap.lists.filter((l) => !doneListIds.has(l.id) && isIgnoredName(l.name)).map((l) => l.id));
  const labelById = new Map(snap.labels.map((l) => [l.id, l]));
  const memberById = new Map(snap.members.map((m) => [m.id, m]));
  const cardById = new Map(snap.cards.map((c) => [c.id, c]));
  /** Aşama sırası (arşivlenmiş listeler dahil: eski hareketlerin yönü için) */
  const order = new Map([...snap.lists].sort((a, b) => a.pos - b.pos).map((l, i) => [l.id, i]));
  const stageLists = snap.lists.filter((l) => !l.closed && !ignoredListIds.has(l.id)).sort((a, b) => a.pos - b.pos);

  const memberName = (id: string): string => {
    const m = memberById.get(id);
    return m?.fullName.trim() || m?.username || 'Panodan ayrılmış üye';
  };
  const isVisible = (c: TrelloCard): boolean => {
    const list = listById.get(c.idList);
    return !c.closed && !!list && !list.closed;
  };
  const isFiller = (c: TrelloCard): boolean => !!c.isTemplate || isSeparator(c);
  /** Hareketteki kart sayılmayan bir kart mı (şablon/başlık); bilinmeyen kartlar sayılır */
  const skipCardId = (id: string): boolean => {
    const c = cardById.get(id);
    return !!c && isFiller(c);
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
  /** Artık panoda görünmeyen (silinmiş ya da çekilmemiş) kart için hareketteki bilgiden kart özeti */
  const refFromAction = (a: TrelloAction, extra: Partial<CardRef>): CardRef => ({
    id: a.data.card?.id ?? a.id,
    name: a.data.card?.name ?? '(silinmiş kart)',
    url: a.data.card?.shortLink ? `https://trello.com/c/${a.data.card.shortLink}` : '',
    listName: '',
    members: [],
    labels: [],
    due: null,
    ...extra,
  });

  const visible = snap.cards.filter((c) => isVisible(c) && !ignoredListIds.has(c.idList));
  const counted = visible.filter((c) => !isFiller(c));
  const active = counted.filter((c) => !doneListIds.has(c.idList));
  const doneNow = counted.filter((c) => doneListIds.has(c.idList));
  const excluded = {
    templates: visible.filter((c) => c.isTemplate).length,
    separators: visible.filter((c) => !c.isTemplate && isSeparator(c)).length,
  };

  const actions = [...snap.actions].sort((x, y) => time(x.date) - time(y.date));

  // --- Aşama süreleri ve yazarın süresi: kartın tüm liste ve üye hareketleri baştan sona yürünür ---
  // Yazım aşamaları panoda yoksa (başka düzende pano) revize ve yayın dışındaki tüm aşamalar yazım sayılır
  const isWriterName = makeNameMatcher(o.writerListNames ?? []);
  const plainStage = (l: { id: string; name: string }): boolean => !doneListIds.has(l.id) && !isDoneName(l.name) && !isReviseName(l.name);
  const writerOnBoard = stageLists.some((l) => plainStage(l) && isWriterName(l.name));
  type Kind = 'writer' | 'other' | 'revise' | 'done' | 'off';
  /** Liste türü; panoda artık olmayan listeler hareketteki adıyla sınıflanır */
  const kindOf = (l: { id: string; name?: string } | undefined): Kind => {
    if (!l) return 'off';
    const name = listById.get(l.id)?.name ?? l.name ?? '';
    if (doneListIds.has(l.id) || isDoneName(name)) return 'done';
    if (ignoredListIds.has(l.id) || isIgnoredName(name)) return 'off';
    if (isReviseName(name)) return 'revise';
    return !writerOnBoard || isWriterName(name) ? 'writer' : 'other';
  };
  const isMove = (a: TrelloAction): boolean => a.type === 'updateCard' && !!a.data.listAfter;
  const memberOf = (a: TrelloAction): string | undefined => a.data.idMember ?? a.data.member?.id;

  /** Yazım listelerinin en soldaki sırası: bundan önceki listeler (örn. Transkript) yazım öncesi hazırlıktır */
  const firstWriterPos = Math.min(Number.MAX_SAFE_INTEGER, ...stageLists.filter((l) => kindOf(l) === 'writer').map((l) => order.get(l.id) ?? Number.MAX_SAFE_INTEGER));

  // --- Bekleme sayacı (kullanıcı kararı 2026-11-26): makale en son kime atandıysa ve hangi aşamadaysa, o kişide ve o
  // aşamada geçen süre. Şu anki aşamaya son giriş ile karta en son eklenen (bugün de kartta olan) kişinin eklenişinden
  // hangisi daha yeniyse oradan başlar; öncesi sayılmaz. Kart birine atanmadan işlemez (kimsesiz geçen süre de öncesidir).
  // Aşamada kalınan gerçek süre (ortanca bekleme) yalnızca aşamaya girişten sayılır.
  /** Panelde seçilen yazarlar; seçilmediyse karttaki herkes yazar sayılır */
  const writerKeep = o.writerIds?.length ? new Set(o.writerIds) : null;
  const entry = new Map<string, { t: number; listId: string; from?: string }>();
  /** Kart başına üye eklenmeleri, zaman sırasıyla */
  const additions = new Map<string, { t: number; member: string }[]>();
  for (const a of actions) {
    const id = a.data.card?.id;
    if (!id) continue;
    if (a.type === 'updateCard' && a.data.listAfter) {
      const before = a.data.listBefore;
      entry.set(id, { t: time(a.date), listId: a.data.listAfter.id, from: before ? (listById.get(before.id)?.name ?? before.name) : undefined });
    } else if (CREATE_ACTIONS.has(a.type) && a.data.list) entry.set(id, { t: time(a.date), listId: a.data.list.id });
    else if (a.type === 'addMemberToCard') {
      const m = memberOf(a);
      if (!m) continue;
      let list = additions.get(id);
      if (!list) additions.set(id, (list = []));
      list.push({ t: time(a.date), member: m });
    }
  }
  /** En son atama: karta en son eklenen ve bugün de kartta olan kişi ve eklendiği an (okunan geçmişte yoksa yok) */
  const lastAssignment = (c: TrelloCard): { t: number; member: string } | undefined =>
    (additions.get(c.id) ?? []).filter((x) => Number.isFinite(x.t) && c.idMembers.includes(x.member)).pop();
  type Age = { days: number; atLeast: boolean };
  /** Bekleme sayacı (uzun süredir bekleyen, 14+ gün) */
  const stageAge = new Map<string, Age>();
  /** Aşamaya girişten bu yana geçen süre (aşamaların ortanca beklemesi) */
  const dwellAge = new Map<string, Age>();
  /** Şu anki aşamaya son giriş (bilinmiyorsa, yani geçmişten eskiyse, yok) ve sayacı başlatan yazar ataması */
  const stageEntry = new Map<string, { stageSince?: string; stageFrom?: string; assignedAt?: string; assignedTo?: string }>();
  // Kullanıcı isteği (tutarlılık): bekleme sayacı da aşama süreleri gibi yuvarlanır (önce ondalık güne, sonra en yakın
  // tam güne; html durationText ile aynı). Böylece "40 gündür … aşamasında" etiketi ile alttaki "… 40 gün" aynı sayıyı
  // gösterir; 14 günlük sınır da gösterilen sayıya bakar (13,5 gün ve üzeri 14 sayılır).
  const daysSince = (t: number): number => Math.max(0, Math.round(Math.round(((now - t) / DAY) * 10) / 10));
  for (const c of active) {
    const e = entry.get(c.id);
    const info: { stageSince?: string; stageFrom?: string; assignedAt?: string; assignedTo?: string } = {};
    let since: number;
    let atLeast = false;
    if (e && e.listId === c.idList && Number.isFinite(e.t)) {
      since = e.t;
      info.stageSince = new Date(e.t).toISOString();
      if (e.from) info.stageFrom = e.from;
    } else {
      // Geçmişte bu listeye giriş yok: geçmiş içinde oluşturulduysa o günden beri burada, değilse daha eskiden beri
      const created = createdAtFromId(c.id);
      if (Number.isFinite(created) && created >= historyStart) {
        since = created;
        info.stageSince = new Date(created).toISOString();
      } else {
        since = historyStart;
        atLeast = true;
      }
    }
    dwellAge.set(c.id, { days: daysSince(since), atLeast });
    // En son atama aşamaya girişten yeniyse sayaç oradan başlar (her aşamada; öncesi sayılmaz)
    const last = lastAssignment(c);
    if (last && last.t > since) {
      since = last.t;
      atLeast = false;
      info.assignedAt = new Date(last.t).toISOString();
      info.assignedTo = memberName(last.member);
    }
    stageAge.set(c.id, { days: daysSince(since), atLeast });
    if (Object.keys(info).length) stageEntry.set(c.id, info);
  }
  const ageOf = (c: TrelloCard): Age => stageAge.get(c.id) ?? { days: 0, atLeast: false };
  const dwellOf = (c: TrelloCard): Age => dwellAge.get(c.id) ?? { days: 0, atLeast: false };
  const historyOf = new Map<string, TrelloAction[]>();
  for (const a of actions) {
    const id = a.data.card?.id;
    if (!id || !(CREATE_ACTIONS.has(a.type) || isMove(a) || MEMBER_ACTIONS.has(a.type))) continue;
    let list = historyOf.get(id);
    if (!list) historyOf.set(id, (list = []));
    list.push(a);
  }
  // Panodan ayrılan üye Trello'da kartlardan hareket kaydı düşülmeden çıkarılır. Böyle bir üye, panoda en son
  // görüldüğü an (yaptığı ya da kendisiyle ilgili son hareket) kartlardan ayrılmış sayılır.
  const onBoard = new Set(snap.members.map((m) => m.id));
  const lastSeen = new Map<string, number>();
  for (const a of actions) {
    const t = time(a.date);
    if (!Number.isFinite(t)) continue;
    for (const id of [a.idMemberCreator, memberOf(a)]) {
      if (id && !onBoard.has(id) && t > (lastSeen.get(id) ?? Number.NEGATIVE_INFINITY)) lastSeen.set(id, t);
    }
  }
  const roundDays = (ms: number): number => Math.round((ms / DAY) * 10) / 10;
  const timesCache = new Map<string, CardTimes>();
  /** Yürüyüşün ek sonuçları: yazım aşamasında kişi başına geçen süre ve teslimden sonra geri gönderilme sayısı */
  const walkExtra = new Map<string, { writerMs: Map<string, number>; sentBack: number }>();
  /** Yazım listelerinin en sağdaki sırası: bundan sonraki listeler (revize, onaylar…) teslim sonrasıdır */
  const lastWriterPos = Math.max(-1, ...stageLists.filter((l) => kindOf(l) === 'writer').map((l) => order.get(l.id) ?? -1));
  const phaseOf =(l: { id: string; name?: string }): StagePhase => {
    const k = kindOf(l);
    if (k === 'writer' || k === 'revise') return k;
    const pos = order.get(l.id);
    return pos !== undefined && pos < firstWriterPos ? 'prep' : 'review';
  };
  const afterDelivery = (l: { id: string; name?: string } | undefined): boolean => {
    const k = kindOf(l);
    return k === 'revise' || (k === 'other' && (order.get(l!.id) ?? -1) > lastWriterPos);
  };
  /** Kartın aşama aşama ve yazarda / revizede / diğer aşamalarda geçirdiği süre. card yoksa (silinmiş) yalnızca hareketlerden. */
  const timesOf = (cardId: string, card: TrelloCard | undefined): CardTimes => {
    const cached = timesCache.get(cardId);
    if (cached) return cached;
    const real = historyOf.get(cardId) ?? [];
    const current = new Set(card?.idMembers ?? []);
    /** Üyeler bugünkü hâlinden geriye doğru kurulur (eklenen üye eklenmeden önce yoktu, çıkarılan vardı); sonra ileri oynatılır. */
    const replay = (evs: TrelloAction[]): { initial: Set<string>; final: Set<string> } => {
      const initial = new Set(current);
      for (let i = evs.length - 1; i >= 0; i--) {
        const e = evs[i]!;
        const m = memberOf(e);
        if (!m) continue;
        if (e.type === 'addMemberToCard') initial.delete(m);
        else if (e.type === 'removeMemberFromCard') initial.add(m);
      }
      const final = new Set(initial);
      for (const e of evs) {
        const m = memberOf(e);
        if (m && e.type === 'addMemberToCard') final.add(m);
        else if (m && e.type === 'removeMemberFromCard') final.delete(m);
      }
      return { initial, final };
    };
    // Kayıtsız çıkarma: hareketlere göre hâlâ kartta olan ama bugün kartta olmayan üye; panodan ayrıldıysa en son
    // görüldüğü an, ayrılmadıysa kartın son hareketinde çıkarılmış sayılır (eklendiği andan önce değil).
    let events = real;
    if (card) {
      const lastEventAt = real.length ? time(real[real.length - 1]!.date) : now;
      const synthetic = [...replay(real).final]
        .filter((m) => !current.has(m))
        .map((m): TrelloAction => {
          const addedAt = Math.max(...real.filter((e) => e.type === 'addMemberToCard' && memberOf(e) === m).map((e) => time(e.date)), Number.NEGATIVE_INFINITY);
          const at = Math.min(now, Math.max(lastSeen.get(m) ?? lastEventAt, addedAt));
          return { id: `cikarma-${m}`, type: 'removeMemberFromCard', date: new Date(at).toISOString(), data: { card: { id: cardId }, idMember: m } };
        });
      if (synthetic.length) events = [...real, ...synthetic].sort((x, y) => time(x.date) - time(y.date));
    }
    const members = replay(events).initial;
    // Başlangıç: oluşturma hareketi; yoksa kimlikteki oluşturma anı; o da okunan geçmişten eskiyse geçmişin başı
    const create = events.find((e) => CREATE_ACTIONS.has(e.type));
    const firstMove = events.find(isMove);
    let list: { id: string; name?: string } | undefined =
      create?.data.list ?? firstMove?.data.listBefore ?? (card ? { id: card.idList } : firstMove?.data.listAfter);
    let t: number;
    let open = false;
    const created = createdAtFromId(cardId);
    if (create && Number.isFinite(time(create.date))) t = time(create.date);
    else if (Number.isFinite(created) && created >= historyStart) t = created;
    else {
      t = historyStart;
      open = true; // geçmişten önceki süre bilinmiyor
    }
    const start = t;
    const ms = { writer: 0, revise: 0, other: 0, wait: 0 };
    const bucket = (): keyof typeof ms | null => {
      const k = kindOf(list);
      if (k === 'writer') return members.size ? 'writer' : 'wait';
      if (k === 'revise' || k === 'other') return k;
      return null; // yayında ya da rapor dışı listede süre işlemez
    };
    /** Aşama başına süre (liste kimliğiyle; adı panodan ya da hareketten) */
    const perStage = new Map<string, { name: string; ms: number; atLeast: boolean }>();
    const atLeast = open ? (bucket() ?? undefined) : undefined;
    const openStage = open ? list?.id : undefined;
    let reviseCount = kindOf(list) === 'revise' ? 1 : 0;
    let sentBack = 0;
    const writerMs = new Map<string, number>();
    const advance = (until: number): void => {
      if (until <= t) return;
      const b = bucket();
      if (b) ms[b] += until - t;
      if (b === 'writer') for (const m of members) writerMs.set(m, (writerMs.get(m) ?? 0) + until - t);
      if (b && list) {
        const s = perStage.get(list.id) ?? { name: listById.get(list.id)?.name ?? list.name ?? '', ms: 0, atLeast: list.id === openStage };
        s.ms += until - t;
        perStage.set(list.id, s);
      }
      t = until;
    };
    for (const e of events) {
      if (e === create) continue;
      const et = time(e.date);
      if (!Number.isFinite(et)) continue;
      advance(Math.max(et, start));
      if (isMove(e)) {
        const prev = list;
        const wasRevise = kindOf(prev) === 'revise';
        list = e.data.listAfter;
        const k = kindOf(list);
        if (!wasRevise && k === 'revise') reviseCount++;
        // Geri gönderilme: teslim sonrası bir aşamadan (revize, onaylar…) revizeye ya da yazım listesine geri taşınma
        const from = prev ? order.get(prev.id) : undefined;
        const to = list ? order.get(list.id) : undefined;
        if ((k === 'revise' || k === 'writer') && afterDelivery(prev) && from !== undefined && to !== undefined && to < from) sentBack++;
      } else {
        const m = memberOf(e);
        if (m && e.type === 'addMemberToCard') members.add(m);
        else if (m && e.type === 'removeMemberFromCard') members.delete(m);
      }
    }
    advance(now);
    const stages = [...perStage.entries()]
      .sort(([a], [b]) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER))
      .map(([id, s]): StageTime => ({ name: s.name, days: roundDays(s.ms), ...(s.atLeast ? { atLeast: true } : {}), phase: phaseOf({ id, name: s.name }) }))
      .filter((s) => s.days > 0 || s.atLeast);
    const result: CardTimes = {
      writerDays: roundDays(ms.writer),
      reviseDays: roundDays(ms.revise),
      reviseCount,
      otherDays: roundDays(ms.other),
      waitDays: roundDays(ms.wait),
      stages,
      ...(atLeast ? { atLeast } : {}),
    };
    timesCache.set(cardId, result);
    walkExtra.set(cardId, { writerMs, sentBack });
    return result;
  };
  /**
   * Makaleyi yazan: yazım aşamasında karta en uzun atanmış kişi(ler). Panelde yazar seçildiyse yalnızca onlar
   * (ortak atanan kontrol hesapları elenir); yazım süresi yoksa kartta şu an atanmış (yazar) kişiler.
   */
  const writerIdsOf = (c: TrelloCard): string[] => {
    timesOf(c.id, c);
    const byTime = [...(walkExtra.get(c.id)?.writerMs ?? new Map<string, number>()).entries()]
      .filter(([id, ms]) => ms > 0 && (!writerKeep || writerKeep.has(id)))
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
    return byTime.length ? byTime : c.idMembers.filter((id) => !writerKeep || writerKeep.has(id));
  };
  const writersOf = (c: TrelloCard): string[] => writerIdsOf(c).map(memberName);
  /**
   * Makale en son kimde (kişi kimliği; "Makale aşamaları" ve Kişiler aynı kişiyi kullanır): karta en son eklenen ve
   * bugün de kartta olan kişi (sayacı başlatan atama); ekleme okunan geçmişte yoksa karttaki yazarlardan en uzun yazan,
   * o da yoksa karttaki ilk kişi. Kartta kimse yoksa makale kimsede değildir (yok).
   */
  const holderIdOf = (c: TrelloCard): string | undefined => {
    if (!c.idMembers.length) return undefined;
    return lastAssignment(c)?.member ?? writerIdsOf(c).find((id) => c.idMembers.includes(id)) ?? c.idMembers[0];
  };
  /** Yazar başına yazım süresi (seçilen yazarlar arasından), en uzun önce */
  const writerTimesOf = (c: TrelloCard): { name: string; days: number }[] => {
    timesOf(c.id, c);
    return [...(walkExtra.get(c.id)?.writerMs ?? new Map<string, number>()).entries()]
      .filter(([id, ms]) => ms > 0 && (!writerKeep || writerKeep.has(id)))
      .sort((a, b) => b[1] - a[1])
      .map(([id, ms]) => ({ name: memberName(id), days: roundDays(ms) }));
  };
  // Yazar süreleri listesi: yazım aşamasında kişiye atanmış süre geçmiş hattaki makaleler, en uzun önce
  const durationCards = active
    .map((c) => ({ c, t: timesOf(c.id, c) }))
    .filter(({ t }) => t.writerDays > 0 || t.atLeast === 'writer')
    .sort((a, b) => b.t.writerDays - a.t.writerDays || b.t.reviseDays - a.t.reviseDays || a.c.name.localeCompare(b.c.name, 'tr'));
  // --- Uzun süredir bekleyen: izlenen aşamada (WATCH_STAGES) o aşamanın sınırı kadar ya da daha uzun süredir hareketsiz ---
  // (kullanıcı kararı: Özet, Kişiler ve "Makale aşamaları" aynı kuralla). İzlenen aşama panoda yoksa her aşamada bekleme sınırı (staleDays).
  /** İzlenen aşamalar (panodaki adlarıyla, hat sırasıyla) ve gün sınırları */
  const watchLists = (o.watchStages ?? []).length
    ? stageLists
        .filter((l) => !doneListIds.has(l.id))
        .flatMap((l) => {
          const w = o.watchStages!.find((x) => makeNameMatcher([x.name])(l.name));
          return w ? [{ id: l.id, name: l.name, days: w.days }] : [];
        })
    : [];
  const watchStages = watchLists.map(({ name, days }) => ({ name, days }));
  const watchDays = new Map(watchLists.map((w) => [w.id, w.days]));
  const isStale = (c: TrelloCard): boolean => {
    const limit = watchDays.size ? watchDays.get(c.idList) : o.staleDays;
    return limit !== undefined && ageOf(c).days >= limit;
  };
  const staleCards = active
    .filter(isStale)
    // Yayına en yakın aşamadakiler önce (en değerli tıkanıklık), aynı aşamada en uzun bekleyen önce
    .sort((a, b) => (order.get(b.idList) ?? 0) - (order.get(a.idList) ?? 0) || ageOf(b).days - ageOf(a).days || a.name.localeCompare(b.name, 'tr'));

  // --- Teslim tarihleri (pano kullanıyorsa) ---
  const withOpenDue = active.filter((c) => c.due && !isDueComplete(c) && Number.isFinite(time(c.due)));
  const usesDue = active.some((c) => c.due && Number.isFinite(time(c.due)));
  const overdueCards = withOpenDue.filter((c) => time(c.due) < now).sort((a, b) => time(a.due) - time(b.due));
  const dueSoonCards = withOpenDue
    .filter((c) => time(c.due) >= now && time(c.due) <= now + o.dueSoonDays * DAY)
    .sort((a, b) => time(a.due) - time(b.due));

  // --- Dönem içindeki hareketler: aşama giriş/çıkışları, ilerleyen ve geri dönen kartlar ---
  const entered = new Map<string, Set<string>>();
  const left = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, listId: string, cardId: string): void => {
    let s = m.get(listId);
    if (!s) m.set(listId, (s = new Set()));
    s.add(cardId);
  };
  const advancedIds = new Set<string>();
  const returnedBy = new Map<string, TrelloAction>();
  const createdIds = new Set<string>();
  const lastMove = new Map<string, TrelloAction>();
  for (const a of actions) {
    const id = a.data.card?.id;
    if (!id || !inPeriod(a.date) || skipCardId(id)) continue;
    if (CREATE_ACTIONS.has(a.type)) {
      const listId = a.data.list?.id;
      if (listId && ignoredListIds.has(listId)) continue;
      createdIds.add(id);
      if (listId) add(entered, listId, id);
      continue;
    }
    if (a.type !== 'updateCard' || !a.data.listAfter) continue;
    lastMove.set(id, a);
    const before = a.data.listBefore?.id;
    const after = a.data.listAfter.id;
    add(entered, after, id);
    if (before) add(left, before, id);
    if (!before || ignoredListIds.has(before) || ignoredListIds.has(after)) continue;
    const from = order.get(before);
    const to = order.get(after);
    if (from === undefined || to === undefined || from === to) continue;
    if (to > from) advancedIds.add(id);
    else returnedBy.set(id, a);
  }

  // --- Dönem içinde yayına alınanlar: dönemdeki SON liste değişikliği tamamlanan listeye ise ---
  const completed: { ref: CardRef; card: TrelloCard | undefined }[] = [];
  /** Tamamlanan liste başına dönemde yayına alınan (geri çekilenler hariç) */
  const completedInto = new Map<string, number>();
  for (const [cardId, a] of lastMove) {
    const after = a.data.listAfter!;
    if (!doneListIds.has(after.id) && !isDoneName(after.name ?? '')) continue;
    const card = cardById.get(cardId);
    // Tamamlandıktan sonra yeniden açılmış (hâlâ görünür ve tamamlanmamış bir listede) ise sayılmaz.
    if (card && isVisible(card) && !doneListIds.has(card.idList)) continue;
    completedInto.set(after.id, (completedInto.get(after.id) ?? 0) + 1);
    const times = timesOf(cardId, card);
    completed.push({
      card,
      ref: card
        ? ref(card, { completedAt: a.date, listName: after.name ?? listById.get(card.idList)?.name ?? '', times })
        : refFromAction(a, { completedAt: a.date, listName: after.name ?? '', times }),
    });
  }
  completed.sort((x, y) => time(y.ref.completedAt) - time(x.ref.completedAt));

  const returned = [...returnedBy.entries()]
    .map(([cardId, a]) => {
      const card = cardById.get(cardId);
      const extra = { returnedFrom: a.data.listBefore?.name ?? '', returnedTo: a.data.listAfter?.name ?? '', returnedAt: a.date };
      return card && isVisible(card) ? ref(card, extra) : refFromAction(a, { ...extra, listName: a.data.listAfter?.name ?? '' });
    })
    .sort((x, y) => time(y.returnedAt) - time(x.returnedAt));

  // --- Aşama başına ortalama süre: hattaki ve dönemde yayına alınan makalelerin her aşamada geçirdiği süre ---
  const stageAcc = new Map<string, { sum: number; cards: number; atLeast: boolean }>();
  const addStages = (t: CardTimes | undefined): void => {
    for (const st of t?.stages ?? []) {
      const a = stageAcc.get(st.name) ?? { sum: 0, cards: 0, atLeast: false };
      a.sum += st.days;
      a.cards++;
      a.atLeast ||= !!st.atLeast;
      stageAcc.set(st.name, a);
    }
  };
  for (const c of active) addStages(timesOf(c.id, c));
  for (const x of completed) addStages(x.ref.times);
  const stagePosition = (name: string): number => {
    const i = stageLists.findIndex((l) => l.name === name);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const stageTimes: StageTimeStat[] = [...stageAcc.entries()]
    .sort(([a], [b]) => stagePosition(a) - stagePosition(b))
    .map(([name, a]) => ({ name, avgDays: Math.round((a.sum / a.cards) * 10) / 10, atLeast: a.atLeast, cards: a.cards }));

  // --- Aşamalarda ortalama kalma süresi (kullanıcı isteği 2026-11-29): son DWELL_WINDOW_DAYS günde aşamadan çıkan
  // makalelerin (yayına alınan, arşivlenen dahil) o aşamaya girişten çıkışa kadar kaldığı süre. Her geçiş ayrı sayılır.
  // Girişi bilinmeyen (okunan geçmişten eski) ve bir dakikadan kısa (yanlış taşıma) kalışlar girmez; yayın ve rapor dışı
  // listeler sayılmaz. Yazım aşamasında (Makaleye Başlananlar) süre, kalışta karta atanan yazarın eklendiği andan başlar
  // (kullanıcı kararı 2026-12-09: toplu taşınan kartlar yazarı beklerken saymasın); çıkışta kartta yazar yoksa kalış girmez.
  const dwellFrom = now - DWELL_WINDOW_DAYS * DAY;
  const dwellLists = new Map(stageLists.filter((l) => !doneListIds.has(l.id)).map((l) => [l.id, l]));
  const dwellAcc = new Map<string, { ms: number; passes: number; cards: Set<string> }>();
  /** Yazım aşaması kalışının başlangıcı: aşamaya giriş ile çıkışta kartta olan yazarın (seçilen yazarlar; seçim yoksa herkes) son eklenişinden yeni olanı; yazar yoksa null */
  const writerStart = (cardId: string, evs: TrelloAction[], from: number, to: number): number | null => {
    const set = new Set(cardById.get(cardId)?.idMembers ?? []);
    for (const e of [...evs].reverse()) {
      const m = memberOf(e);
      if (!m || !MEMBER_ACTIONS.has(e.type) || time(e.date) <= to) continue;
      if (e.type === 'addMemberToCard') set.delete(m);
      else set.add(m);
    }
    const mine = new Set([...set].filter((m) => !writerKeep || writerKeep.has(m)));
    if (!mine.size) return null;
    let start = from;
    for (const e of evs) {
      const m = memberOf(e);
      if (e.type === 'addMemberToCard' && m && mine.has(m) && time(e.date) > start && time(e.date) <= to) start = time(e.date);
    }
    return start;
  };
  for (const [cardId, evs] of historyOf) {
    if (skipCardId(cardId)) continue;
    // Başlangıç: ilk hareket oluşturma değilse kart, ilk taşınmanın kalktığı listededir; o listeye ne zaman girdiği
    // ancak kart okunan geçmiş içinde oluşturulduysa bilinir
    const first = evs.find((e) => CREATE_ACTIONS.has(e.type) || isMove(e));
    if (!first) continue;
    const created = createdAtFromId(cardId);
    let list: string | undefined = isMove(first) ? first.data.listBefore?.id : undefined;
    let since = Number.isFinite(created) && created >= historyStart ? created : Number.NaN;
    for (const e of evs) {
      const t = time(e.date);
      if (!Number.isFinite(t)) continue;
      if (CREATE_ACTIONS.has(e.type)) {
        list = e.data.list?.id;
        since = t;
        continue;
      }
      if (!isMove(e)) continue;
      let from: number | null = since;
      if (list && kindOf({ id: list }) === 'writer' && Number.isFinite(since)) from = writerStart(cardId, evs, since, t);
      if (list && dwellLists.has(list) && from !== null && Number.isFinite(from) && t >= dwellFrom && t <= now && t - since >= MIN_STAY_MS) {
        const a = dwellAcc.get(list) ?? { ms: 0, passes: 0, cards: new Set<string>() };
        a.ms += t - from;
        a.passes++;
        a.cards.add(cardId);
        dwellAcc.set(list, a);
      }
      list = e.data.listAfter?.id;
      since = t;
    }
  }
  const stageDwell: StageDwellStat[] = [...dwellLists.values()].flatMap((l) => {
    const a = dwellAcc.get(l.id);
    // Çıkış yoksa aşama listede yok (0'a bölme olmaz)
    return a && a.passes > 0 ? [{ name: l.name, avgDays: roundDays(a.ms / a.passes), passes: a.passes, cards: a.cards.size, phase: phaseOf(l) }] : [];
  });

  // --- Aşamalar ---
  const stages: StageStat[] = stageLists.map((l) => {
    const isDone = doneListIds.has(l.id);
    const here = counted.filter((c) => c.idList === l.id);
    const ages = isDone ? [] : here.map(dwellOf).sort((a, b) => a.days - b.days);
    const mid = ages.length ? ages[Math.floor(ages.length / 2)]! : null;
    return {
      id: l.id,
      name: l.name,
      count: here.length,
      done: isDone,
      // Yayın aşamasında giren = yayına alınan (sonradan geri çekilenler sayılmaz; özet kutusuyla aynı sayı)
      entered: isDone ? (completedInto.get(l.id) ?? 0) : (entered.get(l.id)?.size ?? 0),
      left: left.get(l.id)?.size ?? 0,
      medianDays: mid ? mid.days : null,
      medianAtLeast: mid?.atLeast ?? false,
      stale: isDone ? 0 : here.filter(isStale).length,
    };
  });
  const stageName = new Map(stages.map((s) => [s.id, s.name]));

  // --- Seriler (etiketler) ---
  type SeriesAcc = SeriesStat & { byStage: Map<string, number> };
  const seriesStats = new Map<string, SeriesAcc>();
  const seriesBucket = (id: string): SeriesAcc => {
    let s = seriesStats.get(id);
    if (!s) {
      const l = labelById.get(id);
      const base = { active: 0, done: 0, completed: 0, progressPct: 0, topStage: null, byStage: new Map<string, number>() };
      s = l ? { key: id, name: labelName(l), color: l.color, ...base } : { key: NO_LABEL, name: 'Serisiz', color: null, ...base };
      seriesStats.set(s.key, s);
    }
    return s;
  };
  const labelIds = (c: TrelloCard | undefined): string[] => {
    const ids = c ? c.idLabels.filter((id) => labelById.has(id)) : [];
    return ids.length ? ids : [NO_LABEL];
  };
  for (const c of active) {
    for (const id of labelIds(c)) {
      const s = seriesBucket(id);
      s.active++;
      s.byStage.set(c.idList, (s.byStage.get(c.idList) ?? 0) + 1);
    }
  }
  for (const c of doneNow) for (const id of labelIds(c)) seriesBucket(id).done++;
  for (const { card } of completed) for (const id of labelIds(card)) seriesBucket(id).completed++;
  const series: SeriesStat[] = [...seriesStats.values()]
    .map(({ byStage, ...s }) => {
      const top = [...byStage.entries()].sort((a, b) => b[1] - a[1] || (order.get(b[0]) ?? 0) - (order.get(a[0]) ?? 0))[0];
      const total = s.active + s.done;
      return {
        ...s,
        progressPct: total ? Math.round((s.done / total) * 100) : 0,
        topStage: top ? { name: stageName.get(top[0]) ?? listById.get(top[0])?.name ?? '', count: top[1] } : null,
      };
    })
    .sort((a, b) => {
      if (a.key === NO_LABEL) return 1; // "Serisiz" her zaman sonda
      if (b.key === NO_LABEL) return -1;
      return b.active + b.done - (a.active + a.done) || a.name.localeCompare(b.name, 'tr');
    });

  // --- Kişi bazlı ---
  const memberStats = new Map<string, MemberStat>();
  const memberBucket = (id: string): MemberStat => {
    let s = memberStats.get(id);
    if (!s) {
      s = { id, name: id === UNASSIGNED ? 'Atanmamış' : memberName(id), active: 0, advanced: 0, completed: 0, stale: 0, overdue: 0 };
      memberStats.set(id, s);
    }
    return s;
  };
  // Kullanıcı kararı (2026-11-26, "3. bölüm ile 4. bölüm tutarlı olsun"): her makale bir kez, en son kimdeyse ona
  // sayılır ("Makale aşamaları" ile aynı kişi); kartta kimse yoksa "Atanmamış"
  const holderBucket = (c: TrelloCard): MemberStat => memberBucket(holderIdOf(c) ?? UNASSIGNED);
  for (const c of active) holderBucket(c).active++;
  for (const cardId of advancedIds) {
    const c = cardById.get(cardId);
    if (c) holderBucket(c).advanced++;
  }
  for (const { card } of completed) memberBucket((card && holderIdOf(card)) ?? UNASSIGNED).completed++;
  // Sınırı aşan: "Makale aşamaları" bölümündeki makalelerin aynısı (kartta biri var, yazarlı, izlenen aşamada sınırı
  // dolduran); kimsesiz kartın sayacı işlemez, "Atanmamış"ta sınırı aşan olmaz
  for (const c of staleCards) if (c.idMembers.length && writerIdsOf(c).length) holderBucket(c).stale++;
  for (const c of overdueCards) holderBucket(c).overdue++;
  const members = [...memberStats.values()].sort((a, b) => {
    if (a.id === UNASSIGNED) return 1; // "Atanmamış" her zaman sonda
    if (b.id === UNASSIGNED) return -1;
    return b.active - a.active || b.completed - a.completed || a.name.localeCompare(b.name, 'tr');
  });

  const total = active.length + doneNow.length;
  return {
    board: snap.board,
    period: { start: new Date(start).toISOString(), end: new Date(now).toISOString(), days: o.periodDays },
    doneListNames: snap.lists.filter((l) => doneListIds.has(l.id) && !l.closed).map((l) => l.name),
    ignoredListNames: snap.lists.filter((l) => ignoredListIds.has(l.id) && !l.closed).map((l) => l.name),
    reviseListNames: stageLists.filter((l) => kindOf(l) === 'revise').map((l) => l.name),
    writerListNames: writerOnBoard ? stageLists.filter((l) => kindOf(l) === 'writer').map((l) => l.name) : [],
    // İzlenen aşamalardan hiçbiri panoda yoksa (başka düzende pano) alan yazılmaz: raporda bekleme sınırıyla yazım aşamaları izlenir
    ...(watchStages.length ? { watchStages } : {}),
    stageTimes,
    stageDwell: { windowDays: DWELL_WINDOW_DAYS, stages: stageDwell },
    excluded,
    usesDue,
    staleDays: o.staleDays,
    historyDays: Math.round((now - historyStart) / DAY),
    totals: {
      active: active.length,
      done: doneNow.length,
      progressPct: total ? Math.round((doneNow.length / total) * 100) : 0,
      created: createdIds.size,
      completed: completed.length,
      overdue: overdueCards.length,
      dueSoon: dueSoonCards.length,
      unassigned: active.filter((c) => c.idMembers.length === 0).length,
      stale: staleCards.length,
      advanced: advancedIds.size,
      returned: returned.length,
    },
    stages,
    series,
    members,
    completed: completed.map((x) => x.ref),
    durations: durationCards.map(({ c, t }) => ref(c, { times: t })),
    articles: [...active]
      .sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }))
      .map((c) => {
        // Aşama dökümü ve yazar süreleri "Makale aşamaları" grafiklerinde gösterilir
        const t = timesOf(c.id, c);
        const writers = writersOf(c);
        return ref(c, {
          times: t,
          writers,
          holder: ((id) => (id ? memberName(id) : undefined))(holderIdOf(c)),
          writerTimes: writerTimesOf(c),
          sentBack: walkExtra.get(c.id)?.sentBack ?? 0,
          daysInStage: ageOf(c).days,
          daysInStageAtLeast: ageOf(c).atLeast,
          ...stageEntry.get(c.id),
        });
      }),
    stale: staleCards.map((c) => ref(c, { daysInStage: ageOf(c).days, daysInStageAtLeast: ageOf(c).atLeast })),
    returned,
    overdue: overdueCards.map((c) => ref(c, { daysLate: Math.floor((now - time(c.due)) / DAY) })),
    dueSoon: dueSoonCards.map((c) => ref(c, { daysLeft: Math.floor((time(c.due) - now) / DAY) })),
  };
}

const SUM_KEYS = ['active', 'done', 'created', 'completed', 'overdue', 'dueSoon', 'unassigned', 'stale'] as const;
const OPTIONAL_KEYS = ['advanced', 'returned'] as const;

/**
 * Birden çok panonun toplamı (raporun en üstündeki özet kutuları, arşivdeki önceki dönem).
 * Eski arşiv kayıtlarında olmayan alanlar (advanced, returned) bir panoda bile eksikse toplamda da yoktur:
 * eksik değeri sıfır saymak yanıltıcı değişim okları çizerdi.
 */
export function sumTotals(stats: Pick<BoardStats, 'totals'>[]): Totals {
  const t: Totals = { active: 0, done: 0, progressPct: 0, created: 0, completed: 0, overdue: 0, dueSoon: 0, unassigned: 0, stale: 0 };
  for (const s of stats) for (const k of SUM_KEYS) t[k] += s.totals[k] ?? 0;
  for (const k of OPTIONAL_KEYS) {
    if (stats.length && stats.every((s) => typeof s.totals[k] === 'number')) t[k] = stats.reduce((acc, s) => acc + s.totals[k]!, 0);
  }
  const total = t.active + t.done;
  t.progressPct = total ? Math.round((t.done / total) * 100) : 0;
  return t;
}
