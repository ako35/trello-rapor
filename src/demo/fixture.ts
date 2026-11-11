import type { Totals } from '../report/analyze.ts';
import type { BoardSnapshot, TrelloAction, TrelloCard } from '../trello/types.ts';

/** Örnek raporda karşılaştırma oklarını göstermek için uydurma "geçen hafta" değerleri. */
export function demoPreviousTotals(): Totals {
  return { active: 28, done: 8, progressPct: 22, created: 4, completed: 2, overdue: 0, dueSoon: 0, unassigned: 10, stale: 14, advanced: 9, returned: 3 };
}

/**
 * Trello'ya bağlanmadan raporu denemek için örnek makale panosu (npm run demo).
 * Liste düzeni gerçek kullanımı örnekler: seri kataloğu, yazımdan yayına aşamalar, şablon ve bölüm
 * başlığı kartları. Kişiler kurgusaldır; tarihler verilen `now` anına göre üretilir.
 * Testler de bu veriyi kullanır: beklenen sayılar test/analyze.test.ts içinde.
 */
const DAY = 86_400_000;

const LISTS = {
  seriler: { id: 'l-seriler', name: 'Onaylanmış Seriler', closed: false, pos: 1 },
  transkript: { id: 'l-transkript', name: 'Transkript ve İçerik Ekleme', closed: false, pos: 2 },
  yazim: { id: 'l-yazim', name: 'Makaleye Başlananlar', closed: false, pos: 3 },
  revize: { id: 'l-revize', name: 'Makale Revize', closed: false, pos: 4 },
  icOnay: { id: 'l-ic-onay', name: 'Makale İç Onay', closed: false, pos: 5 },
  gorsel: { id: 'l-gorsel', name: 'Görsel Ekleme', closed: false, pos: 6 },
  seo: { id: 'l-seo', name: 'SEO Onayı', closed: false, pos: 7 },
  uzman: { id: 'l-uzman', name: 'Uzman Onayı', closed: false, pos: 8 },
  hazir: { id: 'l-hazir', name: 'Makale Yayına Hazır', closed: false, pos: 9 },
  seoSon: { id: 'l-seo-son', name: 'Yayın Öncesi SEO Ayarları', closed: false, pos: 10 },
  yayinda: { id: 'l-yayinda', name: 'Makale Canlı Yayında', closed: false, pos: 11 },
};
type ListKey = keyof typeof LISTS;

const LABELS = [
  { id: 'lb-fikih', name: 'Fıkıh', color: 'yellow' },
  { id: 'lb-siyer', name: 'Siyer', color: 'green' },
  { id: 'lb-hastalar', name: 'Hastalar Risalesi', color: 'purple' },
  { id: 'lb-tesettur', name: 'Tesettür Risalesi', color: 'red' },
  { id: 'lb-namaz', name: 'Namaz', color: 'orange' },
  { id: 'lb-sureler', name: 'Sureler', color: 'lime' },
  { id: 'lb-pencereler', name: 'Pencereler', color: 'sky' },
];

const MEMBERS = [
  { id: 'm-ayse', fullName: 'Ayşe Yılmaz', username: 'ayseyilmaz' },
  { id: 'm-mehmet', fullName: 'Mehmet Kaya', username: 'mehmetkaya' },
  { id: 'm-zeynep', fullName: 'Zeynep Demir', username: 'zeynepdemir' },
  { id: 'm-can', fullName: 'Can Öztürk', username: 'canozturk' },
];

type Extra = {
  create?: 'createCard' | 'copyCard';
  closed?: boolean;
  template?: boolean;
  cover?: string;
  /**
   * Kartın tüm yolculuğu: [kaç gün önce, liste]. İlki şablondan oluşturulduğu liste, sonrakiler taşımalar;
   * sonuncusu kartın bulunduğu liste ve inStage ile aynıdır.
   */
  path?: [daysAgo: number, list: ListKey][];
  /** Karta sonradan eklenen üyeler: [kaç gün önce, üye]. Eklenmeden önce kart o kişide değildi. */
  joins?: [daysAgo: number, member: string][];
};
type Spec = [
  name: string,
  list: ListKey,
  labels: string[],
  members: string[],
  /** Bulunduğu listeye kaç gün önce girdi; null: hareket geçmişinden (90 gün) önce */
  inStage: number | null,
  /** Hangi listeden taşındı; yoksa kart o listede oluşturuldu */
  from?: ListKey,
  extra?: Extra,
];

const CARDS: Spec[] = [
  // Seri kataloğu: rapor dışı
  ['HASTALAR RİSALESİ', 'seriler', [], [], null],
  ['FIKIH', 'seriler', [], [], null],
  ['SİYER', 'seriler', [], [], null],
  ['NAMAZ (9. SÖZ)', 'seriler', [], [], null],
  ['TESETTÜR RİSALESİ', 'seriler', [], [], null],

  // Transkript ve İçerik Ekleme: şablon ve iki bölüm başlığı sayılmaz
  ['ŞABLON (SİLMEYİN): Seri adı + makale no', 'transkript', [], [], null, undefined, { template: true }],
  ['FIKIH', 'transkript', [], [], null, undefined, { cover: 'yellow' }],
  ['SİYER', 'transkript', [], [], null, undefined, { cover: 'green' }],
  ['Hastalar Risalesi 9', 'transkript', ['hastalar'], [], null],
  ['Hastalar Risalesi 21', 'transkript', ['hastalar'], [], 40, undefined, { create: 'copyCard' }],
  ['Fıkıh 22', 'transkript', ['fikih'], ['ayse'], 2, undefined, { create: 'copyCard' }],
  ['Siyer 18 - Hicret', 'transkript', ['siyer'], [], 1, undefined, { create: 'createCard' }],
  ['Tekasür Suresi', 'transkript', ['sureler'], [], 5, undefined, { create: 'copyCard' }],

  ['Fıkıh 14', 'yazim', ['fikih'], ['ayse'], 30, 'transkript'],
  ['Fıkıh 21', 'yazim', ['fikih'], ['ayse'], null],
  ['Fıkıh 15', 'yazim', ['fikih'], ['mehmet'], 3, 'transkript'],
  ['Namaz (9. Söz) 1.4', 'yazim', ['namaz'], ['mehmet'], 10, 'transkript'],
  ['Hastalar Risalesi 13', 'yazim', ['hastalar'], ['mehmet'], 6, 'transkript'],
  ['Tesettür Risalesi 3', 'yazim', ['tesettur'], [], 20, 'transkript'],
  ['Siyer 16 - Taif', 'yazim', ['siyer'], ['zeynep'], 12, 'transkript'],
  ['Siyer 17 - Miraç', 'yazim', ['siyer'], ['zeynep'], 25, 'transkript'],

  ['Dua Penceresi', 'revize', ['pencereler'], ['mehmet', 'can'], 9, 'yazim'],
  ['Siyer 10 - Nadr bin Haris', 'revize', ['siyer'], ['zeynep', 'can'], 16, 'yazim', { joins: [[16, 'can']] }],
  ['Tesettür Risalesi 7', 'revize', ['tesettur'], ['mehmet', 'can'], 2.5, 'icOnay'], // iç onaydan geri döndü
  ['Fıkıh 18', 'revize', ['fikih'], ['mehmet', 'can'], 4, 'uzman'], // uzman onayından geri döndü
  ['Namaza Başla 7', 'revize', ['namaz'], ['mehmet'], 1, 'yazim'],

  ['Evliya Enbiya Asfiya Penceresi', 'icOnay', ['pencereler'], ['ayse', 'can'], 22, 'revize'],
  ['Asr Suresi', 'icOnay', ['sureler'], [], 5, 'revize'],
  ['Fil Suresi', 'icOnay', ['sureler'], [], 18, 'revize'],
  // İki kez revizeye gidip yazara döndü: sorumluda 28 gün, revizede 10 gün, atanmadan 2 gün
  [
    'Fıkıh 10 / Rüya Çeşitleri',
    'icOnay',
    ['fikih'],
    ['ayse', 'can'],
    3,
    'revize',
    {
      path: [[40, 'transkript'], [35, 'yazim'], [20, 'revize'], [15, 'yazim'], [8, 'revize'], [3, 'icOnay']],
      joins: [[38, 'ayse'], [20, 'can']],
    },
  ],

  ['Fıkıh 5', 'uzman', ['fikih'], ['mehmet'], 35, 'icOnay'],
  ['Fıkıh 4', 'uzman', ['fikih'], ['ayse', 'can'], 15, 'icOnay'],
  ['Felak Suresi', 'uzman', ['sureler'], [], 2, 'icOnay'],
  ['Kevser Suresi', 'uzman', ['sureler'], [], null],

  ['İmkan Penceresi', 'hazir', ['pencereler'], ['ayse', 'can'], 6, 'uzman'],
  ['Fıkıh 11', 'hazir', ['fikih'], ['mehmet', 'can'], 8, 'uzman'],

  ['İhtiyaç Penceresi', 'seoSon', ['pencereler'], ['zeynep', 'can'], 1, 'hazir'],
  ['Namaz (9. Söz) 4', 'seoSon', ['namaz'], ['mehmet', 'can'], 2, 'yayinda'], // yayına alındı sanıldı, geri çekildi

  // Bu dönem yayına alınanlar
  // Baştan sona: sorumluda 59 gün, revizede 8 gün (2 kez), atanmadan 2 gün
  [
    'Fıkıh 12',
    'yayinda',
    ['fikih'],
    ['mehmet', 'can'],
    1,
    'seoSon',
    {
      path: [
        [70, 'transkript'],
        [60, 'yazim'],
        [40, 'revize'],
        [36, 'yazim'],
        [30, 'revize'],
        [26, 'icOnay'],
        [22, 'gorsel'],
        [20, 'seo'],
        [18, 'uzman'],
        [10, 'hazir'],
        [8, 'seoSon'],
        [1, 'yayinda'],
      ],
      joins: [[68, 'mehmet'], [40, 'can']],
    },
  ],
  ['Siyer 6 Şemail-i Şerif', 'yayinda', ['siyer'], ['zeynep', 'can'], 3, 'seoSon'],
  ['Fıkıh 9 - Kurban', 'yayinda', ['fikih'], ['ayse'], 3.5, 'seoSon', { closed: true }], // sonradan arşivlendi
  ['Hastalar Risalesi 22', 'yayinda', ['hastalar'], ['mehmet', 'can'], 4, 'hazir'],
  // Daha önce yayına alınanlar
  ['Siyer 1 Neden Siyer', 'yayinda', ['siyer'], ['zeynep'], null],
  ['Hastalar Risalesi 18', 'yayinda', ['hastalar'], ['mehmet'], 45, 'seoSon'],
  ['Tesettür Risalesi 2 - Makale 1', 'yayinda', ['tesettur'], ['mehmet'], null],
  ['Namaz (9. Söz) 2', 'yayinda', ['namaz'], ['mehmet'], 60, 'seoSon'],
  ['Nasr Suresi', 'yayinda', ['sureler'], [], 20, 'seoSon'],
  ['Fıkıh 1: 1. Bölüm', 'yayinda', ['fikih'], ['ayse'], null],
  ['Fıkıh 1: 2. Bölüm', 'yayinda', ['fikih'], ['ayse'], 30, 'seoSon'],
  ['Terbiye Penceresi', 'yayinda', ['pencereler'], ['ayse'], 50, 'hazir'],
  ['Fıkıh 3: Zekat', 'yayinda', ['fikih'], ['ayse', 'can'], 10, 'seoSon'], // dönem dışında
];

/** Trello biçiminde kimlik: ilk 8 hane oluşturulma anı (saniye), gerisi sıra numarası. */
const objectId = (createdAt: number, seq: number): string =>
  Math.floor(createdAt / 1000).toString(16).padStart(8, '0') + seq.toString(16).padStart(16, '0');

export function demoSnapshot(now: Date): BoardSnapshot {
  const at = (daysAgo: number): string => new Date(now.getTime() - daysAgo * DAY).toISOString();
  const ref = (k: ListKey) => ({ id: LISTS[k].id, name: LISTS[k].name });

  const cards: TrelloCard[] = [];
  const actions: TrelloAction[] = [];
  let seq = 0;
  const action = (type: string, daysAgo: number, data: TrelloAction['data']): void => {
    actions.push({ id: `a${++seq}`, type, date: at(daysAgo), data });
  };

  CARDS.forEach(([name, list, labels, members, inStage, from, extra = {}], i) => {
    // Geçmişten eski kartlar 200 gün önce; listede oluşturulanlar o gün; taşınanlar taşınmadan 30 gün önce oluşturuldu
    const createdDaysAgo = extra.path ? extra.path[0]![0] : inStage === null ? 200 : from ? inStage + 30 : inStage;
    const id = objectId(now.getTime() - createdDaysAgo * DAY, i + 1);
    cards.push({
      id,
      name,
      idList: LISTS[list].id,
      idLabels: labels.map((l) => `lb-${l}`),
      idMembers: members.map((m) => `m-${m}`),
      due: null,
      dueComplete: false,
      dateLastActivity: at(inStage ?? 120),
      shortUrl: '',
      closed: extra.closed ?? false,
      isTemplate: extra.template ?? false,
      cover: extra.cover ? { color: extra.cover, size: 'full' } : { color: null, size: 'normal' },
    });
    for (const [daysAgo, member] of extra.joins ?? []) action('addMemberToCard', daysAgo, { card: { id, name }, idMember: `m-${member}` });
    if (extra.path) {
      const [createdAgo, first] = extra.path[0]!;
      action('copyCard', createdAgo, { card: { id, name }, list: ref(first) });
      let prev = first;
      for (const [daysAgo, to] of extra.path.slice(1)) {
        action('updateCard', daysAgo, { card: { id, name }, listBefore: ref(prev), listAfter: ref(to) });
        prev = to;
      }
      return;
    }
    if (inStage === null) return;
    if (from) action('updateCard', inStage, { card: { id, name }, listBefore: ref(from), listAfter: ref(list) });
    else action(extra.create ?? 'createCard', inStage, { card: { id, name }, list: ref(list) });
  });

  // "Namaz (9. Söz) 4" önce yayına alındı (5 gün önce), sonra geri çekildi (yukarıda, 2 gün önce)
  const reopened = cards.find((c) => c.name === 'Namaz (9. Söz) 4')!;
  action('updateCard', 5, { card: { id: reopened.id, name: reopened.name }, listBefore: ref('seoSon'), listAfter: ref('yayinda') });

  return {
    board: { id: 'demo-board', name: 'Makale Üretim Panosu', url: '' },
    lists: Object.values(LISTS),
    labels: LABELS,
    members: MEMBERS,
    cards,
    actions,
    fetchedAt: now.toISOString(),
  };
}
