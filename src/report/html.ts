import { sumTotals, UNASSIGNED, type BoardStats, type CardRef, type StageDwellStat, type StagePhase, type Totals } from './analyze.ts';
import type { WriterScore } from './writers.ts';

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
 *   Özet · (Yazar hedefleri, yalnızca hedef tanımlıysa) · Makale aşamaları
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
  /** "Makale aşamaları" listesinde proje başına en fazla makale: ilk kademede hepsi, e-posta sınırı aşılırsa daha az (panelde her zaman hepsi) */
  articles: number;
  /** full: pano başına tüm bölümler · summary: yalnızca ilerleme ve temel sayılar (çok pano) */
  sections: 'full' | 'summary';
}

export const LIMIT_LEVELS: readonly ListLimits[] = [
  { articles: Number.POSITIVE_INFINITY, sections: 'full' },
  { articles: 5, sections: 'full' },
  { articles: 2, sections: 'full' },
  { articles: 1, sections: 'full' },
  // Makale adları yerine yalnızca sayılar ve "panoda görün" bağlantısı
  { articles: 0, sections: 'full' },
  // Son kademe (çok pano): pano başına özet; ayrıntı panelde ve Trello'da
  { articles: 0, sections: 'summary' },
];

/** Gmail 102 KB'ı aşan iletileri "kırpılmış" gösterir; pay bırakılarak bu sınırın altında kalınır. */
export const MAX_EMAIL_BYTES = 95_000;

/** Etiketler arasındaki boşlukları ve girintileri sıkıştırır (görünümü değiştirmez, boyutu küçültür). */
export function minifyHtml(html: string): string {
  return html.replace(/\s{2,}/g, ' ').replace(/>\s+</g, '><').trim();
}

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

/**
 * Bölüm başlığı (kartın üst satırı): yumuşak zeminli numara, ad ve bölümün yanıtladığı soru.
 */
function sectionHead(num: number, id: string, title: string, question: string, _brand: string): string {
  return `<tr><td id="${id}" style="padding:0 0 10px">
    ${table(`<tr>
      <td width="42" valign="top"><div style="width:30px;height:30px;border-radius:9px;background:${C.accentSoft};color:${C.accent};font:700 14px/30px ${FONT};text-align:center">${num}</div></td>
      <td valign="middle">
        <div style="font:700 19px/1.2 ${FONT};color:${C.ink};letter-spacing:-.015em">${esc(title)}</div>
        ${question ? `<div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding-top:2px">${question}</div>` : ''}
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
  return `<tr><td style="padding-top:10px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.card}" style="border-collapse:separate;background:${C.card};border:1px solid ${C.rule};border-radius:18px${shadow}">
      <tr><td class="card" style="padding:16px 24px 14px">${table(inner)}</td></tr>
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
  `<tr><td style="padding:4px 0 2px"><div style="padding:10px 16px;border-radius:10px;background:${C.slateSoft};font:400 14px/1.4 ${FONT};color:${C.muted}">${text}</div></td></tr>`;

const noteLine = (html: string): string =>
  `<tr><td style="padding:4px 0 6px;font:400 13px/1.4 ${FONT};color:${C.muted}">${html}</td></tr>`;

function chip(text: string, fg: string, bg: string): string {
  return `<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:${bg};color:${fg};font:600 13px/1.3 ${FONT};white-space:nowrap">${esc(text)}</span>`;
}

/** Listenin gösterilmeyen kısmı: "+ 6 makale daha — panoda görün" */
function moreLine(hidden: number, boardUrl: string, _brand: string, noun = 'makale', colspan = 2): string {
  if (hidden <= 0) return '';
  const url = safeUrl(boardUrl);
  const text = `+ ${n(hidden)} ${noun} daha`;
  return `<tr><td colspan="${colspan}" style="padding:8px 0 0;border-top:1px solid ${C.rule};font:600 14px/1.3 ${FONT}">${
    url ? `<a href="${esc(url)}" style="color:${C.accent};text-decoration:none">${text} — panoda görün →</a>` : `<span style="color:${C.muted}">${text}</span>`
  }</td></tr>`;
}

/** Dar ekran kuralları (scope: e-postada boş, panelde ".tr-rapor "): kart iç boşluğu daralır, baş harf kareleri gizlenir */
const mobileCss = (scope: string): string => `@media (max-width: 540px) {
  ${scope}.card { padding:12px 14px 10px !important; }
  ${scope}.av { display:none !important; }
  ${scope}.yz-p { padding-left:3px !important; padding-right:3px !important; }
  ${scope}.yz-n { font-size:13px !important; min-height:2.5em; }
  ${scope}.yz-k { font-size:10px !important; min-height:2.6em; }
}`;

/** Cümle içinde dönem: "bu hafta", "bu ay", "son 10 günde" */
export function periodName(days: number): string {
  if (days === 7) return 'bu hafta';
  if (days >= 28 && days <= 31) return 'bu ay';
  return `son ${days} günde`;
}

const cap = (s: string): string => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);

/**
 * Hem HTML hem düz metinde kullanılan cümleler. Vurgulanacak kısım « » arasına yazılır:
 * HTML'de kalın, düz metinde işaretsiz gösterilir.
 */
const B = (s: string): string => `«${s}»`;
const asHtml = (s: string): string => esc(s).replace(/«([^»]*)»/g, `<strong style="color:${C.ink}">$1</strong>`);
const asText = (s: string): string => s.replace(/[«»]/g, '');

// ---------- bölümler ----------

/**
 * Raporun bölümleri, rapordaki sırasıyla: numaralar ve düz metin başlıkları buradan gelir. Kullanıcı isteğiyle
 * kaldırılanlar (geri getirme): "Yayına alınanlar", "Makale süreleri", "Dikkat gerekenler", "Kişiler" bölümleri, en
 * üstteki başlık bandı (dönem, rapor adı, pano, yayındaki pay rozeti; 2026-11-26) ve "Seriler" bölümü (2026-11-29; seri
 * sayıları analizde hesaplanır ve arşive yazılır). Dönem ve rapor adı konu satırında kalır.
 */
const SECTIONS = {
  summary: { id: 'ozet', title: 'Özet' },
  writers: { id: 'hedefler', title: 'Yazar hedefleri' },
  stages: { id: 'asamalar', title: 'Makale aşamaları' }, // eski adı "Makale aşamaları" (kullanıcı isteğiyle 2026-11-26 değişti)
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

const progressText = (t: Totals): string => `Yayında: ${B(n(t.done))} / ${n(t.active + t.done)} makale (%${t.progressPct})`;

/**
 * Bölüm 1: yalnızca yayındaki pay (kullanıcı isteği 2026-11-26). Kullanıcı isteğiyle kaldırılanlar (geri getirme): dört
 * özet kutusu (Yayına alındı, İlerledi, Geri gönderildi, Uzun süredir bekliyor), önceki döneme göre değişim okları ve
 * "Oklar … değişimi gösterir" notu, "Öne çıkanlar" kutusu. Sayılar yine hesaplanır, arşive ve konu satırına yazılır.
 */
function summarySection(t: Totals, brand: string): string {
  const total = t.active + t.done;
  const rows = [
    // Başlığın altındaki "Makalelerin ne kadarı canlı yayında" yazısı kullanıcı isteğiyle kaldırıldı (2026-11-26)
    sectionHead(1, SECTIONS.summary.id, SECTIONS.summary.title, '', brand),
    // Yayındaki pay: solda ne olduğu, sağda büyük yüzde; altında kalın çubuk
    `<tr><td style="padding:0">
      ${table(`<tr>
        <td valign="bottom" style="font:600 15px/1.25 ${FONT};color:${C.ink}">Yayında<div style="font:400 13px/1.35 ${FONT};color:${C.muted}"><strong style="color:${C.ink}">${n(t.done)}</strong> / ${n(total)} makale canlı yayında</div></td>
        <td align="right" valign="bottom" style="font:700 26px/1 ${FONT};color:${C.green};letter-spacing:-.02em;white-space:nowrap">%${t.progressPct}</td>
      </tr>`)}
      <div style="padding-top:6px">${bar(t.done, total, C.greenFill, 10)}</div>
    </td></tr>`,
  ];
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

/**
 * Yazar kartları tek satırda. Kartta yalnızca ad, öne çıkan "yazılan / hedef" oranı ve ilerleme çubuğu (kullanıcı isteği
 * 2026-11-29: yüzde ve "Hedef tuttu" yazısı yok; oran hedefi tutunca yeşil). Panelde karta tıklayınca kartların altında
 * yalnızca o yazarın bu hafta biten makaleleri açılır: kartlar aynı gruptaki gizli radyo düğmelerinin etiketleri, bir
 * başkasını seçmek öncekini kapatır (kullanıcı isteği: "hangi karta tıkladıysam sadece onun bilgileri açılsın"). Seçili
 * kartın yerine vurgulu kopyası görünür; o kopya "hiçbiri" düğmesinin etiketi olduğu için aynı karta yeniden tıklamak
 * listeyi kapatır. Kimlikler panoya özgü (çok panolu raporda çakışmasın).
 */
function writerCards(boardId: string, writers: WriterScore[]): string {
  const key = `yz-${boardId.replace(/[^A-Za-z0-9_-]/g, '') || 'pano'}`;
  const gap = 2;
  const width = Math.floor((100 - gap * (writers.length - 1)) / writers.length);
  const cardStyle = (on = false): string =>
    `border:1px solid ${on ? C.accent : C.rule};border-radius:12px;padding:10px 8px;text-align:center${on ? `;background:${C.accentSoft}` : ''}`;
  // Dar ekran (mobileCss): ad 13 px ve en az iki satır yer kaplar, kartın yan boşluğu daralır, "yazılan / hedef" 10 px ve
  // her kartta iki satırlık yer (kartın genişliğine göre bir ya da iki satıra düşse de oranlar kaymaz).
  // Ad yalnızca kelime aralarından kırılır (overflow-wrap:anywhere "Muhamme|d" diye bölüyordu). Panelde oran, açıklama
  // ve çubuk kartın altına yaslanır (margin-top:auto): ad kaç satır olursa olsun oranlar ve çubuklar aynı hizada.
  const inner = (x: WriterScore): string => {
    const tone = scoreTone(x.met, x.ratioPct);
    return `<div class="yz-n" style="font:600 14px/1.25 ${FONT};color:${C.ink};overflow-wrap:break-word">${esc(x.name)}</div>
      <div class="yz-s" style="margin-top:auto">
        <div style="font:700 24px/1.1 ${FONT};color:${tone.fg};letter-spacing:-.02em;font-variant-numeric:tabular-nums;white-space:nowrap;padding-top:6px">${n(x.delivered)}<span style="font-weight:500;color:${C.faint}"> / </span>${n(x.target)}</div>
        <div class="yz-k" style="font:400 11px/1.3 ${FONT};color:${C.muted};padding-top:1px">yazılan / hedef</div>
        <div style="padding-top:7px">${bar(x.delivered, x.target, tone.fill, 6)}</div>
      </div>`;
  };
  // Kartlar eşit yükseklikte (kullanıcı isteği 2026-11-29): satırdaki hücreler zaten eşit boydadır. Panelde kart tıklanan
  // etiket olduğu için hücrenin tam boyuna uzatılır (hücrede height:1px, etikette height:100%: tarayıcı satır boyuna
  // açar); e-postada bu her istemcide çalışmadığından kenar doğrudan hücrededir.
  const label = 'height:100%;box-sizing:border-box;cursor:pointer;flex-direction:column';
  const cards = writers
    .map((x, i) => {
      const cell = PANEL
        ? `<td width="${width}%" valign="top" style="height:1px"><label for="${key}-${i}" class="yz-c yz-a yz-a-${i} yz-p" title="Bu hafta biten makaleleri görmek için tıklayın" style="${label};${cardStyle()}">${inner(x)}</label><label for="${key}-x" class="yz-c yz-b yz-b-${i} yz-p" title="Kapatmak için tıklayın" style="${label};${cardStyle(true)}">${inner(x)}</label></td>`
        : `<td width="${width}%" valign="top" class="yz-p" style="${cardStyle()}">${inner(x)}</td>`;
      return `${i ? `<td width="${gap}%" style="font-size:0;line-height:0">&nbsp;</td>` : ''}${cell}`;
    })
    .join('');
  // E-postada hücre kenarlarının yuvarlak köşesi için tablo ayrık kenarlı
  const row = `<div class="yz-cs">${table(`<tr>${cards}</tr>`, PANEL ? '' : 'border-collapse:separate')}</div>`;
  if (!PANEL) return `<tr><td>${row}</td></tr>`;

  // Panel: açılan listeler ve onları gösteren kurallar (yalnızca bu panonun kutularına bağlı)
  const lists = writers
    .map((x, i) => {
      const items = x.deliveredCards
        .map((c) => {
          const url = safeUrl(c.url);
          const name = url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(c.name)}</a>` : esc(c.name);
          return `<li style="padding:2px 0">${name}</li>`;
        })
        .join('');
      const body = items ? `<ul style="margin:4px 0 0;padding-left:18px">${items}</ul>` : `<div style="color:${C.muted};padding-top:2px">Bu hafta biten makale yok.</div>`;
      return `<div class="yz-l yz-l-${i}" style="margin-top:8px;padding:10px 12px;border-radius:12px;background:${C.slateSoft};font:400 13px/1.35 ${FONT};color:${C.ink}"><div style="font-weight:600">${esc(x.name)} <span style="font-weight:400;color:${C.muted}">· bu hafta biten ${n(x.delivered)} makale</span></div>${body}</div>`;
    })
    .join('');
  // Aynı gruptaki radyo düğmeleri: her yazar için bir tane ve başta işaretli "hiçbiri" (liste kapalı)
  const hidden = 'position:absolute;opacity:0;width:1px;height:1px;pointer-events:none';
  const inputs =
    writers.map((_, i) => `<input type="radio" name="${key}" id="${key}-${i}" class="yz-r-${i}" style="${hidden}">`).join('') +
    `<input type="radio" name="${key}" id="${key}-x" class="yz-r-x" checked style="${hidden}">`;
  const rules = writers
    .map(
      (_, i) =>
        `#${key} .yz-r-${i}:checked~.yz-cs .yz-a-${i}{display:none}#${key} .yz-r-${i}:checked~.yz-cs .yz-b-${i}{display:flex}` +
        `#${key} .yz-r-${i}:checked~.yz-ls .yz-l-${i}{display:block}` +
        `#${key} .yz-r-${i}:focus-visible~.yz-cs .yz-c{outline:2px solid ${C.accent};outline-offset:2px}`,
    )
    .join('');
  // Kartın kenarı satır içi stilde (e-postayla ortak); üzerine gelinmiş kenar rengi onu ezmeli
  const css = `#${key} .yz-c{display:flex}#${key} .yz-b{display:none}#${key} .yz-l{display:none}#${key} .yz-c:hover{border-color:${C.accent}!important}${rules}`;
  return `<tr><td><div id="${key}" style="position:relative"><style>${css}</style>${inputs}${row}<div class="yz-ls">${lists}</div></div></td></tr>`;
}

/** Yazarlar hedefin tamamlanma oranına göre (puana göre değil: puan gösterilmez), eşitse çok biten önce */
const byTargetDone = <T extends { ratioPct: number; delivered: number; name: string }>(writers: T[]): T[] =>
  [...writers].sort((a, b) => b.ratioPct - a.ratioPct || b.delivered - a.delivered || a.name.localeCompare(b.name, 'tr'));

/**
 * Bölüm: yazar hedefleri (yalnızca hedef tanımlıysa), son 7 gün. Her yazar için yalnızca atanan hedeften kaçını
 * bitirdiği görünür (kullanıcı isteği 2026-11-29: "atanan hedeften kaç tanesini gerçekleştirdiğini görmemiz yeterli");
 * sıra hedefin tamamlanma oranına göre. Kullanıcı isteğiyle kaldırılanlar (geri getirme): puan ve "puan" yazısı, geri
 * gönderilen makale sayısı ve puan cezası "(−5)", "Geri gönderilen: …" satırı (2026-11-29; puan yine hesaplanır ve
 * arşive yazılır); başlığın altındaki "Son 7 günde … kim haftalık hedefini tutturdu" yazısı ve üstteki üç kutu (yazar
 * sayısı, hedefini tutan, ortalama puan; 2026-11-26).
 *
 * Her yazar bir kart, bütün kartlar yan yana tek satırda (kullanıcı isteği 2026-11-29): halka (hedefin yüzdesi), ad,
 * "biten / hedef makale" ve hedefi tuttuysa "Hedef tuttu". Biten makaleler kartta yazmaz; panelde karta tıklayınca
 * kartların altında o yazarın bu hafta biten makaleleri açılır, yeniden tıklayınca kapanır (kullanıcı isteği). Panel
 * HTML'i betiksiz gömüldüğü için açma kapama gizli onay kutusu ve etiketle, yalnızca CSS ile; e-postada yalnızca kartlar.
 */
function writersSection({ s, brand, nums }: Ctx): string[] {
  const w = s.writers;
  if (!w || !nums.writers) return [];
  const rows = [sectionHead(nums.writers, SECTIONS.writers.id, SECTIONS.writers.title, '', brand)];
  if (!w.approvalStage) {
    rows.push(emptyLine('Panoda yazım aşaması bulunamadığı için biten makaleler sayılamadı. WRITER_LIST_NAMES ("Yazım aşamaları") ayarını kontrol edin.'));
  }
  if (w.writers.length) rows.push(writerCards(s.board.id, byTargetDone(w.writers)));
  // "Biten" ve puan tanımını anlatan açıklama notu kullanıcı isteğiyle kaldırıldı (tanım README'de)
  if (w.unknownTargets.length) {
    rows.push(noteLine(`<span style="color:${C.amber}">Hedefi girilmiş ama panoda bulunamayan: ${w.unknownTargets.map(esc).join(', ')}.</span>`));
  }
  return rows;
}

/**
 * "Makale aşamaları" bölümü: izlenen aşamada sınırı dolduran makaleler (kullanıcı kararı 2026-11-25: Makaleye
 * Başlananlar 7 gün, diğer izlenen aşamalar 15 gün). Üstte kaç makalenin dikkat istediği, altında tek uyarı grafiği:
 * her makale en son kimde ve kaç gündür o aşamada. Renk aşamanın hattaki yerini (yazım, onay ve yayın) izler.
 */
function stagesSection(ctx: Ctx): string[] {
  const { brand, nums } = ctx;
  return [
    // Bölümün alt başlığı kullanıcı isteğiyle kaldırıldı
    sectionHead(nums.stages, SECTIONS.stages.id, SECTIONS.stages.title, '', brand),
    ...projectArticles(ctx),
  ];
}

/**
 * Yazar atanmış, henüz yayına girmemiş bütün makaleler (bölümün boş durum notundaki sayı). Kartta şu an kimse
 * yoksa (yazar kendini çıkardıysa) makale kimsede değildir: sayacı işlemez, bölüme girmez; aksi halde yazarda sorun
 * varmış gibi görünür (kullanıcı kararı 2026-11-26). Özet'teki sayı bütün panoyu saymaya devam eder.
 */
export function listedArticles(s: BoardStats): CardRef[] {
  return (s.articles ?? []).filter((c) => (c.writers?.length ?? 0) > 0 && c.members.length > 0);
}

/**
 * İzlenen aşamalar ve gün sınırları (kullanıcı kararı 2026-11-25: Makaleye Başlananlar 7 gün; İç Onay, İstanbul Onay ve
 * Yayın Öncesi SEO 15 gün; WATCH_STAGES). Eski arşiv kaydında yok: yazım listeleri, bekleme sınırıyla (STALE_DAYS).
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

/** İzlenen aşamalar ve sınırları yazıyla: "Makaleye Başlananlar 7 gün · İç Onay 15 gün" */
const watchRules = (s: BoardStats): string => watchLimits(s).map((w) => `${shortStage(w.name)} ${n(w.days)} gün`).join(' · ');

/**
 * Bölümde gösterilen makaleler (kullanıcı kararı): yazar atanmış ve izlenen bir aşamada (Makaleye Başlananlar, İç Onay,
 * İstanbul Onay, Yayın Öncesi SEO) o aşamanın sınırı kadar ya da daha uzun süredir hareketsiz olanlar; diğer
 * aşamalardakiler ve yalnızca geri gönderilmiş olanlar girmez. En uzun bekleyen önce.
 */
export function problemArticles(s: BoardStats): CardRef[] {
  return listedArticles(s)
    .filter((c) => isWaiting(s, c))
    .sort((a, b) => (b.daysInStage ?? 0) - (a.daysInStage ?? 0) || (b.sentBack ?? 0) - (a.sentBack ?? 0) || a.name.localeCompare(b.name, 'tr', { numeric: true }));
}

/** Renk aşama türünü izler (dataviz doğrulayıcısından geçen üç seri rengi + nötr gri). */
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

/** Makale en son kimde (analizdeki holder; eski kayıtta yazar) */
const holderOf = (c: CardRef): string => c.holder ?? c.writers?.[0] ?? c.members[0] ?? 'Atanmamış';

/**
 * Uyarı grafiği (kullanıcı kararı 2026-11-25): sınırı dolduran her makale bir satır, en uzun bekleyen önce. Solda
 * makalenin adı, altında en son kimde (aşama grubun başlığında; satırda tek kişi ve tek aşama); ortada o aşamada geçen
 * gün kadar çubuk (soldaki eksen çizgisinden büyür, aşamanın türünün renginde); sağda gün. Yer kısıtlıysa (e-posta) en
 * uzun bekleyenler kalır.
 */
function waitChart(s: BoardStats, cards: CardRef[], phaseOf: (name: string) => StagePhase, limit: number, brand: string): string {
  const shown = cards.slice(0, limit);
  const max = Math.max(1, ...shown.map((c) => c.daysInStage ?? 0));
  const rows = shown
    .map((c) => {
      const days = c.daysInStage ?? 0;
      const url = safeUrl(c.url);
      const name = url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(c.name)}</a>` : esc(c.name);
      const where = esc(holderOf(c));
      const when = daysText(days, c.daysInStageAtLeast);
      // Yazar aşamaya girdikten sonra atandıysa sayaç atandığı andan başlar (bekleme sayacı kuralı)
      const why = c.assignedAt && c.assignedTo ? `${esc(c.assignedTo)} atanalı ${when}, hâlâ ${esc(shortStage(c.listName))} aşamasında` : `${when}dür ${esc(shortStage(c.listName))} aşamasında`;
      const fill = `<div${hint(`${esc(c.name)}: ${why}`)} style="width:${Math.max(Math.round((days / max) * 100), 2)}%;height:10px;border-radius:0 4px 4px 0;background:${phaseColor(phaseOf(c.listName))}"></div>`;
      return `<tr><td width="46%" style="padding:4px 10px 4px 0;vertical-align:middle"><div style="font:600 14px/1.25 ${FONT};color:${C.ink};overflow-wrap:anywhere">${name}</div><div style="font:400 12px/1.25 ${FONT};color:${C.muted}">${where}</div></td><td style="padding:4px 0;border-left:1px solid ${C.rule};vertical-align:middle">${fill}</td><td width="64" align="right" style="padding:4px 0 4px 8px;font:700 14px/1.25 ${FONT};color:${C.ink};white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle">${when}</td></tr>`;
    })
    .join('');
  return table(rows + moreLine(cards.length - shown.length, s.board.url, brand, 'makale', 3));
}

/**
 * "Makale aşamaları" bölümünün içi: izlenen aşamalar ve sınırları (grafiğin renk anahtarı) ve uyarı grafiği (her
 * makale: en son kimde, kaç gündür o aşamada). Kullanıcı isteğiyle kaldırılanlar: projelere göre makale kartları,
 * zaman çubukları, son hareket satırları, aşama başına sayı grafiği, "En son atamadan bu yana" tablosu (grafikle iki
 * ayrı gün sayısı kafa karıştırıyordu) ve üstteki "Dikkat isteyen (yazar atanmış N makaleden)" kutusu (2026-11-26).
 */
function projectArticles({ s, brand, limits }: Ctx): string[] {
  // Üstte aşamalarda ortalama kalma süresi (kullanıcı isteği 2026-11-29); takılan makale olmasa da gösterilir
  const dwell = dwellRows(s);
  if (!s.articles) return [...dwell, emptyLine('Bu rapor kaydında makale listesi yok.')]; // eski arşiv kaydı
  const all = listedArticles(s);
  if (!all.length) return [...dwell, emptyLine('Yazar atanmış, yayına girmemiş makale yok.')];
  const cards = problemArticles(s);
  if (!cards.length) {
    return [...dwell, emptyLine(`Şu an takılan makale yok: yazar atanmış ${n(all.length)} makalenin hiçbiri izlenen aşamalarda sınırı doldurmadı (${esc(watchRules(s))}).`)];
  }
  const phaseOf = stagePhases(s);
  // Renk anahtarı: izlenen aşamalar ve sınırları ("Makaleye Başlananlar 7+ gün"); renk aşamanın türü. Öğeler
  // satır kırılmasına açık: uzun aşama adı ("Yayın Öncesi SEO Ayarları İbrahim Abi") telefonda kartları taşırmasın
  const legend = watchLimits(s)
    .map((w) => `<span style="display:inline-block;margin:0 14px 2px 0">${dot(phaseColor(phaseOf(w.name)))}${esc(shortStage(w.name))} ${n(w.days)}+ gün</span>`)
    .join('');
  // Her izlenen aşama ayrı grup (kullanıcı isteği 2026-11-26): grubun başlığı aşama ve sayısı, kendi ölçeğinde grafiği;
  // yer kısıtlıysa (e-posta) her grupta en uzun bekleyenler kalır
  const groups = waitGroups(s, cards).flatMap((g) => {
    // Başlıkta sayı ve ortalama bekleme (kullanıcı isteği 2026-11-29); boş grupta ortalama yok
    const avg = groupAverage(g.cards);
    return [
      `<tr><td style="padding:10px 0 2px;font:700 15px/1.25 ${FONT};color:${C.ink}">${esc(g.title)} <span style="font-weight:400;color:${C.muted}">· ${n(g.cards.length)} makale${avg ? ` · ${avgText(avg.days, avg.atLeast)}` : ''}</span></td></tr>`,
      g.cards.length
        ? `<tr><td style="padding:0 0 2px">${waitChart(s, g.cards, phaseOf, limits.articles, brand)}</td></tr>`
        : `<tr><td style="padding:0 0 2px;font:400 13px/1.35 ${FONT};color:${C.muted}">Sınırı dolduran makale yok.</td></tr>`,
    ];
  });
  return [...dwell, `<tr><td style="padding:${dwell.length ? '8px 0 0' : '0'};font:400 12px/1.35 ${FONT};color:${C.muted}">${legend}</td></tr>`, ...groups];
}

/**
 * Uyarı grafiğinin grupları (kullanıcı isteği 2026-11-26: her aşama ayrı grup): izlenen her aşama (Makaleye
 * Başlananlar, İç Onay, İstanbul Onay, Yayın Öncesi SEO) hat sırasıyla ayrı bir grup; grup içinde en uzun bekleyen
 * önce. Önceki "Makaleye Başlananlar / Diğer aşamalar" ikili gruplaması bunun yerine geçti.
 */
export function waitGroups(s: BoardStats, cards: CardRef[]): { title: string; cards: CardRef[] }[] {
  return watchLimits(s).map((w) => ({ title: shortStage(w.name), cards: cards.filter((c) => c.listName === w.name) }));
}

/**
 * Grubun ortalama beklemesi (kullanıcı isteği 2026-11-29: "İç Onay · 9 makale · ort. 34,9 gün"): grupta listelenen
 * makalelerin gün sayılarının ortalaması, 0,1 güne yuvarlı; çubuklarla aynı sayılardan. E-postada liste kısalsa da
 * bütün grup. Grup boşsa yok (0'a bölme olmaz); bir makalenin süresi alt sınırsa ortalama da alt sınırdır ("90+").
 */
export function groupAverage(cards: CardRef[]): { days: number; atLeast: boolean } | null {
  if (!cards.length) return null;
  const sum = cards.reduce((acc, c) => acc + (c.daysInStage ?? 0), 0);
  return { days: Math.round((sum / cards.length) * 10) / 10, atLeast: cards.some((c) => c.daysInStageAtLeast) };
}

/** "En uzun bekleme" için en az bu kadar geçiş gerekir: tek bir uzun kalış aşamayı darboğaz göstermesin */
const MIN_BOTTLENECK_PASSES = 3;

/**
 * En uzun bekleme (darboğaz): ortalama kalma süresi en uzun aşama. Hazırlık aşaması (Transkript; yazar başlamadan
 * önceki sıra) tabloda görünür ama seçilmez (kullanıcı kararı 2026-11-29). Eşitlikte hatta önce gelen.
 */
export function slowestStage(s: BoardStats): StageDwellStat | undefined {
  let top: StageDwellStat | undefined;
  for (const x of s.stageDwell?.stages ?? []) {
    if (x.phase === 'prep' || x.passes < MIN_BOTTLENECK_PASSES) continue;
    if (!top || x.avgDays > top.avgDays) top = x;
  }
  return top;
}

/** "ort. 34,9 gün" */
const avgText = (days: number, atLeast = false): string => `ort. ${daysText(days, atLeast)}`;
const dwellTitle = (s: BoardStats): string => `son ${n(s.stageDwell?.windowDays ?? 90)} günde aşamadan çıkanlar`;

/**
 * Aşamalarda ortalama kalma süresi (kullanıcı isteği 2026-11-29): "Makale aşamaları"nın üstünde, her aşama bir satır
 * (hat sırasıyla; ad, kaç makale, aşamanın türünün renginde çubuk, ortalama gün) ve en uzun bekleme. Son satırı
 * aşağıdaki uyarı grafiğinden ayıran çizgidir. Kayıtta yoksa (eski arşiv) ya da çıkış yoksa boş.
 */
function dwellRows(s: BoardStats): string[] {
  const stages = s.stageDwell?.stages ?? [];
  if (!stages.length) return [];
  const max = Math.max(1, ...stages.map((x) => x.avgDays));
  const top = slowestStage(s);
  const rows = stages
    .map((x) => {
      const days = daysText(x.avgDays);
      const why = `${esc(shortStage(x.name))}: son ${n(s.stageDwell!.windowDays)} günde ${n(x.cards)} makale, ${n(x.passes)} kez çıktı; ortalama ${days}`;
      const fill = `<div${hint(why)} style="width:${Math.max(Math.round((x.avgDays / max) * 100), 2)}%;height:10px;border-radius:0 4px 4px 0;background:${phaseColor(x.phase)}"></div>`;
      return `<tr><td width="46%" style="padding:3px 10px 3px 0;vertical-align:middle"><div style="font:600 13px/1.25 ${FONT};color:${C.ink};overflow-wrap:break-word">${esc(shortStage(x.name))}</div><div style="font:400 12px/1.25 ${FONT};color:${C.muted}">${n(x.cards)} makale</div></td><td style="padding:3px 0;border-left:1px solid ${C.rule};vertical-align:middle">${fill}</td><td width="72" align="right" style="padding:3px 0 3px 8px;font:700 14px/1.25 ${FONT};color:${C.ink};white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle">${days}</td></tr>`;
    })
    .join('');
  return [
    `<tr><td style="padding:0 0 2px;font:700 15px/1.25 ${FONT};color:${C.ink}">Ortalama kalma süresi <span style="font-weight:400;color:${C.muted}">· ${dwellTitle(s)}</span></td></tr>`,
    top
      ? `<tr><td style="padding:0 0 4px;font:400 13px/1.35 ${FONT};color:${C.muted}">En uzun bekleme: <strong style="color:${C.ink}">${esc(shortStage(top.name))}</strong> · ${avgText(top.avgDays)}</td></tr>`
      : '',
    `<tr><td style="padding:0">${table(rows)}</td></tr>`,
    `<tr><td style="padding:10px 0 0;border-bottom:1px solid ${C.rule};font-size:0;line-height:0">&nbsp;</td></tr>`,
  ].filter(Boolean);
}

/** Düz metin: karşılaştırma ve en uzun bekleme (panel ve e-postayla aynı sayılar) */
function dwellText(s: BoardStats): string[] {
  const stages = s.stageDwell?.stages ?? [];
  if (!stages.length) return [];
  const top = slowestStage(s);
  return [
    `Ortalama kalma süresi (${dwellTitle(s)}):`,
    ...stages.map((x) => `- ${shortStage(x.name)}: ${daysText(x.avgDays)} (${x.cards} makale)`),
    ...(top ? [`En uzun bekleme: ${shortStage(top.name)} (${avgText(top.avgDays)})`] : []),
    '',
  ];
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
    // "Seriler" bölümü kullanıcı isteğiyle kaldırıldı (2026-11-29)
  );
  return table(rows.join(''));
}

// ---------- düz metin sürümü ----------

function textVersion(stats: BoardStats[], meta: RenderMeta, t: Totals, range: string, when: string): string {
  const nums = sectionNums(stats.some(hasWriters));
  const head = (k: SectionKey, extra = ''): string => `${nums[k]}. ${SECTIONS[k].title.toLocaleUpperCase('tr-TR')}${extra}`;
  // Rapor adı ve dönem satırları kullanıcı isteğiyle kaldırıldı (başlık bandıyla birlikte); konu satırında kalır
  const lines: string[] = [];
  lines.push(
    head('summary'),
    // Özet'te yalnızca yayındaki pay (dört özet sayısı kullanıcı isteğiyle kaldırıldı)
    asText(progressText(t)),
  );
  for (const s of stats) {
    if (stats.length > 1) lines.push('', `== ${s.board.name} (${s.board.url}) ==`);
    if (s.writers && nums.writers) {
      // Başlığın yanındaki açıklama kullanıcı isteğiyle kaldırıldı; satırlar paneldeki gibi kendini anlatır
      lines.push('', head('writers'));
      // Yalnızca atanan hedeften kaçı bitti (puan ve geri gönderilenler kullanıcı isteğiyle gösterilmez, 2026-11-29)
      for (const x of byTargetDone(s.writers.writers)) {
        // Yüzde ve "hedef tuttu" kullanıcı isteğiyle yazılmaz (2026-11-29): yalnızca yazılan / hedef
        lines.push(`- ${x.name}: ${x.delivered} / ${x.target} makale`);
      }
      if (s.writers.unknownTargets.length) lines.push(`Panoda bulunamayan: ${s.writers.unknownTargets.join(', ')}`);
    }
    lines.push('', head('stages'), ...dwellText(s));
    const all = listedArticles(s);
    const cards = problemArticles(s);
    if (!all.length) lines.push(s.articles ? 'Yazar atanmış, yayına girmemiş makale yok.' : 'Bu rapor kaydında makale listesi yok.');
    else if (!cards.length) lines.push(`Şu an takılan makale yok (izlenen aşamalar: ${watchRules(s)}).`);
    else {
      // Grafikle aynı: izlenen aşamalar ve sınırları, sonra her izlenen aşama ayrı grup ve her makale (en son kimde, kaç
      // gündür), en uzun bekleyen önce. "Dikkat isteyen" satırı kullanıcı isteğiyle kaldırıldı (2026-11-26)
      lines.push(watchLimits(s).map((w) => `${shortStage(w.name)} ${w.days}+ gün`).join(', '));
      for (const g of waitGroups(s, cards)) {
        const avg = groupAverage(g.cards);
        lines.push('', `${g.title} (${g.cards.length} makale${avg ? `, ${avgText(avg.days, avg.atLeast)}` : ''}):`);
        if (!g.cards.length) lines.push('Sınırı dolduran makale yok.');
        for (const c of g.cards) {
          lines.push(`- ${c.name} — ${holderOf(c)} · ${daysText(c.daysInStage ?? 0, c.daysInStageAtLeast)}${c.url ? ` ${c.url}` : ''}`);
        }
      }
    }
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

  const body = `${table(sectionCard([summarySection(t, brand)]))}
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
  // Vurgu tonları kurumsal renkten: bölüm numaraları, bağlantılar ve kişi baş harfleri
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
    <tr><td>${p.body}</td></tr>
    <tr><td align="center" style="padding:26px 12px 0;font:400 13px/1.6 ${FONT};color:${C.faint};text-align:center">${p.footer}</td></tr>
  </table>
</td></tr>`, `background:${C.page}`)}
</body>
</html>`;

  return { subject: p.subject, html: minifyHtml(html), text: textVersion(stats, meta, p.t, p.range, p.when) };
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
    const html = `<div class="tr-rapor" style="font:400 15px/1.35 ${FONT};color:${C.ink}">
  <style>${mobileCss('.tr-rapor ')}</style>
  ${p.body}
</div>`;
    // Kart ve pano bağlantıları paneli terk etmesin: yeni sekmede açılır
    return minifyHtml(html).replace(/<a href="http/g, '<a target="_blank" rel="noopener noreferrer" href="http');
  } finally {
    ({ C, FONT, PANEL } = previous);
  }
}
