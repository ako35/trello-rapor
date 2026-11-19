import { NO_LABEL, sumTotals, UNASSIGNED, type BoardStats, type CardRef, type CardTimes, type StageStat, type Totals } from './analyze.ts';

/**
 * E-posta şablonu. E-posta istemcileri (Gmail, Outlook, iOS Mail) dış CSS, web fontu ve SVG'yi
 * güvenilir biçimde göstermediği için tablo tabanlı düzen, satır içi stiller ve tablo hücresinden
 * çizilen çubuk grafikler kullanılır. Görsel dosya üretmeye gerek kalmaz.
 *
 * Rapor bir makale üretim hattını numaralı bölümlerle, sade bir dille anlatır:
 *   Özet · (Yazar hedefleri, yalnızca hedef tanımlıysa) · Yayına alınanlar · Makaleler nerede? ·
 *   Dikkat gerekenler · Kişiler · Makale süreleri · Seriler — numaralar sırayla, boşluksuz verilir.
 * Her bölümün başında hangi soruyu yanıtladığı yazar; teknik terimler (ortanca, giriş/çıkış) kullanılmaz.
 */
export interface RenderMeta {
  title: string;
  brandColor: string;
  timezone: string;
  generatedAt: Date;
  /** Önceki dönemin toplamları (Neon arşivinden); varsa özet kutularında değişim okları gösterilir */
  previous?: Totals | null;
  /** Dönem uzunluğu (gün): karşılaştırma ifadesi için ("geçen haftaya göre") */
  periodDays?: number;
}

export interface RenderedReport {
  subject: string;
  html: string;
  text: string;
}

/** E-posta renkleri (sabit; e-posta istemcileri CSS değişkeni desteklemez) */
const EMAIL_COLORS = {
  page: '#F2F4F7',
  card: '#FFFFFF',
  ink: '#172033',
  muted: '#5B6576',
  faint: '#8A93A3',
  rule: '#E4E7EC',
  track: '#EEF0F4',
  red: '#B42318',
  redSoft: '#FEE4E2',
  amber: '#8A4B08',
  amberSoft: '#FEF0C7',
  green: '#067647',
  greenSoft: '#DCFAE6',
  slateSoft: '#F4F5F8',
  /** Vurgu (kurumsal renk); her raporda REPORT_BRAND_COLOR'dan yeniden hesaplanır */
  accent: '#1F4ED8',
  accentSoft: '#E9EEFB',
  onAccent: '#FFFFFF',
};
type Palette = Record<keyof typeof EMAIL_COLORS, string>;

/** Rengi beyaza doğru açar (amount: 0 aynı renk, 1 beyaz): kurumsal rengin yumuşak zemin tonu için */
function tint(hex: string, amount: number): string {
  const v = parseInt(hex.slice(1), 16);
  const mix = (c: number): string => Math.round(c + (255 - c) * amount).toString(16).padStart(2, '0');
  return `#${mix((v >> 16) & 255)}${mix((v >> 8) & 255)}${mix(v & 255)}`.toUpperCase();
}

/** Panelde sayfaya gömülü rapor: panelin tema değişkenleri (açık/koyu temaya kendiliğinden uyar) */
const PANEL_COLORS: Palette = {
  page: 'var(--color-page)',
  card: 'var(--color-surface)',
  ink: 'var(--color-ink)',
  muted: 'var(--color-muted)',
  faint: 'var(--color-faint)',
  rule: 'var(--color-line)',
  track: 'var(--color-line)',
  red: 'var(--color-bad)',
  redSoft: 'var(--color-bad-soft)',
  amber: 'var(--color-warn)',
  amberSoft: 'var(--color-warn-soft)',
  green: 'var(--color-good)',
  greenSoft: 'var(--color-good-soft)',
  // Panelde kartlar sayfa zemininden yüzey rengiyle ayrılır (koyu temada daha belirgin)
  slateSoft: 'var(--color-surface)',
  accent: 'var(--color-accent)',
  accentSoft: 'var(--color-accent-soft)',
  onAccent: 'var(--color-accent-ink)',
};

/**
 * Geçerli renk takımı. Bölüm parçaları bunu okur; panel sürümü üretilirken kısa süreliğine PANEL_COLORS olur.
 * Üretim tamamen eşzamanlı olduğundan iki üretim birbirine karışmaz.
 */
let C: Palette = EMAIL_COLORS;
const FONT ="-apple-system,'Segoe UI',Roboto,Arial,sans-serif";

/** Kart listelerinde gösterilecek en fazla kart sayısı; e-posta boyut sınırını aşınca bir sonraki kademeye geçilir. */
export interface ListLimits {
  completed: number;
  /** Yazar süreleri listesi */
  durations: number;
  returned: number;
  stale: number;
  overdue: number;
  dueSoon: number;
  /** Kişi ve seri tablolarında en fazla satır (atanmamışlar satırı hariç) */
  tableRows: number;
  /** Kartların altındaki etiket (seri) rozetleri */
  labels: boolean;
  /** full: pano başına tüm bölümler · summary: yalnızca ilerleme ve temel sayılar (çok pano) */
  sections: 'full' | 'summary';
}

export const LIMIT_LEVELS: readonly ListLimits[] = [
  { completed: 8, durations: 8, returned: 5, stale: 8, overdue: 5, dueSoon: 5, tableRows: 25, labels: true, sections: 'full' },
  { completed: 6, durations: 6, returned: 4, stale: 6, overdue: 4, dueSoon: 4, tableRows: 20, labels: true, sections: 'full' },
  { completed: 4, durations: 4, returned: 3, stale: 4, overdue: 3, dueSoon: 3, tableRows: 15, labels: false, sections: 'full' },
  { completed: 3, durations: 4, returned: 3, stale: 3, overdue: 3, dueSoon: 2, tableRows: 12, labels: false, sections: 'full' },
  // Kart adları yerine yalnızca sayılar ve "panoda görün" bağlantısı
  { completed: 0, durations: 0, returned: 0, stale: 0, overdue: 0, dueSoon: 0, tableRows: 10, labels: false, sections: 'full' },
  // Son kademe (çok pano): pano başına özet; ayrıntı panelde ve Trello'da
  { completed: 0, durations: 0, returned: 0, stale: 0, overdue: 0, dueSoon: 0, tableRows: 0, labels: false, sections: 'summary' },
];

/** Gmail 102 KB'ı aşan iletileri "kırpılmış" gösterir; pay bırakılarak bu sınırın altında kalınır. */
export const MAX_EMAIL_BYTES = 95_000;

/** Etiketler arasındaki boşlukları ve girintileri sıkıştırır (görünümü değiştirmez, boyutu küçültür). */
export function minifyHtml(html: string): string {
  return html.replace(/\s{2,}/g, ' ').replace(/>\s+</g, '><').trim();
}

const LABEL_HEX: Record<string, string> = {
  green: '#4BCE97',
  yellow: '#F5CD47',
  orange: '#FEA362',
  red: '#F87168',
  purple: '#9F8FEF',
  blue: '#579DFF',
  sky: '#6CC3E0',
  lime: '#94C748',
  pink: '#E774BB',
  black: '#8590A2',
};
const NO_COLOR = '#C1C7D0';

export const labelHex = (color: string | null): string =>
  color ? (LABEL_HEX[color.replace(/_(dark|light)$/, '')] ?? NO_COLOR) : NO_COLOR;

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

/** Yalnızca http(s) bağlantılara izin verilir; diğerleri bağlantısız gösterilir. */
const safeUrl = (url: string): string | null => (/^https?:\/\//i.test(url) ? url : null);

/** Kurumsal rengin üzerinde okunacak yazı rengi (WCAG bağıl parlaklığına göre beyaz ya da koyu). */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.179 ? '#111827' : '#FFFFFF';
}

const nf = new Intl.NumberFormat('tr-TR');
const n = (v: number): string => nf.format(v);
/** "12 gün", geçmişten eskiyse "90+ gün" */
export const daysText = (days: number, atLeast = false): string => `${n(days)}${atLeast ? '+' : ''} gün`;

/** Ondalıklı süre: "34 gün", bir günden kısaysa "1 günden az", alt sınırsa "90+ gün" */
export function durationText(days: number, atLeast = false): string {
  const d = Math.round(days);
  return d < 1 && !atLeast ? '1 günden az' : daysText(d, atLeast);
}

/** "revizede 6 gün (2 kez)"; revizeye hiç girmediyse boş */
export function reviseText(t: CardTimes | undefined): string {
  return t && (t.reviseCount > 0 || t.reviseDays > 0) ? `revizede ${durationText(t.reviseDays, t.atLeast === 'revise')} (${n(t.reviseCount)} kez)` : '';
}

/** "yazarda 34 gün" (yazım aşamasında, kişiye atanmışken); yazım aşamasında süre geçmediyse boş */
export function writerText(t: CardTimes | undefined): string {
  return t && (t.writerDays > 0 || t.atLeast === 'writer') ? `yazarda ${durationText(t.writerDays, t.atLeast === 'writer')}` : '';
}

/** "diğer aşamalarda 9 gün" (onaylar, görsel, SEO, yayına hazır…); süre geçmediyse boş */
export function otherText(t: CardTimes | undefined): string {
  return t && (t.otherDays > 0 || t.atLeast === 'other') ? `diğer aşamalarda ${durationText(t.otherDays, t.atLeast === 'other')}` : '';
}

/** "yazarda 34 gün · revizede 6 gün (2 kez) · diğer aşamalarda 9 gün": olmayan kalemler yazılmaz */
export function timesText(t: CardTimes | undefined): string {
  if (!t) return '';
  return [writerText(t), reviseText(t), otherText(t)].filter(Boolean).join(' · ');
}

function dates(timezone: string) {
  const day = new Intl.DateTimeFormat('tr-TR', { timeZone: timezone, day: 'numeric', month: 'short' });
  const dayYear = new Intl.DateTimeFormat('tr-TR', { timeZone: timezone, day: 'numeric', month: 'short', year: 'numeric' });
  const stamp = new Intl.DateTimeFormat('tr-TR', {
    timeZone: timezone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return {
    day: (iso: string | Date): string => day.format(new Date(iso)),
    range: (start: string, end: string): string => `${day.format(new Date(start))} – ${dayYear.format(new Date(end))}`,
    stamp: (d: Date): string => stamp.format(d),
  };
}

// ---------- küçük yapı taşları ----------

const table = (inner: string, style = ''): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${style}">${inner}</table>`;

/** Yuvarlak uçlu yatay çubuk (tablo hücresinden: e-posta istemcilerinde de görünür) */
function bar(value: number, max: number, color: string, height = 8): string {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  const cell = `height:${height}px;font-size:0;line-height:0;border-radius:${height / 2}px`;
  if (pct === 0) return table(`<tr><td bgcolor="${C.track}" style="${cell};background:${C.track}">&nbsp;</td></tr>`);
  const rest = pct < 100 ? `<td style="font-size:0;line-height:0">&nbsp;</td>` : '';
  return table(
    `<tr><td width="${pct}%" bgcolor="${color}" style="${cell};background:${color}">&nbsp;</td>${rest}</tr>`,
    `background:${C.track};border-radius:${height / 2}px`,
  );
}

const swatch = (color: string): string =>
  `<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${color};margin-right:8px;vertical-align:middle"></span>`;

/**
 * Ölçü satırı: üstte ad ve değer, altında tam genişlikte çubuk, en altta kısa açıklama.
 * Dar ekranda da okunur (ad, çubuk ve değer yan yana sıkışmaz).
 */
function metricRow(label: string, sub: string, value: number, max: number, color: string, right: string, dot?: string): string {
  return `<tr><td style="padding:14px 0;border-top:1px solid ${C.rule}">
    ${table(`<tr>
      <td style="font:600 15px/1.4 ${FONT};color:${C.ink};padding-right:12px">${dot ? swatch(dot) : ''}${esc(label)}</td>
      <td align="right" style="font:700 16px/1.4 ${FONT};color:${C.ink};white-space:nowrap">${right}</td>
    </tr>`)}
    <div style="padding-top:8px">${bar(value, max, color)}</div>
    ${sub ? `<div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:6px">${sub}</div>` : ''}
  </td></tr>`;
}

/**
 * Bölüm başlığı: yumuşak zeminli numara, ad ve bölümün yanıtladığı soru. Bölümler geniş boşluk ve ince
 * bir çizgiyle ayrılır.
 */
function sectionHead(num: number, id: string, title: string, question: string, _brand: string): string {
  const spacer = num > 1 ? `<tr><td style="height:36px;font-size:0;line-height:0">&nbsp;</td></tr>` : '';
  return `${spacer}<tr><td id="${id}" style="padding:${num > 1 ? '30px' : '20px'} 0 12px;${num > 1 ? `border-top:1px solid ${C.rule}` : ''}">
    ${table(`<tr>
      <td width="44" valign="top"><div style="width:32px;height:32px;border-radius:9px;background:${C.accentSoft};color:${C.accent};font:700 15px/32px ${FONT};text-align:center">${num}</div></td>
      <td valign="top">
        <div style="font:700 20px/1.3 ${FONT};color:${C.ink};letter-spacing:-.01em">${esc(title)}</div>
        <div style="font:400 14px/1.5 ${FONT};color:${C.muted};padding-top:2px">${question}</div>
      </td>
    </tr>`)}
  </td></tr>`;
}

/** Bölüm içindeki alt başlık (örn. "Uzun süredir bekleyenler (12)") */
function subHead(text: string, note?: string): string {
  return `<tr><td style="padding:20px 0 8px">
    <div style="font:700 16px/1.4 ${FONT};color:${C.ink}">${text}</div>
    ${note ? `<div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:2px">${note}</div>` : ''}
  </td></tr>`;
}

/** Boş liste: yumuşak zeminli kısa bir not */
const emptyLine = (text: string): string =>
  `<tr><td style="padding:6px 0 2px"><div style="padding:14px 16px;border-radius:10px;background:${C.slateSoft};font:400 14px/1.5 ${FONT};color:${C.muted}">${text}</div></td></tr>`;

const noteLine = (html: string): string =>
  `<tr><td style="padding:6px 0 10px;font:400 13px/1.55 ${FONT};color:${C.muted}">${html}</td></tr>`;

function chip(text: string, fg: string, bg: string): string {
  return `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${bg};color:${fg};font:600 13px/1.3 ${FONT};white-space:nowrap">${esc(text)}</span>`;
}

/** Seri etiketleri: makale adının hemen yanında, aynı satırda (ayrı satır kaplamaz) */
function labelChips(card: CardRef): string {
  return card.labels
    .map(
      (l) =>
        `<span style="display:inline-block;margin:0 0 0 8px;padding:1px 8px;border-radius:999px;background:${labelHex(l.color)};color:#172033;font:600 11px/1.5 ${FONT};vertical-align:2px;white-space:nowrap">${esc(l.name)}</span>`,
    )
    .join('');
}

const people = (card: CardRef): string => (card.members.length ? card.members.join(', ') : 'Atanmamış');

/** Geri gönderilen makalenin yolu: "Makale İç Onay → Makale Revize" (eski arşiv kayıtlarında hedef yerine şu anki aşama) */
const returnPath = (c: CardRef): string => `${c.returnedFrom ?? ''} → ${c.returnedTo || c.listName}`;
/** Geri gönderildikten sonra ilerlemişse şu anki aşaması: "şu an Makale İstanbul Onay" */
const nowAt = (c: CardRef): string => (c.returnedTo && c.listName && c.listName !== c.returnedTo ? `şu an ${c.listName}` : '');

/** Kart satırı: üstte ad ve seri etiketi, altında tek bir bilgi satırı (parçalar " · " ile), sağda rozet */
function cardRow(card: CardRef, badge: string, showLabels: boolean, lines: string[]): string {
  const url = safeUrl(card.url);
  const name = url
    ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(card.name)}</a>`
    : esc(card.name);
  const info = lines.filter(Boolean).join(' · ');
  return `<tr>
    <td style="padding:11px 12px 11px 0;border-top:1px solid ${C.rule};vertical-align:top">
      <div style="font:600 15px/1.4 ${FONT};color:${C.ink}">${name}${showLabels && card.labels.length ? labelChips(card) : ''}</div>
      ${info ? `<div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:2px">${esc(info)}</div>` : ''}
    </td>
    <td align="right" style="padding:11px 0;border-top:1px solid ${C.rule};vertical-align:top;white-space:nowrap">${badge}</td>
  </tr>`;
}

/** Listenin gösterilmeyen kısmı: "+ 6 makale daha — panoda görün" */
function moreLine(hidden: number, boardUrl: string, _brand: string, noun = 'makale', colspan = 2): string {
  if (hidden <= 0) return '';
  const url = safeUrl(boardUrl);
  const text = `+ ${n(hidden)} ${noun} daha`;
  return `<tr><td colspan="${colspan}" style="padding:12px 0 0;border-top:1px solid ${C.rule};font:600 14px/1.4 ${FONT}">${
    url ? `<a href="${esc(url)}" style="color:${C.accent};text-decoration:none">${text} — panoda görün →</a>` : `<span style="color:${C.muted}">${text}</span>`
  }</td></tr>`;
}

/** Özet kartı: yumuşak zeminde büyük sayı, ne olduğu ve bir satırlık açıklaması */
function kpiTile(value: string, label: string, hint: string, color: string, change = ''): string {
  // Zemin hücrenin kendisinde: aynı satırdaki kartlar eşit boyda olur
  return `<td class="kpi" width="25%" valign="top" bgcolor="${C.slateSoft}" style="padding:16px;border-radius:12px;background:${C.slateSoft}">
    <div style="font:700 32px/1.1 ${FONT};color:${color};letter-spacing:-.02em">${value}</div>
    <div style="font:600 14px/1.35 ${FONT};color:${C.ink};padding-top:8px">${label}</div>
    <div style="font:400 12px/1.4 ${FONT};color:${C.muted};padding-top:2px">${hint}</div>
    ${change}
  </td>`;
}

/**
 * Dar ekran kuralları (scope: e-postada boş, panelde ".tr-rapor "): özet kartları ikişer ikişer dizilir,
 * şeffaf kenar kartlar arasında boşluk bırakır; kişi tablosunun yazı ve boşlukları küçülür.
 */
const mobileCss = (scope: string): string => `@media (max-width: 540px) {
  ${scope}.kpi { display:inline-block !important; width:50% !important; box-sizing:border-box !important; vertical-align:top; border:5px solid transparent !important; background-clip:padding-box !important; }
  ${scope}.tr-th { padding:8px 4px !important; font-size:9px !important; letter-spacing:0 !important; }
  ${scope}.tr-td { padding:10px 4px !important; font-size:13px !important; }
}`;

/** "geçen haftaya göre", "geçen aya göre", "önceki 10 güne göre" */
export function compareLabel(days: number): string {
  if (days === 7) return 'geçen haftaya göre';
  if (days === 14) return 'önceki iki haftaya göre';
  if (days >= 28 && days <= 31) return 'geçen aya göre';
  return `önceki ${days} güne göre`;
}

/** Cümle içinde dönem: "bu hafta", "bu ay", "son 10 günde" */
export function periodName(days: number): string {
  if (days === 7) return 'bu hafta';
  if (days >= 28 && days <= 31) return 'bu ay';
  return `son ${days} günde`;
}

const cap = (s: string): string => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);

/** Değişim oku. good: artışın iyi mi (up), kötü mü (down) yoksa nötr mü (none) olduğu. */
export function changeBadge(cur: number, prev: number, good: 'up' | 'down' | 'none', unit = ''): string {
  const d = cur - prev;
  if (d === 0) return `<div style="font:500 12px/1.3 ${FONT};color:${C.faint};padding-top:4px">= değişmedi</div>`;
  const up = d > 0;
  const color = good === 'none' ? C.muted : (good === 'up') === up ? C.green : C.red;
  return `<div style="font:600 12px/1.3 ${FONT};color:${color};padding-top:4px">${up ? '▲' : '▼'} ${n(Math.abs(d))}${unit}</div>`;
}

/**
 * Hem HTML hem düz metinde kullanılan cümleler. Vurgulanacak kısım « » arasına yazılır:
 * HTML'de kalın, düz metinde işaretsiz gösterilir.
 */
const B = (s: string): string => `«${s}»`;
const asHtml = (s: string): string => esc(s).replace(/«([^»]*)»/g, `<strong style="color:${C.ink}">$1</strong>`);
const asText = (s: string): string => s.replace(/[«»]/g, '');

// ---------- bölümler ----------

/** Raporun bölümleri, rapordaki sırasıyla: içindekiler satırı, numaralar ve düz metin başlıkları buradan gelir. */
const SECTIONS = {
  summary: { id: 'ozet', title: 'Özet' },
  writers: { id: 'hedefler', title: 'Yazar hedefleri' },
  completed: { id: 'yayinlananlar', title: 'Yayına alınanlar' },
  stages: { id: 'asamalar', title: 'Makaleler nerede?' },
  attention: { id: 'dikkat', title: 'Dikkat gerekenler' },
  people: { id: 'kisiler', title: 'Kişiler' },
  durations: { id: 'sureler', title: 'Makale süreleri' },
  series: { id: 'seriler', title: 'Seriler' },
} as const;
type SectionKey = keyof typeof SECTIONS;
type SectionNums = Record<SectionKey, number>;

/** Bölüm numaraları: yazar hedefleri yalnızca hedef tanımlıysa yer alır, numaralar boşluksuz sürer (yoksa 0). */
function sectionNums(withWriters: boolean): SectionNums {
  let k = 0;
  const nums = {} as SectionNums;
  for (const key of Object.keys(SECTIONS) as SectionKey[]) nums[key] = key === 'writers' && !withWriters ? 0 : ++k;
  return nums;
}

const hasWriters = (s: BoardStats): boolean => !!s.writers && (s.writers.writers.length > 0 || s.writers.unknownTargets.length > 0);

/** Ortanca bekleme karşılaştırması: "90+" değerler daha uzun sayılır */
const waitKey = (s: StageStat): number => (s.medianDays ?? -1) + (s.medianAtLeast ? 0.5 : 0);

/** Yayına alınanların ortalama süreleri; süre bilgisi yoksa (ya da eski biçimdeyse) null */
function averageOf(cards: CardRef[]): { writer: string; revise: string; other: string; revised: number; total: number } | null {
  const timed = cards.map((c) => c.times).filter((t): t is CardTimes => !!t && typeof t.writerDays === 'number');
  if (!timed.length) return null;
  const avg = (f: (t: CardTimes) => number): number => timed.reduce((a, t) => a + f(t), 0) / timed.length;
  return {
    writer: durationText(avg((t) => t.writerDays), timed.some((t) => t.atLeast === 'writer')),
    revise: durationText(avg((t) => t.reviseDays), timed.some((t) => t.atLeast === 'revise')),
    other: durationText(avg((t) => t.otherDays), timed.some((t) => t.atLeast === 'other')),
    revised: timed.filter((t) => t.reviseCount > 0).length,
    total: timed.length,
  };
}

/** "Ortalama süre: yazarda 26 gün, revizede 2 gün, diğer aşamalarda 30 gün · revizeye giren: 1 / 4 makale" */
export function averageTimes(cards: CardRef[]): string {
  const a = averageOf(cards);
  return a
    ? `Ortalama süre: yazarda ${a.writer}, revizede ${a.revise}, diğer aşamalarda ${a.other} · revizeye giren: ${n(a.revised)} / ${n(a.total)} makale`
    : '';
}

/** Özetteki "Öne çıkanlar" cümleleri (« » vurgulu) */
function highlights(s: BoardStats, when: string): string[] {
  const out: string[] = [];
  const working = s.stages.filter((x) => !x.done);
  const busiest = [...working].sort((a, b) => b.count - a.count)[0];
  if (busiest && busiest.count > 0) out.push(`En çok makale ${B(busiest.name)} aşamasında: ${n(busiest.count)} makale.`);
  const slowest = working.filter((x) => x.count >= 2 && x.medianDays).sort((a, b) => waitKey(b) - waitKey(a))[0];
  if (slowest && slowest.medianDays) {
    out.push(`En uzun bekleme ${B(slowest.name)} aşamasında: makaleler genelde ${B(daysText(slowest.medianDays, slowest.medianAtLeast) + 'dür')} orada.`);
  }
  const avg = averageOf(s.completed);
  if (avg) out.push(`${cap(when)} yayına alınan makaleler yazarda ortalama ${B(avg.writer)}, revizede ${B(avg.revise)}, diğer aşamalarda ${B(avg.other)} kaldı.`);
  if (s.totals.created) out.push(`${cap(when)} ${B(`${n(s.totals.created)} yeni makale`)} eklendi.`);
  if (s.totals.unassigned) out.push(`${B(`${n(s.totals.unassigned)} makale`)} henüz kimseye atanmamış.`);
  if (s.usesDue && s.totals.overdue) out.push(`${B(`${n(s.totals.overdue)} makalenin`)} teslim tarihi geçti.`);
  return out;
}

const progressText = (t: Totals): string => `Yayında: ${B(n(t.done))} / ${n(t.active + t.done)} makale (%${t.progressPct})`;

/** Bölüm 1: dört özet kutusu, yayındaki pay ve öne çıkanlar */
function summarySection(stats: BoardStats[], t: Totals, prev: Totals | null, days: number, when: string, brand: string): string {
  const staleDays = stats[0]?.staleDays ?? 14;
  const ch = (cur: number, before: number | undefined, good: 'up' | 'down' | 'none'): string =>
    prev && before !== undefined ? changeBadge(cur, before, good) : '';
  const advanced = t.advanced ?? 0;
  const returned = t.returned ?? 0;
  const tiles = [
    kpiTile(n(t.completed), 'Yayına alındı', 'Canlı yayına giren makale', t.completed ? C.green : C.ink, ch(t.completed, prev?.completed, 'up')),
    kpiTile(n(advanced), 'İlerledi', 'Sonraki aşamaya geçen makale', C.ink, ch(advanced, prev?.advanced, 'up')),
    kpiTile(n(returned), 'Geri gönderildi', 'Önceki aşamaya dönen makale', C.ink, ch(returned, prev?.returned, 'none')),
    kpiTile(n(t.stale), 'Uzun süredir bekliyor', `${n(staleDays)}+ gündür aynı aşamada`, t.stale ? C.amber : C.ink, ch(t.stale, prev?.stale, 'down')),
  ].join('');
  const multi = stats.length > 1;
  const points = stats.flatMap((s) => highlights(s, when).map((h) => (multi ? `${B(s.board.name)}: ${h}` : h)));
  const total = t.active + t.done;
  const rows = [
    sectionHead(1, SECTIONS.summary.id, SECTIONS.summary.title, `${cap(when)} neler oldu, makaleler genel olarak ne durumda?`, brand),
    `<tr><td style="padding-top:4px">${table(`<tr>${tiles}</tr>`, 'border-collapse:separate;border-spacing:10px 0')}</td></tr>`,
    prev ? noteLine(`Oklar ${compareLabel(days)} değişimi gösterir.`) : '',
    // Yayındaki pay: solda ne olduğu, sağda sayı; altında kalın çubuk
    `<tr><td style="padding:20px 0 0">
      ${table(`<tr>
        <td style="font:600 15px/1.4 ${FONT};color:${C.ink}">Yayında</td>
        <td align="right" style="font:400 14px/1.4 ${FONT};color:${C.muted};white-space:nowrap"><strong style="color:${C.ink};font-size:16px">${n(t.done)}</strong> / ${n(total)} makale · %${t.progressPct}</td>
      </tr>`)}
      <div style="padding-top:8px">${bar(t.done, total, C.green, 10)}</div>
    </td></tr>`,
  ];
  if (points.length) {
    // Öne çıkanlar: vurgu renginde ince kenarlı, yumuşak zeminli kutu
    rows.push(`<tr><td style="padding-top:22px">
      <div style="padding:16px 18px;border-radius:12px;background:${C.accentSoft};border-left:4px solid ${C.accent}">
        <div style="font:700 15px/1.4 ${FONT};color:${C.ink};padding-bottom:6px">Öne çıkanlar</div>
        ${points.map((p) => `<div style="font:400 14px/1.55 ${FONT};color:${C.ink};padding:4px 0 4px 16px;text-indent:-16px">•&nbsp;&nbsp;${asHtml(p)}</div>`).join('')}
      </div>
    </td></tr>`);
  }
  return rows.join('');
}

/** Aşama satırının alt bilgisi: tipik bekleme ve bekleme sınırını aşanlar */
function stageMeta(s: StageStat, staleDays: number): string {
  if (!s.count) return 'boş';
  const parts: string[] = [];
  if (s.medianDays !== null) parts.push(`genelde ${daysText(s.medianDays, s.medianAtLeast)}dür burada`);
  if (s.stale) parts.push(`<span style="color:${C.amber};font-weight:600">${n(s.stale)} makale ${n(staleDays)}+ gündür bekliyor</span>`);
  // Parçalar dar ekranda ortadan bölünmeden alt satıra geçer
  return parts.map((p) => `<span style="white-space:nowrap">${p}</span>`).join(' &nbsp;·&nbsp; ');
}

interface Ctx {
  s: BoardStats;
  brand: string;
  d: ReturnType<typeof dates>;
  limits: ListLimits;
  when: string;
  nums: SectionNums;
}

/** Biten / geri gönderilen makale adları: en fazla `max` tanesi, kalanı "+N" */
function cardNames(cards: { name: string }[], max: number): string {
  const shown = cards.slice(0, max).map((c) => esc(c.name)).join(', ');
  return cards.length > max ? `${shown} <span style="color:${C.faint}">+${n(cards.length - max)}</span>` : shown;
}

/** Bölüm: yazar hedefleri ve puanlar (yalnızca hedef tanımlıysa) */
function writersSection({ s, brand, d, limits, nums }: Ctx): string[] {
  const w = s.writers;
  if (!w || !nums.writers) return [];
  // Puan rapor sıklığından bağımsız olarak her zaman son 7 güne bakar (eski arşiv kayıtlarında pencere yoktur)
  const span = w.windowStart && w.windowEnd ? ` (${d.range(w.windowStart, w.windowEnd)})` : '';
  const rows = [sectionHead(nums.writers, SECTIONS.writers.id, SECTIONS.writers.title, `Son 7 günde${span} kim haftalık hedefini tutturdu, kaç puan aldı`, brand)];
  if (!w.approvalStage) {
    rows.push(emptyLine('Panoda yazım aşaması bulunamadığı için biten makaleler sayılamadı. WRITER_LIST_NAMES ("Yazım aşamaları") ayarını kontrol edin.'));
  }
  if (w.writers.length) {
    const th = (t: string, align = 'right'): string =>
      `<th class="tr-th" align="${align}" bgcolor="${C.slateSoft}" style="padding:10px ${align === 'left' ? '12px' : '10px'};background:${C.slateSoft};font:600 11px/1.3 ${FONT};letter-spacing:.04em;text-transform:uppercase;color:${C.muted}">${t}</th>`;
    const td = (html: string, color = C.ink, weight = 700): string =>
      `<td class="tr-td" align="right" style="padding:12px 10px;border-top:1px solid ${C.rule};font:${weight} 15px/1.3 ${FONT};color:${color};font-variant-numeric:tabular-nums;white-space:nowrap">${html}</td>`;
    rows.push(`<tr><td style="padding-top:8px">${table(
      `<tr>${th('Yazar', 'left')}${th('Hedef')}${th('Biten')}${th('Geri')}${th('Puan')}</tr>` +
        w.writers
          .map(
            (x) => `<tr>
              <td class="tr-td" style="padding:12px;border-top:1px solid ${C.rule};font:600 15px/1.3 ${FONT};color:${C.ink}">${esc(x.name)}
                <div style="padding-top:4px">${x.met ? chip('Hedef tuttu', C.green, C.greenSoft) : chip(`%${n(x.ratioPct)}`, C.amber, C.amberSoft)}</div>
              </td>
              ${td(n(x.target), C.muted, 400)}
              ${td(n(x.delivered), x.delivered ? C.ink : C.faint)}
              ${td(x.returned ? `−${n(x.returned)}` : '–', x.returned ? C.red : C.faint, x.returned ? 700 : 400)}
              ${td(`<span style="font-size:18px">${n(x.score)}</span>`, x.met ? C.green : C.ink)}
            </tr>`,
          )
          .join(''),
    )}</td></tr>`);

    // Hangi makaleler sayıldı: puanın kaynağı görünsün
    const detail = w.writers
      .filter((x) => x.delivered || x.returned)
      .map(
        (x) => `<div style="padding:6px 0;border-top:1px solid ${C.rule}"><strong style="color:${C.ink}">${esc(x.name)}</strong>${
          x.delivered ? ` · biten: ${cardNames(x.deliveredCards, limits.completed || 3)}` : ''
        }${x.returned ? ` · <span style="color:${C.red}">geri gönderilen: ${cardNames(x.returnedCards, 3)}</span>` : ''}</div>`,
      )
      .join('');
    if (detail) rows.push(`<tr><td style="padding:14px 0 0;font:400 13px/1.55 ${FONT};color:${C.muted}">${detail}</td></tr>`);
  }
  const stages = [...(w.reviseStages ?? []), w.approvalStage ?? 'onay'].map((x) => `"${esc(x)}"`).join(' ya da ');
  rows.push(
    noteLine(
      `Biten: makalenin son 7 günde yazım ya da transkript aşamasından ${stages} aşamasına ilk kez geçmesi (revizeye gitmesi de görevin tamamlandığı anlamına gelir); o anda karta atanmış kişiye sayılır, yeniden teslimler sayılmaz. Hedef haftalıktır; rapor aylık gönderilse de puan son 7 güne bakar. Puan: hedefin tamamı 100, fazlası en fazla ${n(w.scoreCap)}; teslimden sonra yazım listesine geri gönderilen her makale −${n(w.returnPenalty)}.`,
    ),
  );
  if (w.unknownTargets.length) {
    rows.push(noteLine(`<span style="color:${C.amber}">Hedefi girilmiş ama panoda bulunamayan: ${w.unknownTargets.map(esc).join(', ')}.</span>`));
  }
  return rows;
}

/** Bölüm 2: dönemde yayına alınanlar ve hazırlanma süreleri */
function completedSection({ s, brand, d, limits, when, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.completed, SECTIONS.completed.id, SECTIONS.completed.title, `${cap(when)} canlı yayına giren makaleler ve hazırlanmalarının ne kadar sürdüğü`, brand)];
  if (!s.completed.length) return [...rows, emptyLine(`${cap(when)} yayına alınan makale yok.`)];
  const avg = averageTimes(s.completed);
  if (avg) rows.push(noteLine(avg));
  rows.push(cardList(s, brand, limits, s.completed, limits.completed, (c) => chip(c.completedAt ? d.day(c.completedAt) : 'Yayında', C.green, C.greenSoft), (c) => [people(c), timesText(c.times)]));
  return rows;
}

/** Bölüm 3: aşamalardaki makale sayısı ve tipik bekleme */
function stagesSection({ s, brand, when, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.stages, SECTIONS.stages.id, SECTIONS.stages.title, 'Panodaki her aşamada şu an kaç makale var ve genelde ne kadardır orada bekliyor', brand)];
  if (!s.stages.length) return [...rows, emptyLine('Panoda açık liste yok.')];
  const working = s.stages.filter((x) => !x.done);
  const max = Math.max(...working.map((x) => x.count), 1);
  const body = working.map((x) => metricRow(x.name, stageMeta(x, s.staleDays), x.count, max, brand, n(x.count))).join('');
  const finish = s.stages
    .filter((x) => x.done)
    .map((x) => {
      const sub = [
        x.entered ? `${when} ${n(x.entered)} makale eklendi` : `${when} yeni makale eklenmedi`,
        x.left ? `${n(x.left)} makale yayından geri çekildi` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      // Hattın sonu: yeşil zeminli kapanış satırı
      return `<tr><td style="padding:14px 0 0;border-top:1px solid ${C.rule}">
        <div style="padding:14px 16px;border-radius:12px;background:${C.greenSoft}">
          ${table(`<tr>
            <td style="font:700 15px/1.4 ${FONT};color:${C.green};padding-right:12px">✓ ${esc(x.name)}</td>
            <td align="right" style="font:700 16px/1.4 ${FONT};color:${C.green};white-space:nowrap">${n(x.count)}</td>
          </tr>`)}
          <div style="font:400 13px/1.5 ${FONT};color:${C.ink};padding-top:4px">${sub}</div>
        </div>
      </td></tr>`;
    })
    .join('');
  rows.push(`<tr><td>${table(body + finish)}</td></tr>`);
  rows.push(noteLine('Sayılar aşamadaki makale sayısıdır. "Genelde" aşamadaki makalelerin yarısının en az bu kadar süredir orada beklediğini gösterir.'));
  return rows;
}

/** Bölüm 4: takılanlar, geri gönderilenler ve (kullanılıyorsa) teslim tarihleri */
function attentionSection({ s, brand, d, limits, when, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.attention, SECTIONS.attention.id, SECTIONS.attention.title, 'Uzun süredir aynı yerde duran ve geri gönderilen makaleler', brand)];
  const where = (c: CardRef): string => [c.listName, people(c)].filter(Boolean).join(' · ');
  const part = (title: string, note: string, cards: CardRef[], limit: number, badge: (c: CardRef) => string, lines: (c: CardRef) => string[], empty: string): void => {
    rows.push(subHead(`${title} (${n(cards.length)})`, note));
    rows.push(cards.length ? cardList(s, brand, limits, cards, limit, badge, lines) : emptyLine(empty));
  };
  part(
    'Uzun süredir bekleyenler',
    `${n(s.staleDays)} gün ya da daha uzun süredir aşama değiştirmeyen makaleler · yayına en yakın olanlar önce`,
    s.stale,
    limits.stale,
    (c) => chip(daysText(c.daysInStage ?? 0, c.daysInStageAtLeast), C.amber, C.amberSoft),
    (c) => [where(c)],
    'Uzun süredir bekleyen makale yok.',
  );
  part(
    'Geri gönderilenler',
    `${cap(when)} önceki bir aşamaya döndürülen makaleler`,
    s.returned,
    limits.returned,
    (c) => chip(c.returnedAt ? d.day(c.returnedAt) : 'Geri döndü', C.muted, C.slateSoft),
    (c) => [returnPath(c), [people(c), nowAt(c)].filter(Boolean).join(' · ')],
    `${cap(when)} geri gönderilen makale yok.`,
  );
  if (s.usesDue) {
    part(
      'Teslim tarihi geçenler',
      'Kartta teslim tarihi geçmiş, henüz yayına alınmamış makaleler',
      s.overdue,
      limits.overdue,
      (c) => chip(c.daysLate ? `${n(c.daysLate)} gün gecikti` : 'Bugün gecikti', C.red, C.redSoft),
      (c) => [where(c)],
      'Teslim tarihi geçen makale yok.',
    );
    part(
      'Yaklaşan teslimler',
      'Teslim tarihi yaklaşan makaleler',
      s.dueSoon,
      limits.dueSoon,
      (c) => chip(c.daysLeft === 0 ? 'Bugün' : c.daysLeft === 1 ? 'Yarın' : `${n(c.daysLeft ?? 0)} gün kaldı`, C.amber, C.amberSoft),
      (c) => [where(c)],
      'Önümüzdeki günlerde teslim tarihi olan makale yok.',
    );
  }
  return rows;
}

/** Bölüm 5: kişi başına makale sayıları */
function peopleSection({ s, brand, limits, when, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.people, SECTIONS.people.id, SECTIONS.people.title, `Kimin üzerinde kaç makale var, ${when} ne kadarı ilerledi`, brand)];
  if (!s.members.length) return [...rows, emptyLine(s.writersOnly ? 'Seçilen yazarlara atanmış makale yok.' : 'Kimseye atanmış makale yok.')];
  const cols: { title: string; value: (m: BoardStats['members'][number]) => number; color: string }[] = [
    { title: 'Üzerinde', value: (m) => m.active, color: C.ink },
    { title: 'İlerleyen', value: (m) => m.advanced, color: C.ink },
    { title: 'Yayınlanan', value: (m) => m.completed, color: C.green },
    { title: 'Bekleyen', value: (m) => m.stale, color: C.amber },
    ...(s.usesDue ? [{ title: 'Geciken', value: (m: BoardStats['members'][number]) => m.overdue, color: C.red }] : []),
  ];
  // Başlık satırı yumuşak zeminli; sıfırlar soluk "–" (dolu hücreler göze çarpsın), sayılar hizalı
  // Dar ekranda (tr-th / tr-td sınıfları) yazı ve boşluklar küçülür: beş sütun telefona sığar
  const th = (t: string, align = 'right'): string =>
    `<th class="tr-th" align="${align}" bgcolor="${C.slateSoft}" style="padding:10px ${align === 'left' ? '12px' : '10px'};background:${C.slateSoft};font:600 11px/1.3 ${FONT};letter-spacing:.04em;text-transform:uppercase;color:${C.muted}">${t}</th>`;
  const td = (v: number, color: string): string =>
    `<td class="tr-td" align="right" style="padding:12px 10px;border-top:1px solid ${C.rule};font:${v ? 700 : 400} 15px/1.3 ${FONT};color:${v ? color : C.faint};font-variant-numeric:tabular-nums">${v ? n(v) : '–'}</td>`;
  // En çok makalesi olanlar; "Atanmamış" satırı her zaman sonda
  const named = s.members.filter((m) => m.id !== UNASSIGNED);
  const shown = [...named.slice(0, limits.tableRows), ...s.members.filter((m) => m.id === UNASSIGNED)];
  rows.push(`<tr><td style="padding-top:8px">${table(
    `<tr>${th(s.writersOnly ? 'Yazar' : 'Kişi', 'left')}${cols.map((c) => th(c.title)).join('')}</tr>` +
      shown
        .map(
          (m) => `<tr>
            <td class="tr-td" style="padding:12px;border-top:1px solid ${C.rule};font:${m.id === UNASSIGNED ? 400 : 600} 15px/1.3 ${FONT};color:${m.id === UNASSIGNED ? C.muted : C.ink}">${esc(m.name)}</td>
            ${cols.map((c) => td(c.value(m), c.color)).join('')}
          </tr>`,
        )
        .join('') +
      moreLine(named.length - shown.filter((m) => m.id !== UNASSIGNED).length, s.board.url, brand, 'kişi', cols.length + 1),
  )}</td></tr>`);
  rows.push(
    noteLine(
      `Üzerinde: kişiye atanmış, henüz yayınlanmamış makale · İlerleyen ve Yayınlanan: ${when} · Bekleyen: ${n(s.staleDays)}+ gündür aynı aşamada. Birden çok kişiye atanmış makale her birinde sayılır.${s.writersOnly ? ' Yalnızca panelde yazar olarak seçilen kişiler gösterilir.' : ''}`,
    ),
  );
  return rows;
}

/** Bölüm 6: aşama başına süre ve yazarın gerçek süresi */
function durationsSection({ s, brand, limits, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.durations, SECTIONS.durations.id, SECTIONS.durations.title, 'Makaleler hangi aşamada ne kadar kalıyor, yazarda ne kadar süre geçiyor', brand)];

  // Aşamalarda geçen süre: her aşamanın ortalaması (aynı aşamaya birden çok giriş toplanır)
  const stageTimes = s.stageTimes ?? [];
  if (stageTimes.length) {
    rows.push(subHead('Aşamalarda geçen süre', 'Hattaki ve bu dönem yayına alınan makalelerin her aşamada ortalama ne kadar kaldığı'));
    const max = Math.max(...stageTimes.map((x) => x.avgDays), 1);
    rows.push(
      `<tr><td>${table(
        stageTimes
          .map((x) =>
            metricRow(
              x.name,
              `${n(x.cards)} makale${s.writerListNames?.includes(x.name) ? ' · yazım aşaması' : s.reviseListNames?.includes(x.name) ? ' · revize' : ''}`,
              x.avgDays,
              max,
              C.accent,
              durationText(x.avgDays, x.atLeast),
            ),
          )
          .join(''),
      )}</td></tr>`,
    );
  }

  // Yazar süreleri: yazım aşamasında, kişiye atanmışken geçen süre (onay, görsel, SEO ve revize hariç)
  const cards = s.durations ?? [];
  const writerNames = s.writerListNames ?? [];
  rows.push(
    subHead(
      'Yazar süreleri',
      writerNames.length
        ? `Yalnızca yazım aşamasında (${esc(writerNames.join(', '))}) makale bir kişiye atanmışken geçen süre; revize, onay ve diğer aşamalar ayrı. En uzun önce.`
        : 'Yazım aşaması bulunamadığı için revize ve yayın dışındaki tüm süre yazara yazılıyor (WRITER_LIST_NAMES ayarını kontrol edin). En uzun önce.',
    ),
  );
  if (!cards.length) return [...rows, emptyLine('Yazım aşamasında kimseye atanmış makale yok.')];
  rows.push(
    cardList(
      s,
      brand,
      limits,
      cards,
      limits.durations,
      (c) => chip(durationText(c.times?.writerDays ?? 0, c.times?.atLeast === 'writer'), C.ink, C.slateSoft),
      (c) => [[c.listName, people(c)].filter(Boolean).join(' · '), reviseText(c.times), otherText(c.times)],
    ),
  );
  return rows;
}

/** Bölüm 7: seriler (etiketler) */
function seriesSection({ s, brand, limits, when, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.series, SECTIONS.series.id, SECTIONS.series.title, 'Her serinin (Trello etiketinin) kaç makalesi yayında', brand)];
  const named = s.series.filter((x) => x.key !== NO_LABEL);
  if (!named.length) {
    return [...rows, emptyLine(s.series.length ? 'Kartlarda etiket yok; seri dökümü için kartlara seri etiketi ekleyin.' : 'Makale yok.')];
  }
  // En büyük seriler; "Serisiz" her zaman sonda
  const shown = [...named.slice(0, limits.tableRows), ...s.series.filter((x) => x.key === NO_LABEL)];
  const body = shown
    .map((x) => {
      const sub = [
        `${n(x.done)} / ${n(x.done + x.active)} makale yayında`,
        x.completed ? `<span style="color:${C.green};font-weight:600">${when} ${n(x.completed)} yayına alındı</span>` : '',
      ]
        .filter(Boolean)
        .map((p) => `<span style="white-space:nowrap">${p}</span>`)
        .join(' &nbsp;·&nbsp; ');
      return metricRow(x.name, sub, x.done, x.done + x.active, labelHex(x.color), `%${x.progressPct}`, labelHex(x.color));
    })
    .join('');
  rows.push(`<tr><td>${table(body + moreLine(named.length - Math.min(named.length, limits.tableRows), s.board.url, brand, 'seri', 1))}</td></tr>`);
  return rows;
}

/** Kart listesi (sınırı aşan kısım için "+ N makale daha") */
function cardList(
  s: BoardStats,
  brand: string,
  limits: ListLimits,
  cards: CardRef[],
  limit: number,
  badge: (c: CardRef) => string,
  lines: (c: CardRef) => string[],
): string {
  return `<tr><td>${table(
    cards.slice(0, limit).map((c) => cardRow(c, badge(c), limits.labels, lines(c))).join('') + moreLine(cards.length - limit, s.board.url, brand),
  )}</td></tr>`;
}

/** Bölüm 2–7 (pano başına). Çok panoda her pano kendi başlığıyla, çok sayıda panoda yalnızca özet satırı. */
function boardSection(s: BoardStats, brand: string, d: ReturnType<typeof dates>, multi: boolean, limits: ListLimits, when: string, nums: SectionNums): string {
  const rows: string[] = [];
  const url = safeUrl(s.board.url);
  if (multi || limits.sections === 'summary') {
    rows.push(`<tr><td style="padding:34px 0 0">
      <div style="font:700 19px/1.3 ${FONT};color:${C.ink}">${
        url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(s.board.name)}</a>` : esc(s.board.name)
      }</div>
      <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding:4px 0 8px">${asHtml(progressText(s.totals))}</div>
      ${bar(s.totals.done, s.totals.active + s.totals.done, C.green)}
      <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:8px">${[
        `${n(s.totals.completed)} yayına alındı`,
        `${n(s.totals.advanced ?? 0)} ilerledi`,
        `${n(s.totals.returned ?? 0)} geri gönderildi`,
        `${n(s.totals.stale)} uzun süredir bekliyor`,
      ].join(' &nbsp;·&nbsp; ')}</div>
    </td></tr>`);
  }
  if (limits.sections === 'summary') {
    if (url) rows.push(`<tr><td style="padding:6px 0 0;font:400 13px/1.5 ${FONT}"><a href="${esc(url)}" style="color:${brand};text-decoration:none">Ayrıntılar panoda →</a></td></tr>`);
    return table(rows.join(''));
  }
  const ctx: Ctx = { s, brand, d, limits, when, nums };
  rows.push(...writersSection(ctx), ...completedSection(ctx), ...stagesSection(ctx), ...attentionSection(ctx), ...peopleSection(ctx), ...durationsSection(ctx), ...seriesSection(ctx));
  return table(rows.join(''));
}

// ---------- düz metin sürümü ----------

function textVersion(stats: BoardStats[], meta: RenderMeta, t: Totals, range: string, when: string): string {
  const p = meta.previous;
  const was = (v: number | undefined): string => (p && v !== undefined ? ` (önceki dönem: ${v})` : '');
  const nums = sectionNums(stats.some(hasWriters));
  const head = (k: SectionKey, extra = ''): string => `${nums[k]}. ${SECTIONS[k].title.toLocaleUpperCase('tr-TR')}${extra}`;
  const staleDays = stats[0]?.staleDays ?? 14;
  const lines: string[] = [meta.title, `${range} · ${stats.map((s) => s.board.name).join(', ')}`, ''];
  lines.push(
    head('summary'),
    `Yayına alındı: ${t.completed}${was(p?.completed)}`,
    `İlerledi (sonraki aşamaya geçti): ${t.advanced ?? 0}${was(p?.advanced)}`,
    `Geri gönderildi (önceki aşamaya döndü): ${t.returned ?? 0}${was(p?.returned)}`,
    `Uzun süredir bekliyor (${staleDays}+ gün aynı aşamada): ${t.stale}${was(p?.stale)}`,
    asText(progressText(t)),
  );
  const points = stats.flatMap((s) => highlights(s, when).map((h) => (stats.length > 1 ? `${s.board.name}: ${h}` : h)));
  if (points.length) lines.push('Öne çıkanlar:', ...points.map((h) => `- ${asText(h)}`));
  const link = (c: CardRef): string => (c.url ? ` ${c.url}` : '');
  const listOf = (cards: CardRef[], limit: number, line: (c: CardRef) => string, empty: string): string[] =>
    cards.length ? [...cards.slice(0, limit).map((c) => `- ${line(c)}${link(c)}`), ...(cards.length > limit ? [`- + ${cards.length - limit} makale daha`] : [])] : [empty];

  for (const s of stats) {
    if (stats.length > 1) lines.push('', `== ${s.board.name} (${s.board.url}) ==`);
    if (s.writers && nums.writers) {
      lines.push('', head('writers', ' — son 7 gün (hedef / biten / geri gönderilen → puan)'));
      for (const x of s.writers.writers) {
        lines.push(`- ${x.name}: ${x.target} / ${x.delivered} / ${x.returned} → ${x.score} puan${x.met ? ' (hedef tuttu)' : ` (%${x.ratioPct})`}`);
      }
      lines.push(`Biten: revizeye ya da onaya ilk kez giden makale. Puan: hedefin tamamı 100, fazlası en fazla ${s.writers.scoreCap}; teslimden sonra yazım listesine geri gönderilen her makale -${s.writers.returnPenalty}.`);
      if (s.writers.unknownTargets.length) lines.push(`Panoda bulunamayan: ${s.writers.unknownTargets.join(', ')}`);
    }
    lines.push(
      '',
      head('completed', ` (${s.completed.length})`),
      ...(s.completed.length && averageTimes(s.completed) ? [averageTimes(s.completed)] : []),
      ...listOf(
        s.completed,
        LIMIT_LEVELS[0]!.completed,
        (c) => [c.name, c.completedAt ? dates(meta.timezone).day(c.completedAt) : '', people(c), timesText(c.times)].filter(Boolean).join(' · '),
        `${cap(when)} yayına alınan makale yok.`,
      ),
      '',
      head('stages'),
    );
    for (const x of s.stages) {
      if (x.done) {
        lines.push(`- ✓ ${x.name}: ${x.count} makale (${when} ${x.entered} eklendi${x.left ? `, ${x.left} geri çekildi` : ''})`);
        continue;
      }
      const parts = [`${x.count} makale`];
      if (x.medianDays !== null) parts.push(`genelde ${daysText(x.medianDays, x.medianAtLeast)}dür burada`);
      if (x.stale) parts.push(`${x.stale} makale ${s.staleDays}+ gündür bekliyor`);
      lines.push(`- ${x.name}: ${parts.join(' · ')}`);
    }
    lines.push(
      '',
      head('attention'),
      `Uzun süredir bekleyenler (${s.stale.length}):`,
      ...listOf(s.stale, LIMIT_LEVELS[0]!.stale, (c) => `${c.name} — ${c.listName}, ${daysText(c.daysInStage ?? 0, c.daysInStageAtLeast)} (${people(c)})`, 'Yok.'),
      `Geri gönderilenler (${s.returned.length}):`,
      ...listOf(s.returned, LIMIT_LEVELS[0]!.returned, (c) => `${c.name} — ${returnPath(c)} (${[people(c), nowAt(c)].filter(Boolean).join(', ')})`, 'Yok.'),
      '',
      head('people', ' (üzerinde / ilerleyen / yayınlanan / bekleyen)'),
      ...(s.members.length ? s.members.map((m) => `- ${m.name}: ${m.active} / ${m.advanced} / ${m.completed} / ${m.stale}`) : ['Kimseye atanmış makale yok.']),
      '',
      head('durations', ' (yazar süreleri: yazım aşamasında geçen süre, en uzun önce)'),
      ...listOf(
        s.durations ?? [],
        LIMIT_LEVELS[0]!.durations,
        (c) => `${c.name} — ${c.listName} · ${timesText(c.times)} (${people(c)})`,
        'Kimseye atanmış makale yok.',
      ),
      '',
      head('series'),
      ...s.series.filter((x) => x.key !== NO_LABEL).map((x) => `- ${x.name}: ${x.done} / ${x.done + x.active} yayında (%${x.progressPct})`),
    );
  }
  lines.push('', `Oluşturulma: ${dates(meta.timezone).stamp(meta.generatedAt)}`);
  return lines.join('\n');
}

// ---------- ana şablon ----------

/** Raporu e-posta boyut sınırına sığana kadar kademeli kısaltarak üretir. */
export function renderWithinBudget(stats: BoardStats[], meta: RenderMeta, maxBytes = MAX_EMAIL_BYTES): RenderedReport & { bytes: number; level: number } {
  let last: RenderedReport & { bytes: number; level: number } = { subject: '', html: '', text: '', bytes: 0, level: 0 };
  for (let level = 0; level < LIMIT_LEVELS.length; level++) {
    const r = renderReport(stats, meta, level);
    last = { ...r, bytes: Buffer.byteLength(r.html), level };
    if (last.bytes <= maxBytes) return last;
  }
  return last;
}

/** E-posta ve panel sürümünün ortak içeriği: konu, içindekiler, bölümler ve (varsa) ayar uyarıları */
function reportParts(stats: BoardStats[], meta: RenderMeta, level: number, brand: string) {
  const limits = LIMIT_LEVELS[Math.min(level, LIMIT_LEVELS.length - 1)]!;
  const d = dates(meta.timezone);
  const t = sumTotals(stats);
  const first = stats[0];
  const days = meta.periodDays ?? first?.period.days ?? 7;
  const when = periodName(first?.period.days ?? days);
  const range = first ? d.range(first.period.start, first.period.end) : d.day(meta.generatedAt);
  const boards = stats.map((s) => s.board.name).join(', ');
  const multi = stats.length > 1;

  const subject = `${meta.title}: ${range} · ${t.completed} makale yayına alındı, ${t.advanced ?? 0} makale ilerledi`;
  const preheader = `${cap(when)} ${t.completed} makale yayına alındı, ${t.advanced ?? 0} makale sonraki aşamaya geçti, ${t.returned ?? 0} makale geri gönderildi. ${t.active} makale yayına hazırlanıyor.`;
  const doneNames = [...new Set(stats.flatMap((s) => s.doneListNames))];
  // Eski arşiv kayıtlarında revize listesi bilgisi yoktur
  const reviseNames = [...new Set(stats.flatMap((s) => s.reviseListNames ?? []))];

  // İçindekiler: tek panoda bölümlere bağlantı verir; yazar hedefleri yalnızca hedef tanımlıysa
  const nums = sectionNums(stats.some(hasWriters));
  const toc = limits.sections === 'summary'
    ? ''
    : (Object.keys(SECTIONS) as SectionKey[])
        .filter((k) => nums[k] > 0)
        .map((k) => {
          const x = SECTIONS[k];
          return multi ? `${nums[k]} ${x.title}` : `<a href="#${x.id}" style="color:${C.muted};text-decoration:none">${nums[k]}&nbsp;${esc(x.title)}</a>`;
        })
        .join(' &nbsp;·&nbsp; ');

  // Yalnızca bir şey ters gittiğinde: ayarlar panoyla eşleşmezse rapor sessizce yanıltmasın
  const warnings = [
    doneNames.length ? '' : 'Uyarı: hiçbir liste "yayında/tamamlandı" olarak eşleşmedi; DONE_LIST_NAMES ("Yayında sayılan listeler") ortam değişkenini kontrol edin.',
    reviseNames.length ? '' : 'Uyarı: revize listesi bulunamadı; revize süresi ayrı tutulmuyor. REVISE_LIST_NAMES ("Revize listeleri") ortam değişkenini kontrol edin.',
  ].filter(Boolean);
  const warningBox = warnings.length
    ? `<div style="margin-top:28px;padding:14px 16px;border-radius:12px;background:${C.amberSoft};font:400 13px/1.55 ${FONT};color:${C.amber}">${warnings.map((w) => `<div>${w}</div>`).join('')}</div>`
    : '';

  const body = `${table(summarySection(stats, t, meta.previous ?? null, days, when, brand))}
      ${stats.map((s) => boardSection(s, brand, d, multi, limits, when, nums)).join('')}
      ${warningBox}`;
  // E-postanın en altındaki tek satır: ne zaman oluşturulduğu (ve listeler kısaltıldıysa nedeni)
  const footer = `${esc(d.stamp(meta.generatedAt))} tarihinde Trello verilerinden otomatik oluşturuldu.${
    level > 0 ? ' E-posta boyut sınırı nedeniyle makale listeleri kısaltıldı; tamamı Trello panosunda.' : ''
  }`;

  return { t, when, range, boards, subject, preheader, toc, body, footer };
}

export function renderReport(stats: BoardStats[], meta: RenderMeta, level = 0): RenderedReport {
  const brand = meta.brandColor;
  const onBrand = textOn(brand);
  // Vurgu tonları kurumsal renkten: numaralar, bağlantılar ve "Öne çıkanlar" kutusu
  const previous = C;
  C = { ...EMAIL_COLORS, accent: brand, accentSoft: tint(brand, 0.9), onAccent: onBrand };
  try {
    return emailDocument(stats, meta, level, brand, onBrand);
  } finally {
    C = previous;
  }
}

function emailDocument(stats: BoardStats[], meta: RenderMeta, level: number, brand: string, onBrand: string): RenderedReport {
  const p = reportParts(stats, meta, level, brand);

  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(meta.title)}</title>
<style>
  @media (max-width: 540px) { .wrap { padding: 20px 16px !important; } }
  ${mobileCss('')}
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page}">${esc(p.preheader)}</div>
${table(`<tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;border-collapse:separate;background:${C.card};border-radius:16px;overflow:hidden">
    <tr><td bgcolor="${brand}" style="background:${brand};padding:28px 32px" class="wrap">
      <div style="font:600 12px/1.4 ${FONT};letter-spacing:.08em;text-transform:uppercase;color:${onBrand};opacity:.85">${esc(p.range)}</div>
      <div style="font:700 26px/1.25 ${FONT};color:${onBrand};padding-top:8px;letter-spacing:-.01em">${esc(meta.title)}</div>
      <div style="font:400 15px/1.4 ${FONT};color:${onBrand};opacity:.9;padding-top:4px">${esc(p.boards)}</div>
    </td></tr>
    ${p.toc ? `<tr><td class="wrap" style="padding:14px 32px;background:${C.slateSoft};font:400 13px/1.7 ${FONT};color:${C.muted}"><strong style="color:${C.ink}">Bu raporda:</strong> &nbsp;${p.toc}</td></tr>` : ''}
    <tr><td class="wrap" style="padding:12px 32px 36px">
      ${p.body}
    </td></tr>
    <tr><td class="wrap" style="padding:22px 32px 28px;border-top:1px solid ${C.rule};font:400 13px/1.6 ${FONT};color:${C.faint}">
      ${p.footer}
    </td></tr>
  </table>
</td></tr>`, `background:${C.page}`)}
</body>
</html>`;

  return { subject: p.subject, html: minifyHtml(html), text: textVersion(stats, meta, p.t, p.range, p.when) };
}

/**
 * Panelde sayfaya gömülen rapor: e-postayla aynı bölümler, ama ayrı bir belge değil bir HTML parçası.
 * Panelin tema renklerini (açık/koyu) kullanır; çerçeve, gri kenar boşluğu ve renkli başlık bandı yoktur.
 * Trello'dan gelen tüm metinler esc() ile kaçışlıdır; dış bağlantılar yeni sekmede açılır.
 */
export function renderPanelHtml(stats: BoardStats[], meta: RenderMeta): string {
  const previous = C;
  C = PANEL_COLORS;
  try {
    const p = reportParts(stats, meta, 0, 'var(--color-accent)');
    const html = `<div class="tr-rapor" style="font:400 15px/1.55 ${FONT};color:${C.ink}">
  <style>${mobileCss('.tr-rapor ')}</style>
  <div style="font:600 12px/1.4 ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.muted}">${esc(p.range)} · ${esc(p.boards)}</div>
  ${p.toc ? `<div style="margin-top:10px;padding:12px 16px;border-radius:12px;background:${C.slateSoft};font:400 13px/1.7 ${FONT};color:${C.muted}"><strong style="color:${C.ink}">Bu raporda:</strong> &nbsp;${p.toc}</div>` : ''}
  ${p.body}
</div>`;
    // Kart ve pano bağlantıları paneli terk etmesin: yeni sekmede açılır (içindekiler bağlantıları sayfa içidir)
    return minifyHtml(html).replace(/<a href="http/g, '<a target="_blank" rel="noopener noreferrer" href="http');
  } finally {
    C = previous;
  }
}
