import { NO_LABEL, sumTotals, UNASSIGNED, type BoardStats, type CardRef, type CardTimes, type StageStat, type Totals } from './analyze.ts';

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
 *   Özet · (Yazar hedefleri, yalnızca hedef tanımlıysa) · Makaleler nerede? ·
 *   Dikkat gerekenler · Kişiler · Seriler — numaralar sırayla, boşluksuz verilir.
 * Her bölümün başında hangi soruyu yanıtladığı yazar; teknik terimler (ortanca, giriş/çıkış) kullanılmaz.
 * Kullanıcı isteğiyle kaldırılanlar: ayrı "Yayına alınanlar" listesi (sayısı Özet'te kalır), başlık bandının
 * altındaki "Bu raporda:" içindekiler satırı ve "Makale süreleri" bölümü (aşamalarda geçen süre, yazar süreleri).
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

/** Kart listelerinde gösterilecek en fazla kart sayısı; e-posta boyut sınırını aşınca bir sonraki kademeye geçilir. */
export interface ListLimits {
  /** Yazar hedeflerinde "Biten" satırındaki en fazla makale adı */
  completed: number;
  returned: number;
  stale: number;
  overdue: number;
  dueSoon: number;
  /** "Makaleler nerede?" proje listesinde proje başına en fazla makale (e-posta; panelde hepsi) */
  articles: number;
  /** Kişi ve seri tablolarında en fazla satır (atanmamışlar satırı hariç) */
  tableRows: number;
  /** Kartların altındaki etiket (seri) rozetleri */
  labels: boolean;
  /** full: pano başına tüm bölümler · summary: yalnızca ilerleme ve temel sayılar (çok pano) */
  sections: 'full' | 'summary';
}

export const LIMIT_LEVELS: readonly ListLimits[] = [
  { completed: 8, articles: 3, returned: 5, stale: 8, overdue: 5, dueSoon: 5, tableRows: 25, labels: true, sections: 'full' },
  { completed: 6, articles: 2, returned: 4, stale: 6, overdue: 4, dueSoon: 4, tableRows: 20, labels: true, sections: 'full' },
  { completed: 4, articles: 2, returned: 3, stale: 4, overdue: 3, dueSoon: 3, tableRows: 15, labels: false, sections: 'full' },
  { completed: 3, articles: 1, returned: 3, stale: 3, overdue: 3, dueSoon: 2, tableRows: 12, labels: false, sections: 'full' },
  // Kart adları yerine yalnızca sayılar ve "panoda görün" bağlantısı
  { completed: 0, articles: 0, returned: 0, stale: 0, overdue: 0, dueSoon: 0, tableRows: 10, labels: false, sections: 'full' },
  // Son kademe (çok pano): pano başına özet; ayrıntı panelde ve Trello'da
  { completed: 0, articles: 0, returned: 0, stale: 0, overdue: 0, dueSoon: 0, tableRows: 0, labels: false, sections: 'summary' },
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
 * şeffaf kenar kartlar arasında boşluk bırakır; kişi tablosunun yazı ve boşlukları küçülür.
 */
const mobileCss = (scope: string): string => `@media (max-width: 540px) {
  ${scope}.card { padding:18px 14px 16px !important; }
  ${scope}.av { display:none !important; }
  ${scope}.hero { padding:22px 20px !important; }
  ${scope}.kpi { display:inline-block !important; width:50% !important; box-sizing:border-box !important; vertical-align:top; border:5px solid transparent !important; background-clip:padding-box !important; }
  ${scope}.tr-th { padding:8px 3px !important; font-size:8.5px !important; letter-spacing:0 !important; }
  ${scope}.tr-td { padding:10px 3px !important; font-size:13px !important; }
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
  attention: { id: 'dikkat', title: 'Dikkat gerekenler' },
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
  const staleDays = stats[0]?.staleDays ?? 14;
  const ch = (cur: number, before: number | undefined, good: 'up' | 'down' | 'none'): string =>
    prev && before !== undefined ? changeBadge(cur, before, good) : '';
  const advanced = t.advanced ?? 0;
  const returned = t.returned ?? 0;
  const tiles = [
    kpiTile(n(t.completed), 'Yayına alındı', 'Canlı yayına giren makale', t.completed ? C.green : C.ink, ch(t.completed, prev?.completed, 'up'), C.green),
    kpiTile(n(advanced), 'İlerledi', 'Sonraki aşamaya geçen makale', C.ink, ch(advanced, prev?.advanced, 'up'), C.accent),
    kpiTile(n(returned), 'Geri gönderildi', 'Önceki aşamaya dönen makale', C.ink, ch(returned, prev?.returned, 'none'), C.red),
    kpiTile(n(t.stale), 'Uzun süredir bekliyor', `${n(staleDays)}+ gündür aynı aşamada`, t.stale ? C.amber : C.ink, ch(t.stale, prev?.stale, 'down'), C.amber),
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

/** Bölüm 2: aşamalardaki makale sayısı ve tipik bekleme */
function stagesSection(ctx: Ctx): string[] {
  const { s, brand, when, nums } = ctx;
  const rows = [
    sectionHead(
      nums.stages,
      SECTIONS.stages.id,
      SECTIONS.stages.title,
      s.articles
        ? 'Her aşamada kaç makale var; her projenin makaleleri tek tek: nerede, kim yazıyor, kaç kez geri gönderildi, yazarda ne kadar kaldı'
        : 'Panodaki her aşamada şu an kaç makale var ve genelde ne kadardır orada bekliyor',
      brand,
    ),
  ];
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
  rows.push(...projectArticles(ctx));
  return rows;
}

export interface ProjectGroup {
  name: string;
  color: string | null;
  cards: CardRef[];
  /** Projenin yayındaki makale sayısı (Seriler bölümüyle aynı) */
  done: number;
  /** Etiketsiz makaleler ("Serisiz"): her zaman sonda */
  none: boolean;
}

/** Hattaki makaleler projeye (seri etiketine) göre; aynı adlı etiketler tek proje. En kalabalık proje önce. */
export function projectGroups(s: BoardStats): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const c of s.articles ?? []) {
    for (const l of c.labels.length ? c.labels : [null]) {
      const key = l ? l.name : NO_LABEL;
      let g = map.get(key);
      if (!g) map.set(key, (g = { name: l ? l.name : 'Serisiz', color: l?.color ?? null, cards: [], done: 0, none: !l }));
      g.cards.push(c);
    }
  }
  for (const x of s.series) {
    const g = map.get(x.key === NO_LABEL ? NO_LABEL : x.name);
    if (g) g.done += x.done;
  }
  return [...map.values()].sort((a, b) => Number(a.none) - Number(b.none) || b.cards.length - a.cards.length || a.name.localeCompare(b.name, 'tr'));
}

/** Makalenin yazarda geçen süresi: "34 gün", alt sınırsa "90+ gün", hiç yazım süresi yoksa "–" */
const writerTime = (c: CardRef): string => {
  const t = c.times;
  return t && (t.writerDays > 0 || t.atLeast === 'writer') ? durationText(t.writerDays, t.atLeast === 'writer') : '–';
};

/**
 * Makale satırı: ad; altında aşama ve yazar, geri gönderilme sayısı; sağda yazarda geçen süre.
 * Bir projede onlarca satır olabildiği için yazı tipi hücre başına bir kez verilir (e-posta boyut sınırı).
 */
function articleRow(c: CardRef): string {
  const url = safeUrl(c.url);
  const name = url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(c.name)}</a>` : esc(c.name);
  const writer = c.writers?.length ? `Yazar: ${esc(c.writers.join(', '))}` : 'Yazar atanmamış';
  const back = c.sentBack
    ? `<b style="color:${C.amber};font-weight:600">↩ ${n(c.sentBack)} kez geri gönderildi</b>`
    : `<span style="color:${C.faint}">Geri gönderilmedi</span>`;
  return `<tr><td style="padding:10px 10px 10px 0;border-top:1px solid ${C.rule};vertical-align:top;font:400 13px/1.5 ${FONT};color:${C.muted};overflow-wrap:anywhere"><b style="font-weight:600;font-size:15px;line-height:1.4;color:${C.ink}">${name}</b><br>${esc(c.listName)} · ${writer}<br>${back}</td><td align="right" style="padding:10px 0;border-top:1px solid ${C.rule};vertical-align:top;white-space:nowrap;font:400 12px/1.5 ${FONT};color:${C.muted}"><b style="font-size:15px;color:${C.ink}">${writerTime(c)}</b><br>yazarda</td></tr>`;
}

/**
 * "Makaleler nerede?" bölümünün proje listesi: her proje başlığının altında makaleler tek tek. Panelde her
 * proje açılır kapanır (details); e-postada proje başına ilk birkaç makale, kalanı için pano bağlantısı.
 */
function projectArticles({ s, brand, limits }: Ctx): string[] {
  if (!s.articles) return []; // eski arşiv kaydı
  const rows = [
    subHead(
      'Projeler',
      'Henüz yayına girmemiş makaleler seriye (Trello etiketine) göre. Yazarda: yazım aşamasında kişiye atanmışken geçen süre. Geri gönderilme: teslimden sonra onaydan revizeye ya da revizeden yazım listesine dönüş.',
    ),
  ];
  if (!s.articles.length) return [...rows, emptyLine('Hatta makale yok.')];
  const chevron = PANEL ? ` <span class="chev" style="display:inline-block;margin-left:6px;color:${C.faint};transition:transform .15s">›</span>` : '';
  const groups = projectGroups(s).map((g) => {
    const back = g.cards.filter((c) => c.sentBack).length;
    const sub = [`${n(g.cards.length)} makale hatta`, `${n(g.done)} yayında`, back ? `<span style="color:${C.amber}">${n(back)} makale geri gönderildi</span>` : '']
      .filter(Boolean)
      .join(' &nbsp;·&nbsp; ');
    const head = table(`<tr>
      <td style="font:700 15px/1.4 ${FONT};color:${C.ink};padding-right:12px">${swatch(g.none ? C.faint : labelHex(g.color))}${esc(g.name)}</td>
      <td align="right" style="font:700 15px/1.4 ${FONT};color:${C.ink};white-space:nowrap">${n(g.cards.length)}${chevron}</td>
    </tr>`);
    const subLine = `<div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:2px">${sub}</div>`;
    if (PANEL) {
      return `<tr><td style="border-top:1px solid ${C.rule}"><details>
        <summary style="list-style:none;cursor:pointer;padding:14px 0">${head}${subLine}</summary>
        ${table(g.cards.map(articleRow).join(''))}
      </details></td></tr>`;
    }
    // E-postada yer kısıtlı: önce geri gönderilenler, sonra yazarda en uzun kalanlar
    const shown = [...g.cards]
      .sort((a, b) => (b.sentBack ?? 0) - (a.sentBack ?? 0) || (b.times?.writerDays ?? 0) - (a.times?.writerDays ?? 0))
      .slice(0, limits.articles);
    return `<tr><td style="padding:14px 0 4px;border-top:1px solid ${C.rule}">${head}${subLine}</td></tr>
      <tr><td>${table(shown.map(articleRow).join('') + moreLine(g.cards.length - shown.length, s.board.url, brand))}</td></tr>`;
  });
  rows.push(`<tr><td>${table(groups.join(''))}</td></tr>`);
  rows.push(
    noteLine(
      PANEL
        ? 'Projeye dokununca makaleleri açılır.'
        : 'E-postada her projenin en çok dikkat isteyen makaleleri (önce geri gönderilenler, sonra yazarda en uzun kalanlar); tamamı panelde.',
    ),
  );
  return rows;
}

/** Bölüm 3: takılanlar, geri gönderilenler ve (kullanılıyorsa) teslim tarihleri */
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

/** Bölüm 4: kişi başına makale sayıları */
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
            <td class="tr-td" style="padding:10px 12px;border-top:1px solid ${C.rule};font:${m.id === UNASSIGNED ? 400 : 600} 15px/1.3 ${FONT};color:${m.id === UNASSIGNED ? C.muted : C.ink};overflow-wrap:anywhere">${avatar(m.name, m.id === UNASSIGNED)}${esc(m.name)}</td>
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

/** Bölüm 5: seriler (etiketler) */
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

/** Bölüm 2–5 (pano başına). Çok panoda her pano kendi başlığıyla, çok sayıda panoda yalnızca özet satırı. */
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
    sectionCard(attentionSection(ctx)),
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
    lines.push('', head('stages'));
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
    if (s.articles?.length) {
      lines.push('', 'Projeler (hattaki makaleler: aşama · yazar · yazarda geçen süre · geri gönderilme):');
      for (const g of projectGroups(s)) {
        lines.push(`${g.name} — ${g.cards.length} makale hatta, ${g.done} yayında`);
        for (const c of g.cards) {
          const writer = c.writers?.length ? c.writers.join(', ') : 'yazar atanmamış';
          const back = c.sentBack ? `${c.sentBack} kez geri gönderildi` : 'geri gönderilmedi';
          lines.push(`- ${c.name} — ${c.listName} · ${writer} · yazarda ${writerTime(c)} · ${back}${c.url ? ` ${c.url}` : ''}`);
        }
      }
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
    // Panelde boyut sınırı yok: projelerin bütün makaleleri (açılır listelerde)
    const p = reportParts(stats, meta, 0, 'var(--color-accent)', { articles: Number.POSITIVE_INFINITY });
    const html = `<div class="tr-rapor" style="font:400 15px/1.55 ${FONT};color:${C.ink}">
  <style>${mobileCss('.tr-rapor ')}
  .tr-rapor summary::-webkit-details-marker { display:none; }
  .tr-rapor details[open] .chev { transform:rotate(90deg); }</style>
  <div class="hero" style="padding:26px 28px;border-radius:20px;background:linear-gradient(135deg,var(--color-accent),var(--color-accent-2));box-shadow:0 10px 30px -12px rgba(31,78,216,.45)">${heroInner(p, meta, C.onAccent)}</div>
  ${p.body}
</div>`;
    // Kart ve pano bağlantıları paneli terk etmesin: yeni sekmede açılır
    return minifyHtml(html).replace(/<a href="http/g, '<a target="_blank" rel="noopener noreferrer" href="http');
  } finally {
    ({ C, FONT, PANEL } = previous);
  }
}
