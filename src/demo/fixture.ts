import type { Totals } from '../report/analyze.ts';
import type { BoardSnapshot, TrelloAction, TrelloCard } from '../trello/types.ts';

/** Örnek raporda karşılaştırma oklarını göstermek için uydurma "geçen hafta" değerleri. */
export function demoPreviousTotals(): Totals {
  return { active: 15, done: 4, progressPct: 21, created: 4, completed: 3, overdue: 5, dueSoon: 4, unassigned: 3, stale: 3 };
}

/**
 * Trello'ya bağlanmadan raporu denemek için örnek pano (npm run demo).
 * Kişiler ve işler kurgusaldır; tarihler verilen `now` anına göre üretilir.
 * Testler de bu veriyi kullanır: beklenen sayılar test/analyze.test.ts içinde.
 */
const DAY = 86_400_000;

const LISTS = {
  todo: { id: 'l-todo', name: 'Yapılacaklar', closed: false, pos: 1 },
  doing: { id: 'l-doing', name: 'Devam Eden', closed: false, pos: 2 },
  review: { id: 'l-review', name: 'İncelemede', closed: false, pos: 3 },
  done: { id: 'l-done', name: 'Tamamlandı', closed: false, pos: 4 },
};

const LABELS = [
  { id: 'lb-arge', name: 'Ar-Ge', color: 'purple' },
  { id: 'lb-destek', name: 'Destek', color: 'orange' },
  { id: 'lb-yazilim', name: 'Yazılım', color: 'blue' },
  { id: 'lb-acil', name: 'Acil', color: 'red' },
  { id: 'lb-tasarim', name: 'Tasarım', color: 'green' },
];

const MEMBERS = [
  { id: 'm-ayse', fullName: 'Ayşe Yılmaz', username: 'ayseyilmaz' },
  { id: 'm-mehmet', fullName: 'Mehmet Kaya', username: 'mehmetkaya' },
  { id: 'm-zeynep', fullName: 'Zeynep Demir', username: 'zeynepdemir' },
  { id: 'm-can', fullName: 'Can Öztürk', username: 'canozturk' },
];

type Spec = [
  id: string,
  name: string,
  list: keyof typeof LISTS,
  labels: string[],
  members: string[],
  dueInDays: number | null,
  lastActivityDaysAgo: number,
  closed?: boolean,
];

const CARDS: Spec[] = [
  ['c1', 'Müşteri portalı için SSO entegrasyonu', 'todo', ['lb-yazilim'], ['m-mehmet'], 5, 2],
  ['c2', 'Mobil uygulama bildirim izinleri araştırması', 'todo', ['lb-arge'], ['m-zeynep'], null, 18],
  ['c3', 'Fatura PDF şablonunu yenile', 'todo', ['lb-tasarim'], ['m-can'], -3, 6],
  ['c4', 'Destek talepleri için otomatik etiketleme', 'todo', ['lb-destek', 'lb-arge'], [], 12, 1],
  ['c5', 'Raporlama modülü için performans testi', 'todo', ['lb-yazilim'], ['m-ayse'], null, 21],
  ['c6', 'KVKK aydınlatma metni güncellemesi', 'todo', [], [], 2, 3],
  ['c7', 'Ödeme sayfası hata düzeltmeleri', 'doing', ['lb-yazilim', 'lb-acil'], ['m-mehmet'], -1, 0],
  ['c8', 'Yeni müşteri karşılama akışı', 'doing', ['lb-tasarim'], ['m-zeynep', 'm-can'], 1, 1],
  ['c9', 'Stok senkronizasyon servisi', 'doing', ['lb-yazilim'], ['m-ayse'], 4, 2],
  ['c10', 'Bayi destek hattı eğitim dokümanı', 'doing', ['lb-destek'], ['m-can'], -6, 9],
  ['c11', 'Talep tahmini için makine öğrenmesi prototipi', 'doing', ['lb-arge'], ['m-ayse', 'm-zeynep'], 20, 4],
  ['c21', 'Arama sonuçlarında sıralama', 'doing', ['lb-yazilim'], ['m-ayse'], 6, 2],
  ['c12', 'API istek sınırı iyileştirmesi', 'review', ['lb-yazilim'], ['m-mehmet'], 0.3, 1],
  ['c13', 'Kullanıcı geri bildirim anketi', 'review', ['lb-destek'], ['m-zeynep'], null, 15],
  ['c14', 'Giriş ekranı yeniden tasarımı', 'done', ['lb-tasarim'], ['m-zeynep'], null, 2],
  ['c15', 'Sunucu izleme uyarıları', 'done', ['lb-yazilim'], ['m-ayse'], null, 4],
  ['c16', 'Sık sorulan sorular sayfası', 'done', ['lb-destek'], ['m-can'], null, 5],
  ['c17', 'E-posta doğrulama hatası', 'done', ['lb-yazilim', 'lb-acil'], ['m-mehmet'], null, 1],
  ['c18', 'Rakip analizi raporu', 'done', ['lb-arge'], ['m-ayse'], null, 20],
  ['c19', 'Logo varyasyonları', 'done', ['lb-tasarim'], ['m-can'], null, 30],
  ['c20', 'Eski API sürümünü kapat', 'done', ['lb-yazilim'], ['m-mehmet'], null, 3, true],
];

export function demoSnapshot(now: Date): BoardSnapshot {
  const at = (daysFromNow: number): string => new Date(now.getTime() + daysFromNow * DAY).toISOString();
  const names = new Map(CARDS.map((c) => [c[0], c[1]]));

  const cards: TrelloCard[] = CARDS.map(([id, name, list, idLabels, idMembers, due, idle, closed]) => ({
    id,
    name,
    idList: LISTS[list].id,
    idLabels,
    idMembers,
    due: due === null ? null : at(due),
    dueComplete: false,
    dateLastActivity: at(-idle),
    shortUrl: '',
    closed: closed ?? false,
  }));

  let seq = 0;
  const move = (cardId: string, from: keyof typeof LISTS, to: keyof typeof LISTS, daysAgo: number): TrelloAction => ({
    id: `a${++seq}`,
    type: 'updateCard',
    date: at(-daysAgo),
    data: {
      card: { id: cardId, name: names.get(cardId) },
      listBefore: { id: LISTS[from].id, name: LISTS[from].name },
      listAfter: { id: LISTS[to].id, name: LISTS[to].name },
    },
  });
  const create = (cardId: string, list: keyof typeof LISTS, daysAgo: number): TrelloAction => ({
    id: `a${++seq}`,
    type: 'createCard',
    date: at(-daysAgo),
    data: { card: { id: cardId, name: names.get(cardId) }, list: { id: LISTS[list].id, name: LISTS[list].name } },
  });

  const actions: TrelloAction[] = [
    create('c1', 'todo', 5),
    create('c4', 'todo', 1),
    create('c6', 'todo', 3),
    create('c11', 'todo', 4),
    create('c12', 'todo', 6),
    create('c21', 'todo', 6),
    move('c7', 'todo', 'doing', 3),
    move('c11', 'todo', 'doing', 4),
    move('c12', 'doing', 'review', 1),
    move('c14', 'review', 'done', 2),
    move('c15', 'review', 'done', 4),
    move('c16', 'doing', 'done', 5),
    move('c17', 'review', 'done', 1),
    move('c20', 'review', 'done', 3), // sonradan arşivlendi
    move('c21', 'review', 'done', 5), // tamamlandı sanıldı...
    move('c21', 'done', 'doing', 2), // ...ama geri açıldı: sayılmamalı
  ];

  return {
    board: { id: 'demo-board', name: 'Ürün Geliştirme', url: '' },
    lists: Object.values(LISTS),
    labels: LABELS,
    members: MEMBERS,
    cards,
    actions,
    fetchedAt: now.toISOString(),
  };
}
