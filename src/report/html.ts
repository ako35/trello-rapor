import { NO_LABEL, sumTotals, UNASSIGNED, type BoardStats, type CardRef, type CardTimes, type SeriesStat, type StagePhase, type StageStat, type Totals } from './analyze.ts';

/**
 * E-posta şablonu. E-posta istemcileri (Gmail, Outlook, iOS Mail) dış CSS, web fontu ve SVG'yi
 * güvenilir biçimde göstermediği için tablo tabanlı düzen, satır içi stiller ve tablo hücresinden
 * çizilen çubuk grafikler kullanılır. Görsel dosya üretmeye gerek kalmaz.
 *
 * Görünüm kart tabanlı bir göstergedir: renkli başlık bandı ve her bölüm ayrı bir kart
 * (beyaz zemin, ince kenar, yuvarlak köşe). Özet büyük sayılı kutularla, yazar hedefleri halka ve ilerleme
 * çubuğuyla gösterilir. Panel sürümünde halkalar gerçek orandadır (conic-gradient); e-postada renkli çerçeve.
 *
 * Rapor bir makale üretim hattını numaralı bölümlerle, sade bir dille anlatır:
 *   Özet · (Yazar hedefleri, yalnızca hedef tanımlıysa) · Makaleler nerede? · Kişiler · Seriler
 *   — numaralar sırayla, boşluksuz verilir.
 * Her bölümün başında hangi soruyu yanıtladığı yazar; teknik terimler (ortanca, giriş/çıkış) kullanılmaz.
 * Kullanıcı isteğiyle kaldırılanlar: ayrı "Yayına alınanlar" listesi (sayısı Özet'te kalır), başlık bandının
 * altındaki "Bu raporda:" içindekiler satırı, "Makale süreleri" bölümü (aşamalarda geçen süre, yazar süreleri) ve
 * "Dikkat gerekenler" bölümü (uzun süredir bekleyen, geri gönderilen, teslimi geçen/yaklaşan makale listeleri;
 * sayıları Özet'te ve Kişiler tablosunda kalır).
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
  /** Çubuk ve halka dolguları: yazı renklerinden daha canlı tonlar (yazı için koyu tonlar kalır) */
  greenFill: '#17B26A',
  amberFill: '#F79009',
  redFill: '#F04438',
  slateSoft: '#F4F5F8',
  /** Grafik serileri (aşama türleri): dataviz doğrulayıcısından geçen ilk üç kategorik renk ve nötr gri */
  series1: '#2A78D6',
  series2: '#EB6834',
  series3: '#1BAF7A',
  /** Yeşil serinin açık tonu: oran çubuklarının izi */
  series3Track: '#D1EFE4',
  seriesOther: '#A3ABB8',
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
  greenFill: 'var(--color-good-fill)',
  amberFill: 'var(--color-warn-fill)',
  redFill: 'var(--color-bad-fill)',
  // Bölümler yüzey renginde kartlardır; kart içindeki yumuşak zeminler (özet kutuları, tablo başlığı) bir ton koyu
  slateSoft: 'var(--color-sunken)',
  series1: 'var(--color-series-1)',
  series2: 'var(--color-series-2)',
  series3: 'var(--color-series-3)',
  series3Track: 'color-mix(in srgb, var(--color-series-3) 22%, transparent)',
  seriesOther: 'var(--color-series-other)',
  accent: 'var(--color-accent)',
  accentSoft: 'var(--color-accent-soft)',
  onAccent: 'var(--color-accent-ink)',
};

/**
 * Geçerli renk takımı. Bölüm parçaları bunu okur; panel sürümü üretilirken kısa süreliğine PANEL_COLORS olur.
 * Üretim tamamen eşzamanlı olduğundan iki üretim birbirine karışmaz.
 */
let C: Palette = EMAIL_COLORS;
const EMAIL_FONT = "-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
/** Yazı ailesi: e-postada sistem yazıları, panelde panelin yazısı (Inter) */
let FONT = EMAIL_FONT;
/** Panel sürümü üretiliyor mu: tarayıcıya özgü süsler (oranlı halka, gölge) yalnızca panelde */
let PANEL = false;

/** İki rengi karıştırır (amount: 0 a, 1 b): başlık bandının ikinci ton rengi için */
function mixHex(a: string, b: string, amount: number): string {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const ch = (sh: number): string => Math.round(((x >> sh) & 255) + (((y >> sh) & 255) - ((x >> sh) & 255)) * amount).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`.toUpperCase();
}

/** Listelerde ve tablolarda gösterilecek en fazla satır; e-posta boyut sınırını aşınca bir sonraki kademeye geçilir. */
export interface ListLimits {
  /** Yazar hedeflerinde "Biten" satırındaki en fazla makale adı */
  completed: number;
  /** "Makaleler nerede?" listesinde proje başına en fazla makale: ilk kademede hepsi, e-posta sınırı aşılırsa daha az (panelde her zaman hepsi) */
  articles: number;
  /** Kişi ve seri tablolarında en fazla satır (atanmamışlar satırı hariç) */
  tableRows: number;
  /** full: pano başına tüm bölümler · summary: yalnızca ilerleme ve temel sayılar (çok pano) */
  sections: 'full' | 'summary';
}

export const LIMIT_LEVELS: readonly ListLimits[] = [
  { completed: 8, articles: Number.POSITIVE_INFINITY, tableRows: 25, sections: 'full' },
  { completed: 6, articles: 5, tableRows: 20, sections: 'full' },
  { completed: 4, articles: 2, tableRows: 15, sections: 'full' },
  { completed: 3, articles: 1, tableRows: 12, sections: 'full' },
  // Makale adları yerine yalnızca sayılar ve "panoda görün" bağlantısı
  { completed: 0, articles: 0, tableRows: 10, sections: 'full' },
  // Son kademe (çok pano): pano başına özet; ayrıntı panelde ve Trello'da
  { completed: 0, articles: 0, tableRows: 0, sections: 'summary' },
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
    dayYear: (iso: string | Date): string => dayYear.format(new Date(iso)),
    range: (start: string, end: string): string => `${day.format(new Date(start))} – ${dayYear.format(new Date(end))}`,
    stamp: (d: Date): string => stamp.format(d),
  };
}

// ---------- küçük yapı taşları ----------

const table = (inner: string, style = ''): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${style}">${inner}</table>`;

/** Yuvarlak uçlu yatay çubuk (tablo hücresinden: e-posta istemcilerinde de görünür); track: dolmayan kısmın rengi */
function bar(value: number, max: number, color: string, height = 8, track = C.track): string {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  const cell = `height:${height}px;font-size:0;line-height:0;border-radius:${height / 2}px`;
  if (pct === 0) return table(`<tr><td bgcolor="${track}" style="${cell};background:${track}">&nbsp;</td></tr>`);
  const rest = pct < 100 ? `<td style="font-size:0;line-height:0">&nbsp;</td>` : '';
  return table(
    `<tr><td width="${pct}%" bgcolor="${color}" style="${cell};background:${color}">&nbsp;</td>${rest}</tr>`,
    `background:${track};border-radius:${height / 2}px`,
  );
}

const swatch = (color: string): string =>
  `<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${color};margin-right:8px;vertical-align:middle"></span>`;

/**
 * Bölüm başlığı (kartın üst satırı): yumuşak zeminli numara, ad ve bölümün yanıtladığı soru.
 */
function sectionHead(num: number, id: string, title: string, question: string, _brand: string): string {
  return `<tr><td id="${id}" style="padding:0 0 16px">
    ${table(`<tr>
      <td width="48" valign="top"><div style="width:36px;height:36px;border-radius:11px;background:${C.accentSoft};color:${C.accent};font:700 15px/36px ${FONT};text-align:center">${num}</div></td>
      <td valign="middle">
        <div style="font:700 19px/1.3 ${FONT};color:${C.ink};letter-spacing:-.015em">${esc(title)}</div>
        <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:2px">${question}</div>
      </td>
    </tr>`)}
  </td></tr>`;
}

/**
 * Bölüm kartı: beyaz (panelde yüzey rengi) zemin, ince kenar ve yuvarlak köşe; kartlar arasında boşluk.
 * Satırlar boşsa (örn. hedef tanımlı değilse) hiçbir şey çizilmez.
 */
function sectionCard(rows: string[]): string {
  const inner = rows.filter(Boolean).join('');
  if (!inner) return '';
  const shadow = PANEL ? ';box-shadow:0 1px 2px rgba(16,24,40,.04),0 1px 3px rgba(16,24,40,.05)' : '';
  return `<tr><td style="padding-top:16px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.card}" style="border-collapse:separate;background:${C.card};border:1px solid ${C.rule};border-radius:18px${shadow}">
      <tr><td class="card" style="padding:24px 24px 20px">${table(inner)}</td></tr>
    </table>
  </td></tr>`;
}

/** Durum rengi: hedef tuttu yeşil, yarısını geçti amber, altında kırmızı (fg yazı, bg rozet zemini, fill çubuk/halka) */
const scoreTone = (met: boolean, ratioPct: number): { fg: string; bg: string; fill: string } =>
  met
    ? { fg: C.green, bg: C.greenSoft, fill: C.greenFill }
    : ratioPct >= 50
      ? { fg: C.amber, bg: C.amberSoft, fill: C.amberFill }
      : { fg: C.red, bg: C.redSoft, fill: C.redFill };

/**
 * Hedef halkası: ortada oran. Panelde halka gerçek oranda dolar (conic-gradient); e-posta istemcileri bunu
 * göstermediği için e-postada durum renginde tam çerçeve çizilir.
 */
function ring(pct: number, color: string, size = 56): string {
  const label = `<span style="font:700 ${size >= 56 ? 14 : 12}px/1 ${FONT};color:${C.ink};letter-spacing:-.02em">%${n(pct)}</span>`;
  if (!PANEL) {
    const inner = size - 10;
    return `<div style="width:${inner}px;height:${inner}px;border-radius:50%;border:5px solid ${color};text-align:center;line-height:${inner}px">${label}</div>`;
  }
  const fill = Math.max(0, Math.min(100, pct));
  const hole = size - 12;
  return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:conic-gradient(${color} ${fill}%,${C.track} 0);position:relative">
    <div style="position:absolute;top:6px;left:6px;width:${hole}px;height:${hole}px;border-radius:50%;background:${C.card};display:flex;align-items:center;justify-content:center">${label}</div>
  </div>`;
}

/** Ad baş harfleri rozeti: "Onur Yılmaz" → "OY"; atanmamış satır için soluk tire */
function avatar(name: string, muted = false): string {
  const initials = muted
    ? '–'
    : name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w.charAt(0).toLocaleUpperCase('tr-TR'))
        .join('');
  return `<span class="av" style="display:inline-block;width:30px;height:30px;border-radius:50%;background:${muted ? C.slateSoft : C.accentSoft};color:${muted ? C.faint : C.accent};font:700 12px/30px ${FONT};text-align:center;vertical-align:middle;margin-right:10px">${esc(initials)}</span>`;
}

/** Boş liste: yumuşak zeminli kısa bir not */
const emptyLine = (text: string): string =>
  `<tr><td style="padding:6px 0 2px"><div style="padding:14px 16px;border-radius:10px;background:${C.slateSoft};font:400 14px/1.5 ${FONT};color:${C.muted}">${text}</div></td></tr>`;

const noteLine = (html: string): string =>
  `<tr><td style="padding:6px 0 10px;font:400 13px/1.55 ${FONT};color:${C.muted}">${html}</td></tr>`;

function chip(text: string, fg: string, bg: string): string {
  return `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${bg};color:${fg};font:600 13px/1.3 ${FONT};white-space:nowrap">${esc(text)}</span>`;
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

/** Özet kartı: üstte renkli nokta ve ne olduğu, ortada büyük sayı, altta açıklama ve değişim rozeti */
function kpiTile(value: string, label: string, hint: string, color: string, change = '', dot = color): string {
  // Zemin hücrenin kendisinde: aynı satırdaki kartlar eşit boyda olur
  return `<td class="kpi" width="25%" valign="top" bgcolor="${C.slateSoft}" style="padding:16px 16px 14px;border-radius:14px;background:${C.slateSoft}">
    <div style="font:600 12px/1.3 ${FONT};color:${C.muted};white-space:nowrap"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${dot};margin-right:7px;vertical-align:1px"></span>${label}</div>
    <div style="font:700 34px/1.05 ${FONT};color:${color};letter-spacing:-.03em;padding-top:12px;font-variant-numeric:tabular-nums">${value}</div>
    <div style="font:400 12px/1.4 ${FONT};color:${C.muted};padding-top:6px">${hint}</div>
    ${change}
  </td>`;
}

/**
 * Dar ekran kuralları (scope: e-postada boş, panelde ".tr-rapor "): özet kartları ikişer ikişer dizilir,
 * şeffaf kenar kartlar arasında boşluk bırakır.
 */
const mobileCss = (scope: string): string => `@media (max-width: 540px) {
  ${scope}.card { padding:18px 14px 16px !important; }
  ${scope}.av { display:none !important; }
  ${scope}.hero { padding:22px 20px !important; }
  ${scope}.kpi { display:inline-block !important; width:50% !important; box-sizing:border-box !important; vertical-align:top; border:5px solid transparent !important; background-clip:padding-box !important; }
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
  const pill = (text: string, fg: string, bg: string, weight = 600): string =>
    `<div style="padding-top:10px"><span style="display:inline-block;padding:3px 9px;border-radius:999px;background:${bg};font:${weight} 12px/1.3 ${FONT};color:${fg};white-space:nowrap">${text}</span></div>`;
  if (d === 0) return pill('= değişmedi', C.faint, C.card, 500);
  const up = d > 0;
  const tone = good === 'none' ? { fg: C.muted, bg: C.card } : (good === 'up') === up ? { fg: C.green, bg: C.greenSoft } : { fg: C.red, bg: C.redSoft };
  return pill(`${up ? '▲' : '▼'} ${n(Math.abs(d))}${unit}`, tone.fg, tone.bg);
}

/**
 * Hem HTML hem düz metinde kullanılan cümleler. Vurgulanacak kısım « » arasına yazılır:
 * HTML'de kalın, düz metinde işaretsiz gösterilir.
 */
const B = (s: string): string => `«${s}»`;
const asHtml = (s: string): string => esc(s).replace(/«([^»]*)»/g, `<strong style="color:${C.ink}">$1</strong>`);
const asText = (s: string): string => s.replace(/[«»]/g, '');

// ---------- bölümler ----------

/** Raporun bölümleri, rapordaki sırasıyla: numaralar ve düz metin başlıkları buradan gelir. */
const SECTIONS = {
  summary: { id: 'ozet', title: 'Özet' },
  writers: { id: 'hedefler', title: 'Yazar hedefleri' },
  stages: { id: 'asamalar', title: 'Makaleler nerede?' },
  people: { id: 'kisiler', title: 'Kişiler' },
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
  const ch = (cur: number, before: number | undefined, good: 'up' | 'down' | 'none'): string =>
    prev && before !== undefined ? changeBadge(cur, before, good) : '';
  const advanced = t.advanced ?? 0;
  const returned = t.returned ?? 0;
  const tiles = [
    kpiTile(n(t.completed), 'Yayına alındı', 'Canlı yayına giren makale', t.completed ? C.green : C.ink, ch(t.completed, prev?.completed, 'up'), C.green),
    kpiTile(n(advanced), 'İlerledi', 'Sonraki aşamaya geçen makale', C.ink, ch(advanced, prev?.advanced, 'up'), C.accent),
    kpiTile(n(returned), 'Geri gönderildi', 'Önceki aşamaya dönen makale', C.ink, ch(returned, prev?.returned, 'none'), C.red),
    kpiTile(n(t.stale), 'Uzun süredir bekliyor', cap(staleText(stats[0])), t.stale ? C.amber : C.ink, ch(t.stale, prev?.stale, 'down'), C.amber),
  ].join('');
  const multi = stats.length > 1;
  const points = stats.flatMap((s) => highlights(s, when).map((h) => (multi ? `${B(s.board.name)}: ${h}` : h)));
  const total = t.active + t.done;
  const rows = [
    sectionHead(1, SECTIONS.summary.id, SECTIONS.summary.title, `${cap(when)} neler oldu, makaleler genel olarak ne durumda?`, brand),
    `<tr><td style="padding-top:4px">${table(`<tr>${tiles}</tr>`, 'border-collapse:separate;border-spacing:10px 0')}</td></tr>`,
    prev ? noteLine(`Oklar ${compareLabel(days)} değişimi gösterir.`) : '',
    // Yayındaki pay: solda ne olduğu, sağda büyük yüzde; altında kalın çubuk
    `<tr><td style="padding:22px 0 0">
      ${table(`<tr>
        <td valign="bottom" style="font:600 15px/1.4 ${FONT};color:${C.ink}">Yayında<div style="font:400 13px/1.5 ${FONT};color:${C.muted}"><strong style="color:${C.ink}">${n(t.done)}</strong> / ${n(total)} makale canlı yayında</div></td>
        <td align="right" valign="bottom" style="font:700 26px/1 ${FONT};color:${C.green};letter-spacing:-.02em;white-space:nowrap">%${t.progressPct}</td>
      </tr>`)}
      <div style="padding-top:10px">${bar(t.done, total, C.greenFill, 12)}</div>
    </td></tr>`,
  ];
  if (points.length) {
    // Öne çıkanlar: vurgu renginin yumuşak tonunda kutu
    rows.push(`<tr><td style="padding-top:22px">
      <div style="padding:16px 18px 12px;border-radius:14px;background:${C.accentSoft}">
        <div style="font:700 14px/1.4 ${FONT};color:${C.accent};padding-bottom:6px;letter-spacing:.01em">✦ Öne çıkanlar</div>
        ${points.map((p) => `<div style="font:400 14px/1.55 ${FONT};color:${C.ink};padding:4px 0 4px 16px;text-indent:-16px">•&nbsp;&nbsp;${asHtml(p)}</div>`).join('')}
      </div>
    </td></tr>`);
  }
  return rows.join('');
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
    // Üst satır: kaç yazar, kaçı hedefini tuttu, ortalama puan
    const met = w.writers.filter((x) => x.met).length;
    const avgScore = Math.round(w.writers.reduce((a, x) => a + x.score, 0) / w.writers.length);
    // Kutular arasındaki boşluk ayrı hücreyle: kenarlar kartın diğer içeriğiyle hizalı kalır (dar ekranda da üçü yan yana)
    const stat = (value: string, label: string, color: string): string =>
      `<td width="32%" valign="top" bgcolor="${C.slateSoft}" style="padding:12px 14px;border-radius:12px;background:${C.slateSoft}">
        <div style="font:700 22px/1.1 ${FONT};color:${color};letter-spacing:-.02em;font-variant-numeric:tabular-nums;white-space:nowrap">${value}</div>
        <div style="font:500 12px/1.4 ${FONT};color:${C.muted};padding-top:4px">${label}</div>
      </td>`;
    const gap = '<td width="2%" style="font-size:0;line-height:0">&nbsp;</td>';
    rows.push(`<tr><td style="padding:0 0 8px">${table(
      `<tr>${stat(n(w.writers.length), 'yazar', C.ink)}${gap}${stat(`${n(met)} / ${n(w.writers.length)}`, 'hedefini tuttu', met ? C.green : C.ink)}${gap}${stat(n(avgScore), 'ortalama puan', C.accent)}</tr>`,
      'border-collapse:separate',
    )}</td></tr>`);

    // Her yazar: solda hedef halkası, ortada ad, durum ve hedefe doğru çubuk, sağda puan; altında sayılan makaleler
    for (const x of w.writers) {
      const tone = scoreTone(x.met, x.ratioPct);
      const facts = [`<strong style="color:${C.ink}">${n(x.delivered)} / ${n(x.target)}</strong> makale`, x.returned ? `<span style="color:${C.red}">${n(x.returned)} geri gönderildi (−${n(x.returned * w.returnPenalty)})</span>` : ''].filter(Boolean);
      const detail = [
        x.delivered ? `Biten: ${cardNames(x.deliveredCards, limits.completed || 3)}` : '',
        x.returned ? `<span style="color:${C.red}">Geri gönderilen: ${cardNames(x.returnedCards, 3)}</span>` : '',
      ].filter(Boolean);
      rows.push(`<tr><td style="padding:16px 0 14px;border-top:1px solid ${C.rule}">
        ${table(`<tr>
          <td width="68" valign="middle">${ring(x.ratioPct, tone.fill)}</td>
          <td valign="middle" style="padding-right:12px">
            <div style="font:600 16px/1.35 ${FONT};color:${C.ink}">${esc(x.name)} &nbsp;${chip(x.met ? 'Hedef tuttu' : `%${n(x.ratioPct)}`, tone.fg, tone.bg)}</div>
            <div style="padding-top:8px">${bar(x.delivered, x.target, tone.fill, 8)}</div>
            <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:6px">${facts.join(' &nbsp;·&nbsp; ')}</div>
          </td>
          <td width="64" align="right" valign="middle" style="white-space:nowrap">
            <div style="font:700 28px/1 ${FONT};color:${tone.fg};letter-spacing:-.03em;font-variant-numeric:tabular-nums">${n(x.score)}</div>
            <div style="font:500 12px/1.4 ${FONT};color:${C.muted};padding-top:4px">puan</div>
          </td>
        </tr>`)}
        ${detail.length ? `<div style="font:400 13px/1.55 ${FONT};color:${C.muted};padding:10px 0 0 68px">${detail.join('<br>')}</div>` : ''}
      </td></tr>`);
    }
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

/**
 * Bölüm 2 ("Makaleler nerede?"): ilerlemesinde sorun olan makaleler (kullanıcı isteği; bütün makaleler değil).
 * Üstte kısa özet ve nerede takıldıklarının grafiği; altında projelere göre her makale: neden dikkat istediği,
 * şu anki aşaması ve bugüne kadar hangi aşamada (dolayısıyla kimde) ne kadar kaldığını gösteren zaman çubuğu.
 * Renk aşamanın hattaki yerini (hazırlık, yazım, revize, onay ve yayın) izler.
 */
function stagesSection(ctx: Ctx): string[] {
  const { brand, nums } = ctx;
  return [
    sectionHead(nums.stages, SECTIONS.stages.id, SECTIONS.stages.title, 'İlerlemesinde sorun olan makaleler: nerede takıldılar, kimde ne kadar kaldılar', brand),
    ...projectArticles(ctx),
  ];
}

export interface ProjectGroup {
  name: string;
  color: string | null;
  cards: CardRef[];
  /** Etiketsiz makaleler ("Serisiz"): her zaman sonda */
  none: boolean;
}

/** Yazar atanmış, henüz yayına girmemiş bütün makaleler (bölümün özetindeki "N makaleden" sayısı) */
export function listedArticles(s: BoardStats): CardRef[] {
  return (s.articles ?? []).filter((c) => (c.writers?.length ?? 0) > 0);
}

/**
 * Bekleme sayacını başlatan son hareket. Aşama değişikliği: "Son hareket 8 Eyl 2026: Transkript → Makaleye Başlananlar";
 * geri dönüşse "(geri döndü)", bu aşamada oluşturulduysa "bu aşamada açıldı". Yazar aşamaya girişten sonra atandıysa:
 * "Son hareket 22 Kas 2026: Eren Aksu atandı (aşamaya giriş 3 Kas 2026)". Bilinmiyorsa (geçmişten eski) boş.
 */
function lastMoveText(s: BoardStats, c: CardRef, d: { dayYear: (iso: string) => string }): string {
  if (c.assignedAt) return `Son hareket ${d.dayYear(c.assignedAt)}: ${c.assignedTo ?? 'yazar'} atandı${c.stageSince ? ` (aşamaya giriş ${d.dayYear(c.stageSince)})` : ''}`;
  if (!c.stageSince) return '';
  const when = `Son hareket ${d.dayYear(c.stageSince)}`;
  if (!c.stageFrom) return `${when}: bu aşamada açıldı`;
  const pos = (name: string): number => s.stages.findIndex((x) => x.name === name);
  const back = pos(c.stageFrom) > pos(c.listName) && pos(c.listName) >= 0;
  return `${when}: ${shortStage(c.stageFrom)} → ${shortStage(c.listName)}${back ? ' (geri döndü)' : ''}`;
}

/**
 * Bekleme etiketi: "20 gündür Makaleye Başlananlar aşamasında"; sayaç yazarın atanmasından başlıyorsa
 * "Eren Aksu atanalı 15 gün, hâlâ Makaleye Başlananlar aşamasında".
 */
function waitText(c: CardRef): string {
  const days = daysText(c.daysInStage ?? 0, c.daysInStageAtLeast);
  const stage = shortStage(c.listName);
  return c.assignedAt ? `${c.assignedTo ?? 'Yazar'} atanalı ${days}, hâlâ ${stage} aşamasında` : `${days}dür ${stage} aşamasında`;
}

/**
 * İzlenen aşamalar ve gün sınırları (kullanıcı kararı: Makaleye Başlananlar 14; İç Onay, İstanbul Onay, Yayına Hazır ve Yayın Öncesi
 * SEO 30 gün; WATCH_STAGES). Eski arşiv kaydında yok: yazım listeleri, bekleme sınırıyla (STALE_DAYS).
 */
export function watchLimits(s: BoardStats): { name: string; days: number }[] {
  if (s.watchStages) return s.watchStages;
  // Yazım listesi ayrılmamış panoda (writerListNames boş) yayın ve revize dışındaki bütün aşamalar yazım sayılır
  const writer = s.writerListNames?.length ? s.writerListNames : s.stages.filter((x) => !x.done && !(s.reviseListNames ?? []).includes(x.name)).map((x) => x.name);
  return writer.map((name) => ({ name, days: s.staleDays }));
}

/**
 * "Uzun süredir bekleyen"in tanımı (Özet ve Kişiler): izlenen aşamada sınırı aşmış; eski kayıtta (izlenen aşama yok)
 * her aşamada bekleme sınırı kadar ya da daha uzun süredir aynı aşamada.
 */
const staleText = (s: BoardStats | undefined): string =>
  s?.watchStages ? 'izlenen aşamada sınırı aşmış' : `${n(s?.staleDays ?? 14)}+ gündür aynı aşamada`;

/** Makale izlenen bir aşamada, o aşamanın sınırı kadar ya da daha uzun süredir hareketsiz mi (yazar sonradan atandıysa atanalı) */
const isWaiting = (s: BoardStats, c: CardRef): boolean => {
  const limit = watchLimits(s).find((w) => w.name === c.listName)?.days;
  return limit !== undefined && (c.daysInStage ?? 0) >= limit;
};

/** İzlenen aşamalar ve sınırları yazıyla: "Makaleye Başlananlar 14 gün · İç Onay 30 gün" */
const watchRules = (s: BoardStats): string => watchLimits(s).map((w) => `${shortStage(w.name)} ${n(w.days)} gün`).join(' · ');

/**
 * Bölümde gösterilen makaleler (kullanıcı kararı): yazar atanmış ve izlenen bir aşamada (Makaleye Başlananlar, İç Onay,
 * İstanbul Onay, Yayına Hazır, Yayın Öncesi SEO) o aşamanın sınırı kadar ya da daha uzun süredir hareketsiz olanlar; diğer
 * aşamalardakiler ve yalnızca geri gönderilmiş olanlar girmez. En uzun bekleyen önce.
 */
export function problemArticles(s: BoardStats): CardRef[] {
  return listedArticles(s)
    .filter((c) => isWaiting(s, c))
    .sort((a, b) => (b.daysInStage ?? 0) - (a.daysInStage ?? 0) || (b.sentBack ?? 0) - (a.sentBack ?? 0) || a.name.localeCompare(b.name, 'tr', { numeric: true }));
}

/**
 * Sorunlu makaleler (problemArticles, en uzun bekleyen önce) projeye (seri etiketine) göre; aynı adlı etiketler tek proje.
 * En kalabalık proje önce.
 * Yayındaki makaleler ve sayıları bu listede gösterilmez (kullanıcı isteği; seri başına yayındaki pay Seriler bölümünde).
 */
export function projectGroups(s: BoardStats): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const c of problemArticles(s)) {
    for (const l of c.labels.length ? c.labels : [null]) {
      const key = l ? l.name : NO_LABEL;
      let g = map.get(key);
      if (!g) map.set(key, (g = { name: l ? l.name : 'Serisiz', color: l?.color ?? null, cards: [], none: !l }));
      g.cards.push(c);
    }
  }
  return [...map.values()].sort((a, b) => Number(a.none) - Number(b.none) || b.cards.length - a.cards.length || a.name.localeCompare(b.name, 'tr'));
}

/** Aşama türleri grafik anahtarındaki sırasıyla. Renk aşama türünü izler (dataviz doğrulayıcısından geçen üç seri rengi + nötr gri). */
const PHASES: readonly StagePhase[] = ['prep', 'writer', 'revise', 'review'];
const PHASE_LABEL: Record<StagePhase, string> = { prep: 'Hazırlık', writer: 'Yazım', revise: 'Revize', review: 'Onay ve yayın hazırlığı' };
const phaseColor = (p: StagePhase): string => ({ prep: C.seriesOther, writer: C.series1, revise: C.series2, review: C.series3 })[p];

/**
 * Aşama adından türü. Önce analizin kaydettiği tür; yoksa (eski arşiv kaydı) panodaki liste sırasından:
 * yazım listelerinden öncekiler hazırlık, sonrakiler onay. Bilinmeyen aşama onay sayılır.
 */
export function stagePhases(s: BoardStats): (name: string) => StagePhase {
  const map = new Map<string, StagePhase>();
  for (const c of s.articles ?? []) for (const st of c.times?.stages ?? []) if (st.phase) map.set(st.name, st.phase);
  const writer = new Set(s.writerListNames ?? []);
  const revise = new Set(s.reviseListNames ?? []);
  const first = s.stages.findIndex((x) => writer.has(x.name));
  s.stages.forEach((x, i) => {
    if (x.done || map.has(x.name)) return;
    map.set(x.name, revise.has(x.name) ? 'revise' : !writer.size || writer.has(x.name) ? 'writer' : first >= 0 && i < first ? 'prep' : 'review');
  });
  return (name) => map.get(name) ?? 'review';
}

/** Kısa aşama adı: emojiler ve baştaki "Makale" atılır ("Makale İç Onay🤲🚿" → "İç Onay") */
export function shortStage(name: string): string {
  const out = name.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim().replace(/^Makale (?=\S)/u, '');
  return out || name;
}

/** Grafik anahtarındaki renkli nokta; e-postada boyut sınırı için kısa biçim (renkli nokta karakteri) */
const dot = (color: string): string =>
  PANEL
    ? `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:6px;vertical-align:1px"></span>`
    : `<span style="color:${color}">●</span> `;
/** Üzerine gelince açılan açıklama: yalnızca panelde (e-posta istemcilerinde işe yaramaz, boyut kaplar) */
const hint = (text: string): string => (PANEL ? ` title="${text}"` : '');

/** İzlenen aşamalar hat sırasıyla, sınırlarıyla ve her birinde takılan makale sayısı (boş olanlar da) */
function watchCounts(s: BoardStats, cards: CardRef[]): { name: string; label: string; count: number }[] {
  return watchLimits(s).map((w) => ({
    name: w.name,
    label: `${shortStage(w.name)} · ${n(w.days)}+ gün`,
    count: cards.filter((c) => c.listName === w.name).length,
  }));
}

/**
 * Aşamalara göre dağılım: her aşama bir satır, çubuk o aşamadaki makale sayısı. Çubuklar soldaki eksen
 * çizgisinden büyür (eksende köşesiz, uçta 4 piksel yuvarlak); boş aşama çubuksuz ve soluk.
 */
function stageChart(rows: { name: string; label: string; count: number }[], phaseOf: (name: string) => StagePhase): string {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return table(
    rows
      .map(({ name, label: text, count }) => {
        const label = esc(text);
        const fill = count
          ? `<div${hint(`${label}: ${n(count)} makale`)} style="width:${Math.max(Math.round((count / max) * 100), 2)}%;height:12px;border-radius:0 4px 4px 0;background:${phaseColor(phaseOf(name))}"></div>`
          : '<div style="height:12px"></div>';
        const ink = count ? C.ink : C.faint;
        return `<tr><td width="42%" style="padding:5px 10px 5px 0;font:400 13px/1.35 ${FONT};color:${ink};overflow-wrap:anywhere">${label}</td><td style="padding:5px 0;border-left:1px solid ${C.rule}">${fill}</td><td width="28" align="right" style="padding:5px 0 5px 8px;font:600 13px/1.35 ${FONT};color:${ink};font-variant-numeric:tabular-nums">${count ? n(count) : '–'}</td></tr>`;
      })
      .join(''),
  );
}

/** Makalenin bugüne kadar aşama aşama süreleri (hat sırasıyla); yazım aşamasında yazar başına süre de */
function stageParts(c: CardRef, phaseOf: (name: string) => StagePhase): { name: string; days: number; atLeast: boolean; phase: StagePhase; who: string }[] {
  let whoShown = false;
  return (c.times?.stages ?? [])
    .filter((st) => st.days > 0 || st.atLeast)
    .map((st) => {
      const phase = st.phase ?? phaseOf(st.name);
      let who = '';
      if (phase === 'writer' && !whoShown && c.writerTimes?.length) {
        whoShown = true;
        who = c.writerTimes.map((w) => `${w.name} ${durationText(w.days)}`).join(', ');
      }
      return { name: shortStage(st.name), days: st.days, atLeast: !!st.atLeast, phase, who };
    });
}

/** Hatta geçen toplam süre: "39 gün"; geçmişten eskiyse "90+ gün"; süre bilgisi yoksa "–" */
function totalText(parts: { days: number; atLeast: boolean }[]): string {
  return parts.length ? durationText(parts.reduce((a, p) => a + p.days, 0), parts.some((p) => p.atLeast)) : '–';
}

/**
 * Zaman çubuğu: hat sırasıyla her aşamada geçen süre, ince parçalı çubuk (8 piksel, yuvarlak uçlar, parçalar
 * arasında zemin renginde 2 piksel boşluk). Çok kısa aşamalar da görünsün diye her parça en az %2.
 */
function timeline(parts: { name: string; days: number; atLeast: boolean; phase: StagePhase }[], gap: string): string {
  const total = parts.reduce((a, p) => a + p.days, 0);
  if (!parts.length || total <= 0) return '';
  const raw = parts.map((p) => Math.max((p.days / total) * 100, 2));
  const sum = raw.reduce((a, b) => a + b, 0);
  const last = parts.length - 1;
  const cells = parts
    .map((p, i) => {
      const color = phaseColor(p.phase);
      const r = !last ? '4px' : i === 0 ? '4px 0 0 4px' : i === last ? '0 4px 4px 0' : '';
      return `<td width="${Math.round((raw[i]! / sum) * 1000) / 10}%" ${hint(`${esc(p.name)}: ${durationText(p.days, p.atLeast)}`)} bgcolor="${color}" style="height:8px;font-size:0;line-height:0${PANEL ? `;background:${color}` : ''}${r ? `;border-radius:${r}` : ''}${i ? `;border-left:2px solid ${gap}` : ''}">&nbsp;</td>`;
    })
    .join('');
  return table(`<tr>${cells}</tr>`, 'table-layout:fixed');
}

/**
 * Makale kartı: ad ve hatta geçen toplam süre; neden dikkat istediği (uzun süredir aynı aşamada, geri gönderildi);
 * yazarı; zaman çubuğu ve altında aşama aşama süreler (çubuğun anahtarı ve tablo görünümü: süreler yazıyla da okunur).
 */
function articleCard(c: CardRef, phaseOf: (name: string) => StagePhase, waiting: boolean, lastMove: string): string {
  const url = safeUrl(c.url);
  const name = url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(c.name)}</a>` : esc(c.name);
  const parts = stageParts(c, phaseOf);
  const now = `<span style="display:inline-block;padding:1px 9px;border-radius:999px;background:${C.card};color:${C.ink};font-weight:600">${dot(phaseColor(phaseOf(c.listName)))}${esc(shortStage(c.listName))}</span>`;
  const flag = (text: string, fg: string, bg: string): string =>
    `<span style="display:inline-block;margin:0 6px 4px 0;padding:2px 9px;border-radius:8px;background:${bg};color:${fg};font-weight:600">${text}</span>`;
  const flags = [
    waiting ? flag(esc(waitText(c)), C.amber, C.amberSoft) : '',
    c.sentBack ? flag(`↩ ${n(c.sentBack)} kez geri gönderildi`, C.red, C.redSoft) : '',
  ].join('');
  // Bekleme etiketi aşamayı zaten söyler; yalnızca geri gönderilenlerde şu anki aşama ayrıca yazılır
  const meta = [waiting ? '' : `Şu an ${now}`, `Yazar: ${esc((c.writers ?? []).join(', '))}`].filter(Boolean).join(' &nbsp;·&nbsp; ');
  const legend = parts
    .map((p) => `<span style="display:inline-block;margin-right:12px">${dot(phaseColor(p.phase))}${esc(p.name)} <b style="color:${C.ink}">${durationText(p.days, p.atLeast)}</b>${p.who ? ` (${esc(p.who)})` : ''}</span>`)
    .join('');
  const line = timeline(parts, C.slateSoft);
  return `<tr><td style="padding:0 0 8px"><div style="padding:12px 14px;border-radius:12px;background:${C.slateSoft};font:400 12px/1.5 ${FONT};color:${C.muted}">${table(
    `<tr><td style="font-size:15px;font-weight:600;line-height:1.4;color:${C.ink};padding-right:10px;overflow-wrap:anywhere">${name}</td><td align="right" valign="top" style="white-space:nowrap;font-size:11px;line-height:1.3"><b style="font-size:15px;color:${C.ink}">${totalText(parts)}</b><br>toplam</td></tr>`,
  )}<div style="padding-top:8px;font-size:13px">${flags}</div><div style="padding-top:2px;font-size:13px">${meta}</div>${lastMove ? `<div style="padding-top:2px">${esc(lastMove)}</div>` : ''}${line ? `<div style="padding-top:10px">${line}</div><div style="padding-top:8px">${legend}</div>` : ''}</div></td></tr>`;
}

/**
 * "Makaleler nerede?" bölümünün içi: özet sayılar, renk anahtarı, sorunlu makalelerin aşamalara göre dağılımı ve
 * projelere göre makale kartları (her zaman açık, en uzun bekleyen önce). E-posta boyut sınırı aşılırsa proje
 * başına en uzun bekleyenler kalır, kalanı için pano bağlantısı verilir.
 */
function projectArticles({ s, brand, d, limits }: Ctx): string[] {
  if (!s.articles) return [emptyLine('Bu rapor kaydında makale listesi yok.')]; // eski arşiv kaydı
  const all = listedArticles(s);
  if (!all.length) return [emptyLine('Yazar atanmış, yayına girmemiş makale yok.')];
  const cards = problemArticles(s);
  if (!cards.length) {
    return [emptyLine(`Şu an takılan makale yok: yazar atanmış ${n(all.length)} makalenin hiçbiri izlenen aşamalarda sınırı doldurmadı (${esc(watchRules(s))}).`)];
  }
  const phaseOf = stagePhases(s);
  const stats = table(
    `<tr><td valign="top" bgcolor="${C.slateSoft}" style="padding:10px 12px;border-radius:12px;background:${C.slateSoft}"><div style="font:400 12px/1.35 ${FONT};color:${C.muted}">Dikkat isteyen (yazar atanmış ${n(all.length)} makaleden)</div><div style="font:700 24px/1.2 ${FONT};color:${C.ink};padding-top:4px">${n(cards.length)}</div></td></tr>`,
  );
  const counts = watchCounts(s, cards);
  const used = new Set<StagePhase>([
    ...counts.filter((r) => r.count).map((r) => phaseOf(r.name)),
    ...cards.flatMap((c) => stageParts(c, phaseOf).map((p) => p.phase)),
  ]);
  const legend = PHASES.filter((p) => used.has(p))
    .map((p) => `<span style="display:inline-block;margin:0 14px 4px 0;white-space:nowrap">${dot(phaseColor(p))}${PHASE_LABEL[p]}</span>`)
    .join('');
  const subTitle = (text: string): string => `<tr><td style="padding:14px 0 6px;font:700 15px/1.4 ${FONT};color:${C.ink}">${text}</td></tr>`;
  let cut = false;
  const groups = projectGroups(s).map((g) => {
    const back = g.cards.filter((c) => c.sentBack).length;
    const sub = [`${n(g.cards.length)} makale`, back ? `<span style="color:${C.red}">${n(back)} geri gönderildi</span>` : '']
      .filter(Boolean)
      .join(' &nbsp;·&nbsp; ');
    // Yer kısıtlıysa (e-posta) en uzun bekleyenler kalır: kartlar zaten bu sırada
    const shown = g.cards.slice(0, limits.articles);
    if (shown.length < g.cards.length) cut = true;
    const head = table(
      `<tr><td style="font:700 15px/1.4 ${FONT};color:${C.ink};padding-right:12px">${swatch(g.none ? C.faint : labelHex(g.color))}${esc(g.name)}</td><td align="right" style="font:400 13px/1.4 ${FONT};color:${C.muted};white-space:nowrap">${sub}</td></tr>`,
    );
    return `<tr><td style="padding:14px 0 8px">${head}</td></tr><tr><td>${table(shown.map((c) => articleCard(c, phaseOf, isWaiting(s, c), lastMoveText(s, c, d))).join('') + moreLine(g.cards.length - shown.length, s.board.url, brand))}</td></tr>`;
  });
  return [
    noteLine(
      `Yazar atanmış makalelerden izlenen aşamalarda sınır kadar ya da daha uzun süredir hareket görmeyenler (${esc(watchRules(s))}; yazar sonradan atandıysa atandığından beri). Diğer aşamalardakiler gösterilmez. En uzun bekleyen önce.`,
    ),
    `<tr><td style="padding:0 0 6px">${stats}</td></tr>`,
    subTitle('Nerede takılıyorlar?'),
    `<tr><td style="padding:0 0 4px;font:400 12px/1.5 ${FONT};color:${C.muted}">${legend}</td></tr>`,
    `<tr><td style="padding:0 0 8px">${stageChart(counts, phaseOf)}</td></tr>`,
    subTitle('Makale makale: neden dikkat istiyor, kimde ne kadar kaldı'),
    cut ? noteLine('E-postada yer sınırı nedeniyle her projenin en uzun bekleyen makaleleri; tamamı panelde.') : '',
    `<tr><td>${table(groups.join(''))}</td></tr>`,
    noteLine(
      'Bekleme: makalenin şu anki aşamasına girdiğinden bu yana geçen süre; teslimden önce (hazırlık, yazım, revize) yazar karta sonradan atandıysa atandığından bu yana. Toplam: kart açıldığından bu yana hatta geçen süre (okunan geçmişten eskiyse "90+ gün" gibi alt sınır). Çubuk ve altındaki süreler makalenin her aşamada geçirdiği süredir; yazım aşamasındaki parantez, yazar karta atanmışken geçen kısımdır. Geri gönderilme: teslimden sonra onaydan revizeye ya da revizeden yazım listesine dönüş; ilk teslim sayılmaz.',
    ),
  ].filter(Boolean);
}

/**
 * Kişiler: her kişi bir kartta; üzerindeki makaleler ve dönemde ilerleyen/yayınlanan sayıları yatay çubuklarla.
 * Bütün çubuklar ortak ölçekte (makale sayısı; kişiler ve satırlar karşılaştırılabilir) ve soldaki eksenden büyür.
 * "Üzerinde" çubuğunun turuncu ucu, izlenen aşamada sınırı aşmış (uzun süredir bekleyen) makalelerdir. Renkler 2. bölümle aynı doğrulanmış
 * seri renkleri; her satırın adı yazılı, değerler sayıyla da okunur (düz metin sürümünde tablo).
 */
function peopleSection({ s, brand, limits, when, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.people, SECTIONS.people.id, SECTIONS.people.title, `Kimin üzerinde kaç makale var, ${when} ne kadarı ilerledi`, brand)];
  if (!s.members.length) return [...rows, emptyLine(s.writersOnly ? 'Seçilen yazarlara atanmış makale yok.' : 'Kimseye atanmış makale yok.')];
  type Member = BoardStats['members'][number];
  // En çok makalesi olanlar; "Atanmamış" her zaman sonda
  const named = s.members.filter((m) => m.id !== UNASSIGNED);
  const shown = [...named.slice(0, limits.tableRows), ...s.members.filter((m) => m.id === UNASSIGNED)];
  const max = Math.max(1, ...shown.flatMap((m) => [m.active, m.advanced, m.completed, s.usesDue ? m.overdue : 0]));
  const waiting = staleText(s);
  /** Ortak ölçekte yatay çubuk: parçalar soldan sağa, aralarında kart zemininde 2 piksel boşluk, uçta 4 piksel yuvarlak */
  const hbar = (parts: { value: number; color: string; label: string }[]): string => {
    const total = parts.reduce((a, p) => a + p.value, 0);
    if (!total) return '<div style="height:10px"></div>';
    const used = parts.filter((p) => p.value > 0);
    const cells = used
      .map((p, i) => {
        const end = i === used.length - 1 ? ';border-radius:0 4px 4px 0' : '';
        return `<td width="${Math.round((p.value / total) * 1000) / 10}%"${hint(`${p.label}: ${n(p.value)}`)} bgcolor="${p.color}" style="height:10px;font-size:0;line-height:0${PANEL ? `;background:${p.color}` : ''}${end}${i ? `;border-left:2px solid ${C.slateSoft}` : ''}">&nbsp;</td>`;
      })
      .join('');
    return `<table role="presentation" width="${Math.max(Math.round((total / max) * 100), 2)}%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed"><tr>${cells}</tr></table>`;
  };
  const metric = (label: string, bar: string, value: number): string =>
    `<tr><td width="78" style="padding:4px 8px 4px 0;font-size:12px;white-space:nowrap">${label}</td><td style="padding:4px 0;border-left:1px solid ${C.rule}">${bar}</td><td width="28" align="right" style="padding:4px 0 4px 8px;font-size:13px;font-weight:600;color:${value ? C.ink : C.faint}">${value ? n(value) : '–'}</td></tr>`;
  const card = (m: Member): string => {
    const none = m.id === UNASSIGNED;
    const metrics = [
      metric(
        'Üzerinde',
        hbar([
          { value: m.active - m.stale, color: C.series1, label: 'Üzerinde, ilerliyor' },
          { value: m.stale, color: C.series2, label: `Üzerinde, ${waiting}` },
        ]),
        m.active,
      ),
      metric('İlerleyen', hbar([{ value: m.advanced, color: C.series1, label: 'İlerleyen' }]), m.advanced),
      metric('Yayınlanan', hbar([{ value: m.completed, color: C.series3, label: 'Yayınlanan' }]), m.completed),
      s.usesDue ? metric('Geciken', hbar([{ value: m.overdue, color: C.redFill, label: 'Teslimi geçen' }]), m.overdue) : '',
    ].join('');
    const stale = m.stale ? `<div style="padding-top:4px">${dot(C.series2)}${n(m.stale)} makale ${waiting}</div>` : '';
    return `<tr><td style="padding:0 0 8px"><div style="padding:12px 14px;border-radius:12px;background:${C.slateSoft};font:400 12px/1.5 ${FONT};color:${C.muted}"><div style="font-size:15px;font-weight:${none ? 400 : 600};line-height:1.4;color:${none ? C.muted : C.ink};overflow-wrap:anywhere">${avatar(m.name, none)}${esc(m.name)}</div><div style="padding-top:8px">${table(metrics)}</div>${stale}</div></td></tr>`;
  };
  const legend = [
    `${dot(C.series1)}Üzerinde ve ilerleyen`,
    `${dot(C.series2)}Bekleyen (${waiting})`,
    `${dot(C.series3)}Yayınlanan`,
  ]
    .map((x) => `<span style="display:inline-block;margin:0 14px 4px 0;white-space:nowrap">${x}</span>`)
    .join('');
  rows.push(
    `<tr><td style="padding:0 0 10px;font:400 12px/1.5 ${FONT};color:${C.muted}">${legend}</td></tr>`,
    `<tr><td>${table(shown.map(card).join('') + moreLine(named.length - shown.filter((m) => m.id !== UNASSIGNED).length, s.board.url, brand, 'kişi', 1))}</td></tr>`,
    noteLine(
      `Üzerinde: kişiye atanmış, henüz yayınlanmamış makale · İlerleyen ve Yayınlanan: ${when} · Bekleyen: ${waiting}. Çubuklar ortak ölçekte. Birden çok kişiye atanmış makale her birinde sayılır.${s.writersOnly ? ' Yalnızca panelde yazar olarak seçilen kişiler gösterilir.' : ''}`,
    ),
  );
  return rows;
}

/** Yayındaki oran (yuvarlanmamış): sıralama için */
const doneRatio = (x: SeriesStat): number => x.done / Math.max(1, x.done + x.active);

/** Seriler yayındaki orana göre, en düşük oran önce (kullanıcı isteği); eşitse büyük seri önce, sonra ada göre */
export const byProgress = (a: SeriesStat, b: SeriesStat): number =>
  doneRatio(a) - doneRatio(b) || b.done + b.active - (a.done + a.active) || a.name.localeCompare(b.name, 'tr');

/**
 * Seriler (etiketler): her serinin yayındaki oranı yatay çubuklarla, en düşük oran önce (kullanıcı isteği).
 * Çubuk serinin bütün makaleleridir (yayında + hatta), dolu kısım yayındaki pay; bütün çubuklar aynı 0–100 ölçeğinde.
 * Tek ölçü olduğu için tek renk (yeşil seri rengi, iz aynı rengin açık tonu); serinin Trello etiket rengi adın
 * yanındaki karede. Sınır aşılırsa en geride kalan seriler kalır; "Serisiz" her zaman sonda.
 */
function seriesSection({ s, brand, limits, when, nums }: Ctx): string[] {
  const rows = [sectionHead(nums.series, SECTIONS.series.id, SECTIONS.series.title, 'Her serinin (Trello etiketinin) makalelerinin yüzde kaçı yayında; en düşük oran önce', brand)];
  const named = s.series.filter((x) => x.key !== NO_LABEL);
  if (!named.length) {
    return [...rows, emptyLine(s.series.length ? 'Kartlarda etiket yok; seri dökümü için kartlara seri etiketi ekleyin.' : 'Makale yok.')];
  }
  const shown = [...[...named].sort(byProgress).slice(0, limits.tableRows), ...s.series.filter((x) => x.key === NO_LABEL)];
  const cell = `vertical-align:middle;border-top:1px solid ${C.rule}`;
  const body = shown
    .map((x) => {
      const total = x.done + x.active;
      const sub = [`${n(x.done)} / ${n(total)} yayında`, x.completed ? `<span style="color:${C.green};font-weight:600;white-space:nowrap">${when} +${n(x.completed)}</span>` : '']
        .filter(Boolean)
        .join(' · ');
      return `<tr><td width="46%" style="padding:8px 10px 8px 0;${cell}"><div style="font:600 14px/1.35 ${FONT};color:${C.ink};overflow-wrap:anywhere">${swatch(x.key === NO_LABEL ? C.faint : labelHex(x.color))}${esc(x.name)}</div><div style="font:400 12px/1.4 ${FONT};color:${C.muted};padding-top:2px">${sub}</div></td><td style="padding:8px 0;${cell}"${hint(`${esc(x.name)}: ${n(x.done)} / ${n(total)} yayında`)}>${bar(x.done, total, C.series3, 10, C.series3Track)}</td><td width="44" align="right" style="padding:8px 0 8px 8px;${cell};font:700 14px/1.3 ${FONT};color:${C.ink}">%${x.progressPct}</td></tr>`;
    })
    .join('');
  rows.push(
    `<tr><td>${table(body + moreLine(named.length - Math.min(named.length, limits.tableRows), s.board.url, brand, 'seri', 3))}</td></tr>`,
    noteLine(`Oran: serinin yayındaki makalelerinin bütün makalelerine (yayında + hatta) oranı; çubuğun dolu kısmı yayındakiler. En düşük oran önce, Serisiz en sonda. "${cap(when)} +N": ${when} yayına alınanlar.`),
  );
  return rows;
}

/** Özet dışındaki bölümler (pano başına). Çok panoda her pano kendi başlığıyla, çok sayıda panoda yalnızca özet satırı. */
function boardSection(s: BoardStats, brand: string, d: ReturnType<typeof dates>, multi: boolean, limits: ListLimits, when: string, nums: SectionNums): string {
  const rows: string[] = [];
  const url = safeUrl(s.board.url);
  // Çok panoda her panonun özeti kendi kartında (yalnızca özet kademesinde ayrıntı bağlantısıyla)
  if (multi || limits.sections === 'summary') {
    const head = [`<tr><td>
      <div style="font:700 19px/1.3 ${FONT};color:${C.ink};letter-spacing:-.015em">${
        url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(s.board.name)}</a>` : esc(s.board.name)
      }</div>
      <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding:4px 0 10px">${asHtml(progressText(s.totals))}</div>
      ${bar(s.totals.done, s.totals.active + s.totals.done, C.greenFill, 10)}
      <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:10px">${[
        `${n(s.totals.completed)} yayına alındı`,
        `${n(s.totals.advanced ?? 0)} ilerledi`,
        `${n(s.totals.returned ?? 0)} geri gönderildi`,
        `${n(s.totals.stale)} uzun süredir bekliyor`,
      ].join(' &nbsp;·&nbsp; ')}</div>
    </td></tr>`];
    if (limits.sections === 'summary' && url) {
      head.push(`<tr><td style="padding:10px 0 0;font:600 13px/1.5 ${FONT}"><a href="${esc(url)}" style="color:${brand};text-decoration:none">Ayrıntılar panoda →</a></td></tr>`);
    }
    rows.push(sectionCard(head));
  }
  if (limits.sections === 'summary') return table(rows.join(''));
  const ctx: Ctx = { s, brand, d, limits, when, nums };
  // Her bölüm kendi kartında
  rows.push(
    sectionCard(writersSection(ctx)),
    sectionCard(stagesSection(ctx)),
    sectionCard(peopleSection(ctx)),
    sectionCard(seriesSection(ctx)),
  );
  return table(rows.join(''));
}

// ---------- düz metin sürümü ----------

function textVersion(stats: BoardStats[], meta: RenderMeta, t: Totals, range: string, when: string): string {
  const p = meta.previous;
  const was = (v: number | undefined): string => (p && v !== undefined ? ` (önceki dönem: ${v})` : '');
  const nums = sectionNums(stats.some(hasWriters));
  const head = (k: SectionKey, extra = ''): string => `${nums[k]}. ${SECTIONS[k].title.toLocaleUpperCase('tr-TR')}${extra}`;
  const lines: string[] = [meta.title, `${range} · ${stats.map((s) => s.board.name).join(', ')}`, ''];
  lines.push(
    head('summary'),
    `Yayına alındı: ${t.completed}${was(p?.completed)}`,
    `İlerledi (sonraki aşamaya geçti): ${t.advanced ?? 0}${was(p?.advanced)}`,
    `Geri gönderildi (önceki aşamaya döndü): ${t.returned ?? 0}${was(p?.returned)}`,
    `Uzun süredir bekliyor (${stats[0]?.watchStages ? `izlenen aşamada sınırı aşmış: ${watchRules(stats[0])}` : staleText(stats[0])}): ${t.stale}${was(p?.stale)}`,
    asText(progressText(t)),
  );
  const points = stats.flatMap((s) => highlights(s, when).map((h) => (stats.length > 1 ? `${s.board.name}: ${h}` : h)));
  if (points.length) lines.push('Öne çıkanlar:', ...points.map((h) => `- ${asText(h)}`));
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
    lines.push('', head('stages'));
    const all = listedArticles(s);
    const cards = problemArticles(s);
    if (!all.length) lines.push(s.articles ? 'Yazar atanmış, yayına girmemiş makale yok.' : 'Bu rapor kaydında makale listesi yok.');
    else if (!cards.length) lines.push(`Şu an takılan makale yok (izlenen aşamalar: ${watchRules(s)}).`);
    else {
      const phaseOf = stagePhases(s);
      lines.push(`Dikkat isteyen: ${cards.length} / ${all.length} yazarlı makale (izlenen aşamalar: ${watchRules(s)})`);
      lines.push(`Nerede takılıyorlar: ${watchCounts(s, cards).filter((r) => r.count).map((r) => `${r.label} ${r.count}`).join(', ')}`);
      lines.push('Projeye göre, en uzun bekleyen önce (neden · yazar · toplam süre: aşama aşama süreler):');
      for (const g of projectGroups(s)) {
        lines.push(`${g.name} — ${g.cards.length} makale`);
        for (const c of g.cards) {
          const parts = stageParts(c, phaseOf);
          const steps = parts.map((p) => `${p.name} ${durationText(p.days, p.atLeast)}${p.who ? ` (${p.who})` : ''}`).join(', ');
          const why = [
            isWaiting(s, c) ? waitText(c) : `şu an ${shortStage(c.listName)}`,
            c.sentBack ? `${c.sentBack} kez geri gönderildi` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const moved = lastMoveText(s, c, dates(meta.timezone));
          lines.push(`- ${c.name} — ${why} · ${(c.writers ?? []).join(', ')}${moved ? ` · ${moved.replace(/^Son hareket/, 'son hareket')}` : ''} · toplam ${totalText(parts)}${steps ? `: ${steps}` : ''}${c.url ? ` ${c.url}` : ''}`);
        }
      }
    }
    lines.push(
      '',
      head('people', ' (üzerinde / ilerleyen / yayınlanan / bekleyen)'),
      ...(s.members.length ? s.members.map((m) => `- ${m.name}: ${m.active} / ${m.advanced} / ${m.completed} / ${m.stale}`) : ['Kimseye atanmış makale yok.']),
      '',
      head('series', ' (yayındaki oran, en düşük önce)'),
      ...s.series.filter((x) => x.key !== NO_LABEL).sort(byProgress).map((x) => `- ${x.name}: ${x.done} / ${x.done + x.active} yayında (%${x.progressPct})`),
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

/** E-posta ve panel sürümünün ortak içeriği: konu, bölümler ve (varsa) ayar uyarıları */
function reportParts(stats: BoardStats[], meta: RenderMeta, level: number, brand: string, overrides: Partial<ListLimits> = {}) {
  const limits: ListLimits = { ...LIMIT_LEVELS[Math.min(level, LIMIT_LEVELS.length - 1)]!, ...overrides };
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

  // Bölüm numaraları: yazar hedefleri yalnızca hedef tanımlıysa yer alır
  const nums = sectionNums(stats.some(hasWriters));

  // Yalnızca bir şey ters gittiğinde: ayarlar panoyla eşleşmezse rapor sessizce yanıltmasın
  const warnings = [
    doneNames.length ? '' : 'Uyarı: hiçbir liste "yayında/tamamlandı" olarak eşleşmedi; DONE_LIST_NAMES ("Yayında sayılan listeler") ortam değişkenini kontrol edin.',
    reviseNames.length ? '' : 'Uyarı: revize listesi bulunamadı; revize süresi ayrı tutulmuyor. REVISE_LIST_NAMES ("Revize listeleri") ortam değişkenini kontrol edin.',
  ].filter(Boolean);
  const warningBox = warnings.length
    ? `<div style="margin-top:16px;padding:14px 16px;border-radius:14px;background:${C.amberSoft};font:400 13px/1.55 ${FONT};color:${C.amber}">${warnings.map((w) => `<div>${w}</div>`).join('')}</div>`
    : '';

  const body = `${table(sectionCard([summarySection(stats, t, meta.previous ?? null, days, when, brand)]))}
      ${stats.map((s) => boardSection(s, brand, d, multi, limits, when, nums)).join('')}
      ${warningBox}`;
  // E-postanın en altındaki tek satır: ne zaman oluşturulduğu (ve listeler kısaltıldıysa nedeni)
  const footer = `${esc(d.stamp(meta.generatedAt))} tarihinde Trello verilerinden otomatik oluşturuldu.${
    level > 0 ? ' E-posta boyut sınırı nedeniyle makale listeleri kısaltıldı; tamamı Trello panosunda.' : ''
  }`;

  return { t, when, range, boards, subject, preheader, body, footer };
}

export function renderReport(stats: BoardStats[], meta: RenderMeta, level = 0): RenderedReport {
  const brand = meta.brandColor;
  const onBrand = textOn(brand);
  // Vurgu tonları kurumsal renkten: numaralar, bağlantılar ve "Öne çıkanlar" kutusu
  const previous = { C, FONT, PANEL };
  C = { ...EMAIL_COLORS, accent: brand, accentSoft: tint(brand, 0.9), onAccent: onBrand };
  FONT = EMAIL_FONT;
  PANEL = false;
  try {
    return emailDocument(stats, meta, level, brand, onBrand);
  } finally {
    ({ C, FONT, PANEL } = previous);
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
  ${mobileCss('')}
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page}">${esc(p.preheader)}</div>
${table(`<tr><td align="center" style="padding:24px 12px 32px">
  <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;border-collapse:collapse">
    <tr><td>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${brand}" style="border-collapse:separate;background:${brand};background-image:linear-gradient(135deg,${brand} 0%,${mixHex(brand, '#0B1020', 0.35)} 100%);border-radius:20px">
        <tr><td class="hero" style="padding:28px 30px">${heroInner(p, meta, onBrand)}</td></tr>
      </table>
    </td></tr>
    <tr><td>${p.body}</td></tr>
    <tr><td align="center" style="padding:26px 12px 0;font:400 13px/1.6 ${FONT};color:${C.faint};text-align:center">${p.footer}</td></tr>
  </table>
</td></tr>`, `background:${C.page}`)}
</body>
</html>`;

  return { subject: p.subject, html: minifyHtml(html), text: textVersion(stats, meta, p.t, p.range, p.when) };
}

/** Başlık bandının içi: dönem, rapor adı, panolar ve yayındaki pay rozeti (e-posta ve panel ortak) */
function heroInner(p: ReturnType<typeof reportParts>, meta: RenderMeta, fg: string): string {
  const total = p.t.active + p.t.done;
  return `<div style="font:600 12px/1.4 ${FONT};letter-spacing:.08em;text-transform:uppercase;color:${fg};opacity:.85">${esc(p.range)}</div>
    <div style="font:700 26px/1.25 ${FONT};color:${fg};padding-top:8px;letter-spacing:-.02em">${esc(meta.title)}</div>
    <div style="font:400 15px/1.4 ${FONT};color:${fg};opacity:.9;padding-top:4px">${esc(p.boards)}</div>
    <div style="padding-top:16px"><span style="display:inline-block;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.18);font:600 13px/1.3 ${FONT};color:${fg};white-space:nowrap">Yayında %${p.t.progressPct} · ${n(p.t.done)} / ${n(total)} makale</span></div>`;
}

/**
 * Panelde sayfaya gömülen rapor: e-postayla aynı bölümler ve kartlar, ama ayrı bir belge değil bir HTML
 * parçası. Panelin tema renklerini (açık/koyu) ve yazısını kullanır; halkalar gerçek orandadır.
 * Trello'dan gelen tüm metinler esc() ile kaçışlıdır; dış bağlantılar yeni sekmede açılır.
 */
export function renderPanelHtml(stats: BoardStats[], meta: RenderMeta): string {
  const previous = { C, FONT, PANEL };
  C = PANEL_COLORS;
  FONT = 'var(--font-sans)';
  PANEL = true;
  try {
    // Panelde boyut sınırı yok: projelerin bütün makaleleri
    const p = reportParts(stats, meta, 0, 'var(--color-accent)', { articles: Number.POSITIVE_INFINITY });
    const html = `<div class="tr-rapor" style="font:400 15px/1.55 ${FONT};color:${C.ink}">
  <style>${mobileCss('.tr-rapor ')}</style>
  <div class="hero" style="padding:26px 28px;border-radius:20px;background:linear-gradient(135deg,var(--color-accent),var(--color-accent-2));box-shadow:0 10px 30px -12px rgba(31,78,216,.45)">${heroInner(p, meta, C.onAccent)}</div>
  ${p.body}
</div>`;
    // Kart ve pano bağlantıları paneli terk etmesin: yeni sekmede açılır
    return minifyHtml(html).replace(/<a href="http/g, '<a target="_blank" rel="noopener noreferrer" href="http');
  } finally {
    ({ C, FONT, PANEL } = previous);
  }
}
