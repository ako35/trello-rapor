import { NO_LABEL, sumTotals, UNASSIGNED, type BoardStats, type CardRef, type CardTimes, type StageStat, type Totals } from './analyze.ts';

/**
 * E-posta şablonu. E-posta istemcileri (Gmail, Outlook, iOS Mail) dış CSS, web fontu ve SVG'yi
 * güvenilir biçimde göstermediği için tablo tabanlı düzen, satır içi stiller ve tablo hücresinden
 * çizilen çubuk grafikler kullanılır. Görsel dosya üretmeye gerek kalmaz.
 *
 * Rapor bir makale üretim hattını anlatır: yayına alınanlar, aşama ilerlemeleri, revizyona dönenler,
 * aşamalardaki birikme ve bekleme, seri (etiket) ve kişi bazında durum, makale başına sorumluda ve
 * revizede geçen süre.
 */
export interface RenderMeta {
  title: string;
  brandColor: string;
  timezone: string;
  generatedAt: Date;
  /** Örnek veriyle üretildiyse başlıkta belirtilir */
  demo?: boolean;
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

const C = {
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
  slateSoft: '#EEF0F4',
};
const FONT = "-apple-system,'Segoe UI',Roboto,Arial,sans-serif";

/** Kart listelerinde gösterilecek en fazla kart sayısı; e-posta boyut sınırını aşınca bir sonraki kademeye geçilir. */
export interface ListLimits {
  completed: number;
  /** Sorumluda geçen süre listesi */
  durations: number;
  returned: number;
  stale: number;
  overdue: number;
  dueSoon: number;
  /** Kartların altındaki etiket (seri) rozetleri */
  labels: boolean;
  /** full: pano başına tüm bölümler · summary: yalnızca ilerleme ve temel sayılar (çok pano) */
  sections: 'full' | 'summary';
}

export const LIMIT_LEVELS: readonly ListLimits[] = [
  { completed: 15, durations: 15, returned: 10, stale: 12, overdue: 10, dueSoon: 10, labels: true, sections: 'full' },
  { completed: 8, durations: 10, returned: 6, stale: 8, overdue: 6, dueSoon: 6, labels: true, sections: 'full' },
  { completed: 5, durations: 6, returned: 4, stale: 5, overdue: 4, dueSoon: 4, labels: false, sections: 'full' },
  { completed: 3, durations: 4, returned: 3, stale: 3, overdue: 3, dueSoon: 2, labels: false, sections: 'full' },
  // Kart adları yerine yalnızca sayılar ve "panoda görün" bağlantısı
  { completed: 0, durations: 0, returned: 0, stale: 0, overdue: 0, dueSoon: 0, labels: false, sections: 'full' },
  // Son kademe (çok pano): pano başına özet; ayrıntı panelde ve Trello'da
  { completed: 0, durations: 0, returned: 0, stale: 0, overdue: 0, dueSoon: 0, labels: false, sections: 'summary' },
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

/** "sorumluda 34 gün · revizede 6 gün (2 kez) · atanmadan 3 gün": olmayan kalemler yazılmaz */
export function timesText(t: CardTimes | undefined): string {
  if (!t) return '';
  return [
    t.ownerDays > 0 || t.atLeast === 'owner' ? `sorumluda ${durationText(t.ownerDays, t.atLeast === 'owner')}` : '',
    t.reviseCount > 0 || t.reviseDays > 0 ? `revizede ${durationText(t.reviseDays, t.atLeast === 'revise')} (${n(t.reviseCount)} kez)` : '',
    t.waitDays >= 1 || t.atLeast === 'wait' ? `atanmadan ${durationText(t.waitDays, t.atLeast === 'wait')}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Yayına alınanların ortalaması: "Ortalama: sorumluda 34 gün, revizede 6 gün · 3 / 4 makale revizeye girdi" */
export function averageTimes(cards: CardRef[]): string {
  const timed = cards.map((c) => c.times).filter((t): t is CardTimes => !!t);
  if (!timed.length) return '';
  const avg = (f: (t: CardTimes) => number): number => timed.reduce((a, t) => a + f(t), 0) / timed.length;
  const owner = durationText(avg((t) => t.ownerDays), timed.some((t) => t.atLeast === 'owner'));
  const revise = durationText(avg((t) => t.reviseDays), timed.some((t) => t.atLeast === 'revise'));
  const revised = timed.filter((t) => t.reviseCount > 0).length;
  return `Ortalama: sorumluda ${owner}, revizede ${revise} · ${n(revised)} / ${n(timed.length)} makale revizeye girdi`;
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

function bar(value: number, max: number, color: string): string {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  const cell = 'height:10px;font-size:0;line-height:0;border-radius:5px';
  if (pct === 0) return table(`<tr><td bgcolor="${C.track}" style="${cell};background:${C.track}">&nbsp;</td></tr>`);
  const rest = pct < 100 ? `<td style="font-size:0;line-height:0">&nbsp;</td>` : '';
  return table(
    `<tr><td width="${pct}%" bgcolor="${color}" style="${cell};background:${color}">&nbsp;</td>${rest}</tr>`,
    `background:${C.track};border-radius:5px`,
  );
}

const swatch = (color: string): string =>
  `<span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${color};margin-right:6px;vertical-align:middle"></span>`;

/** Ad + altında küçük açıklama | çubuk | sağda değer */
function metricRow(label: string, sub: string, value: number, max: number, color: string, right: string, dot?: string): string {
  return `<tr>
    <td width="42%" style="padding:7px 10px 7px 0;border-top:1px solid ${C.rule};vertical-align:middle">
      <div style="font:600 13px/1.35 ${FONT};color:${C.ink}">${dot ? swatch(dot) : ''}${esc(label)}</div>
      ${sub ? `<div style="font:400 12px/1.4 ${FONT};color:${C.muted};padding-top:2px">${sub}</div>` : ''}
    </td>
    <td style="padding:7px 0;border-top:1px solid ${C.rule};vertical-align:middle">${bar(value, max, color)}</td>
    <td width="56" align="right" style="padding:7px 0 7px 10px;border-top:1px solid ${C.rule};font:700 14px/1.35 ${FONT};color:${C.ink};white-space:nowrap;vertical-align:middle">${right}</td>
  </tr>`;
}

function sectionTitle(text: string, note?: string): string {
  return `<tr><td style="padding:26px 0 8px">
    <div style="font:700 12px/1.3 ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.muted}">${text}</div>
    ${note ? `<div style="font:400 12px/1.4 ${FONT};color:${C.faint};padding-top:2px">${note}</div>` : ''}
  </td></tr>`;
}

const emptyLine = (text: string): string =>
  `<tr><td style="padding:4px 0 2px;font:400 13px/1.5 ${FONT};color:${C.faint}">${text}</td></tr>`;

const noteLine = (html: string): string =>
  `<tr><td style="padding:8px 0 0;font:400 12px/1.5 ${FONT};color:${C.muted}">${html}</td></tr>`;

function chip(text: string, fg: string, bg: string): string {
  return `<span style="display:inline-block;padding:3px 8px;border-radius:10px;background:${bg};color:${fg};font:600 12px/1.2 ${FONT};white-space:nowrap">${esc(text)}</span>`;
}

function labelChips(card: CardRef): string {
  return card.labels
    .map(
      (l) =>
        `<span style="display:inline-block;margin:4px 4px 0 0;padding:2px 6px;border-radius:3px;background:${labelHex(l.color)};color:#172033;font:600 11px/1.3 ${FONT}">${esc(l.name)}</span>`,
    )
    .join('');
}

const people = (card: CardRef): string => (card.members.length ? card.members.join(', ') : 'Atanmamış');

function cardRow(card: CardRef, badge: string, showLabels: boolean, meta: string): string {
  const url = safeUrl(card.url);
  const name = url
    ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none;font-weight:600">${esc(card.name)}</a>`
    : `<span style="font-weight:600">${esc(card.name)}</span>`;
  return `<tr>
    <td style="padding:9px 10px 9px 0;border-top:1px solid ${C.rule};vertical-align:top">
      <div style="font:400 14px/1.4 ${FONT};color:${C.ink}">${name}</div>
      <div style="font:400 12px/1.4 ${FONT};color:${C.muted};padding-top:2px">${esc(meta)}</div>
      ${showLabels && card.labels.length ? `<div>${labelChips(card)}</div>` : ''}
    </td>
    <td align="right" style="padding:9px 0;border-top:1px solid ${C.rule};vertical-align:top;white-space:nowrap">${badge}</td>
  </tr>`;
}

function moreLine(hidden: number, boardUrl: string, brand: string): string {
  if (hidden <= 0) return '';
  const url = safeUrl(boardUrl);
  const text = `+ ${n(hidden)} makale daha`;
  return `<tr><td colspan="2" style="padding:8px 0 0;border-top:1px solid ${C.rule};font:400 13px/1.4 ${FONT}">${
    url ? `<a href="${esc(url)}" style="color:${brand};text-decoration:none">${text} — panoda görün</a>` : text
  }</td></tr>`;
}

function kpiTile(value: string, label: string, color: string, change = ''): string {
  return `<td class="kpi" width="25%" valign="top" style="padding:14px 12px 14px 0">
    <div style="font:700 28px/1.1 ${FONT};color:${color}">${value}</div>
    <div style="font:400 12px/1.35 ${FONT};color:${C.muted};padding-top:4px">${label}</div>
    ${change}
  </td>`;
}

/** "geçen haftaya göre", "geçen aya göre", "önceki 10 güne göre" */
export function compareLabel(days: number): string {
  if (days === 7) return 'geçen haftaya göre';
  if (days === 14) return 'önceki iki haftaya göre';
  if (days >= 28 && days <= 31) return 'geçen aya göre';
  return `önceki ${days} güne göre`;
}

/** Değişim oku. good: artışın iyi mi (up), kötü mü (down) yoksa nötr mü (none) olduğu. */
export function changeBadge(cur: number, prev: number, good: 'up' | 'down' | 'none', unit = ''): string {
  const d = cur - prev;
  if (d === 0) return `<div style="font:500 12px/1.3 ${FONT};color:${C.faint};padding-top:4px">= değişmedi</div>`;
  const up = d > 0;
  const color = good === 'none' ? C.muted : (good === 'up') === up ? C.green : C.red;
  return `<div style="font:600 12px/1.3 ${FONT};color:${color};padding-top:4px">${up ? '▲' : '▼'} ${n(Math.abs(d))}${unit}</div>`;
}

// ---------- bölümler ----------

function summary(t: Totals, prev: Totals | null, days: number, staleDays: number, usesDue: boolean): string {
  const ch = (cur: number, before: number | undefined, good: 'up' | 'down' | 'none'): string =>
    prev && before !== undefined ? changeBadge(cur, before, good) : '';
  const advanced = t.advanced ?? 0;
  const returned = t.returned ?? 0;
  const tiles = [
    kpiTile(n(t.completed), 'Yayına alınan makale', t.completed ? C.green : C.ink, ch(t.completed, prev?.completed, 'up')),
    kpiTile(n(advanced), 'Aşama ilerleyen makale', C.ink, ch(advanced, prev?.advanced, 'up')),
    kpiTile(n(returned), 'Revizyona dönen', C.ink, ch(returned, prev?.returned, 'none')),
    kpiTile(n(t.stale), `${n(staleDays)}+ gündür aynı aşamada`, t.stale ? C.amber : C.ink, ch(t.stale, prev?.stale, 'down')),
  ].join('');
  const facts = [
    `Hatta ${n(t.active)} makale`,
    `yayında toplam ${n(t.done)}`,
    `${n(t.created)} yeni eklendi`,
    `${n(t.unassigned)} atanmamış`,
    ...(usesDue ? [`${n(t.overdue)} geciken`, `${n(t.dueSoon)} yaklaşan teslim`] : []),
  ].join(' &nbsp;·&nbsp; ');
  const note = prev ? `<div style="font:400 12px/1.5 ${FONT};color:${C.faint}">Oklar ${compareLabel(days)} değişimi gösterir.</div>` : '';
  return `${table(`<tr>${tiles}</tr>`)}
    <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding:2px 0 2px">${facts}</div>${note}`;
}

/** Aşama satırının alt bilgisi: dönemdeki giriş/çıkış, bekleme ortancası, bekleme sınırını aşanlar */
function stageMeta(s: StageStat): string {
  const parts: string[] = [];
  if (s.entered || s.left) parts.push(`bu dönem +${n(s.entered)} / −${n(s.left)}`);
  if (s.medianDays !== null) parts.push(`ortanca ${daysText(s.medianDays, s.medianAtLeast)}`);
  if (s.stale) parts.push(`<span style="color:${C.amber};font-weight:600">${n(s.stale)} bekleyen</span>`);
  // Parçalar dar ekranda bölünmeden alt satıra geçsin
  return parts.length ? parts.map((p) => `<span style="white-space:nowrap">${p}</span>`).join(' · ') : 'bu dönem hareket yok';
}

/** Ortanca bekleme karşılaştırması: "90+" değerler daha uzun sayılır */
const waitKey = (s: StageStat): number => (s.medianDays ?? -1) + (s.medianAtLeast ? 0.5 : 0);

function pipelineSection(s: BoardStats, brand: string): string[] {
  const rows: string[] = [sectionTitle('Yayın hattı', 'Aşamalar panodaki liste sırasıyla · bu dönem giren / çıkan · aşamada bekleme ortancası')];
  const working = s.stages.filter((x) => !x.done);
  const done = s.stages.filter((x) => x.done);
  if (!s.stages.length) return [...rows, emptyLine('Panoda açık liste yok.')];

  const max = Math.max(...working.map((x) => x.count), 1);
  const body = working.map((x) => metricRow(x.name, stageMeta(x), x.count, max, brand, n(x.count))).join('');
  const finish = done
    .map(
      (x) => `<tr>
        <td colspan="2" style="padding:9px 10px 9px 0;border-top:1px solid ${C.rule};font:600 13px/1.35 ${FONT};color:${C.green}">✓ ${esc(x.name)}
          ${x.entered ? `<span style="font-weight:400;color:${C.muted}"> · bu dönem +${n(x.entered)}</span>` : ''}
          ${x.left ? `<span style="font-weight:400;color:${C.muted}"> · ${n(x.left)} yayından geri çekildi</span>` : ''}</td>
        <td width="56" align="right" style="padding:9px 0 9px 10px;border-top:1px solid ${C.rule};font:700 14px/1.35 ${FONT};color:${C.green};white-space:nowrap">${n(x.count)}</td>
      </tr>`,
    )
    .join('');
  rows.push(`<tr><td>${table(body + finish)}</td></tr>`);

  const busiest = [...working].sort((a, b) => b.count - a.count)[0];
  const slowest = working.filter((x) => x.count >= 2 && x.medianDays !== null).sort((a, b) => waitKey(b) - waitKey(a))[0];
  const insights = [
    busiest && busiest.count > 0 ? `En kalabalık aşama: <strong style="color:${C.ink}">${esc(busiest.name)}</strong> (${n(busiest.count)})` : '',
    slowest && slowest.medianDays ? `En uzun bekleyen: <strong style="color:${C.ink}">${esc(slowest.name)}</strong> (ortanca ${daysText(slowest.medianDays, slowest.medianAtLeast)})` : '',
  ].filter(Boolean);
  if (insights.length) rows.push(noteLine(insights.join(' &nbsp;·&nbsp; ')));
  return rows;
}

function seriesSection(s: BoardStats): string[] {
  const rows: string[] = [sectionTitle('Seriler', 'Etiketlere göre · çubuk: serinin yayındaki payı')];
  const named = s.series.filter((x) => x.key !== NO_LABEL);
  if (!named.length) {
    rows.push(emptyLine(s.series.length ? 'Kartlarda etiket yok; seri dökümü için kartlara seri etiketi ekleyin.' : 'Hatta ya da yayında makale yok.'));
    return rows;
  }
  const body = s.series
    .map((x) => {
      const sub = [
        `${n(x.done)} yayında`,
        `${n(x.active)} hatta`,
        x.completed ? `<span style="color:${C.green};font-weight:600">bu dönem +${n(x.completed)}</span>` : '',
        x.topStage ? `en çok: ${esc(x.topStage.name)} (${n(x.topStage.count)})` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return metricRow(x.name, sub, x.done, x.done + x.active, labelHex(x.color), `%${x.progressPct}`, labelHex(x.color));
    })
    .join('');
  rows.push(`<tr><td>${table(body)}</td></tr>`);
  return rows;
}

function membersSection(s: BoardStats): string[] {
  const rows: string[] = [sectionTitle('Kişi bazında', 'Birden çok kişiye atanmış makale her birinde sayılır')];
  if (!s.members.length) return [...rows, emptyLine('Kimseye atanmış makale yok.')];
  const cols: { title: string; value: (m: BoardStats['members'][number]) => number; color: string }[] = [
    { title: 'Hatta', value: (m) => m.active, color: C.ink },
    { title: 'İlerleyen', value: (m) => m.advanced, color: C.ink },
    { title: 'Yayınlanan', value: (m) => m.completed, color: C.green },
    { title: 'Bekleyen', value: (m) => m.stale, color: C.amber },
    ...(s.usesDue ? [{ title: 'Geciken', value: (m: BoardStats['members'][number]) => m.overdue, color: C.red }] : []),
  ];
  const th = (t: string, align = 'right'): string =>
    `<th align="${align}" style="padding:0 0 6px 6px;font:600 10px/1.3 ${FONT};letter-spacing:.03em;text-transform:uppercase;color:${C.faint}">${t}</th>`;
  const td = (v: number, color: string): string =>
    `<td width="66" align="right" style="padding:7px 0 7px 6px;border-top:1px solid ${C.rule};font:600 13px/1.3 ${FONT};color:${v ? color : C.faint}">${n(v)}</td>`;
  rows.push(`<tr><td>${table(
    `<tr>${th('Kişi', 'left')}${cols.map((c) => th(c.title)).join('')}</tr>` +
      s.members
        .map(
          (m) => `<tr>
            <td style="padding:7px 10px 7px 0;border-top:1px solid ${C.rule};font:400 13px/1.3 ${FONT};color:${m.id === UNASSIGNED ? C.muted : C.ink}">${esc(m.name)}</td>
            ${cols.map((c) => td(c.value(m), c.color)).join('')}
          </tr>`,
        )
        .join(''),
  )}</td></tr>`);
  return rows;
}

function boardSection(s: BoardStats, brand: string, d: ReturnType<typeof dates>, multi: boolean, limits: ListLimits): string {
  const rows: string[] = [];
  const url = safeUrl(s.board.url);
  const total = s.totals.active + s.totals.done;

  // Başlık + yayındaki pay
  rows.push(`<tr><td style="padding:${multi ? '28px' : '8px'} 0 0">
    <div style="font:700 19px/1.3 ${FONT};color:${C.ink}">${
      url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(s.board.name)}</a>` : esc(s.board.name)
    }</div>
    <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding:4px 0 8px">Yayında: <strong style="color:${C.ink}">${n(s.totals.done)}</strong> / ${n(total)} makale (%${s.totals.progressPct})</div>
    ${bar(s.totals.done, total, C.green)}
  </td></tr>`);
  if (multi || limits.sections === 'summary') {
    rows.push(`<tr><td style="padding:10px 0 0;font:400 13px/1.5 ${FONT};color:${C.muted}">${[
      `${n(s.totals.completed)} yayına alındı`,
      `${n(s.totals.advanced ?? 0)} ilerledi`,
      `${n(s.totals.returned ?? 0)} revizyona döndü`,
      `${n(s.totals.stale)} bekleyen`,
    ].join(' &nbsp;·&nbsp; ')}</td></tr>`);
  }
  if (limits.sections === 'summary') {
    if (url) rows.push(`<tr><td style="padding:6px 0 0;font:400 13px/1.5 ${FONT}"><a href="${esc(url)}" style="color:${brand};text-decoration:none">Ayrıntılar panoda →</a></td></tr>`);
    return table(rows.join(''));
  }

  rows.push(...pipelineSection(s, brand));
  rows.push(...seriesSection(s));
  rows.push(...membersSection(s));

  // Kart listeleri
  const list = (
    title: string,
    note: string | undefined,
    cards: CardRef[],
    limit: number,
    badge: (c: CardRef) => string,
    meta: (c: CardRef) => string,
    empty: string,
  ): void => {
    rows.push(sectionTitle(`${title} (${n(cards.length)})`, note));
    if (!cards.length) {
      rows.push(emptyLine(empty));
      return;
    }
    rows.push(`<tr><td>${table(
      cards.slice(0, limit).map((c) => cardRow(c, badge(c), limits.labels, meta(c))).join('') + moreLine(cards.length - limit, s.board.url, brand),
    )}</td></tr>`);
  };
  const where = (c: CardRef): string => [c.listName, people(c)].filter(Boolean).join(' · ');

  list(
    'Bu dönem yayına alınanlar',
    s.completed.length ? averageTimes(s.completed) : undefined,
    s.completed,
    limits.completed,
    (c) => chip(c.completedAt ? d.day(c.completedAt) : 'Yayında', C.green, C.greenSoft),
    (c) => [people(c), timesText(c.times)].filter(Boolean).join(' · '),
    'Bu dönemde yayına alınan makale yok.',
  );
  list(
    'Sorumluda geçen süre',
    `Hattaki makaleler · kart kişiye atanmışken geçen toplam süre, en uzun önce · ${
      s.reviseListNames.length ? 'revizede geçen süre sayılmaz; kart revizeden dönünce süre kaldığı yerden devam eder' : 'revize listesi tanımlı değil'
    }`,
    s.durations,
    limits.durations,
    (c) => chip(durationText(c.times?.ownerDays ?? 0, c.times?.atLeast === 'owner'), C.ink, C.slateSoft),
    (c) => {
      const t = c.times;
      // Sorumlu süresi rozette; altta revize ve atanmadan geçen süre
      const rest = t ? timesText({ ...t, ownerDays: 0, atLeast: t.atLeast === 'owner' ? undefined : t.atLeast }) : '';
      return [c.listName, people(c), rest].filter(Boolean).join(' · ');
    },
    'Hatta sorumluya atanmış makale yok.',
  );
  list(
    'Revizyona dönenler',
    'Bu dönem önceki bir aşamaya geri gönderilen makaleler',
    s.returned,
    limits.returned,
    (c) => chip(c.returnedAt ? d.day(c.returnedAt) : 'Geri döndü', C.muted, C.slateSoft),
    (c) => [`${c.returnedFrom ?? ''} → ${c.listName}`, people(c)].join(' · '),
    'Bu dönem geri gönderilen makale yok.',
  );
  list(
    'Uzun süredir aynı aşamada',
    `${n(s.staleDays)} gün ya da daha uzun süredir aşama değiştirmeyen makaleler · yayına en yakın aşamadakiler önce`,
    s.stale,
    limits.stale,
    (c) => chip(daysText(c.daysInStage ?? 0, c.daysInStageAtLeast), C.amber, C.amberSoft),
    where,
    'Uzun süredir aynı aşamada bekleyen makale yok.',
  );
  if (s.usesDue) {
    list(
      'Teslim tarihi geçenler',
      undefined,
      s.overdue,
      limits.overdue,
      (c) => chip(c.daysLate ? `${n(c.daysLate)} gün gecikti` : 'Bugün gecikti', C.red, C.redSoft),
      where,
      'Teslim tarihi geçen makale yok.',
    );
    list(
      'Yaklaşan teslimler',
      undefined,
      s.dueSoon,
      limits.dueSoon,
      (c) => chip(c.daysLeft === 0 ? 'Bugün' : c.daysLeft === 1 ? 'Yarın' : `${n(c.daysLeft ?? 0)} gün kaldı`, C.amber, C.amberSoft),
      where,
      'Önümüzdeki günlerde teslim tarihi olan makale yok.',
    );
  }

  return table(rows.join(''));
}

// ---------- düz metin sürümü ----------

function textVersion(stats: BoardStats[], meta: RenderMeta, t: Totals, range: string): string {
  const lines: string[] = [`${meta.title}${meta.demo ? ' (örnek veri)' : ''}`, range, ''];
  const p = meta.previous;
  const was = (v: number | undefined): string => (p && v !== undefined ? ` (önceki dönem: ${v})` : '');
  lines.push(
    `Yayına alınan makale: ${t.completed}${was(p?.completed)}`,
    `Aşama ilerleyen makale: ${t.advanced ?? 0}${was(p?.advanced)}`,
    `Revizyona dönen: ${t.returned ?? 0}${was(p?.returned)}`,
    `Uzun süredir aynı aşamada: ${t.stale}${was(p?.stale)}`,
    `Hatta: ${t.active} · Yayında toplam: ${t.done} · Yeni eklenen: ${t.created} · Atanmamış: ${t.unassigned}`,
  );
  for (const s of stats) {
    lines.push('', `== ${s.board.name} (${s.board.url}) ==`, '', 'Yayın hattı:');
    for (const x of s.stages) {
      const wait = x.medianDays !== null ? `, ortanca ${daysText(x.medianDays, x.medianAtLeast)}` : '';
      lines.push(`- ${x.name}: ${x.count}${x.entered || x.left ? ` (bu dönem +${x.entered} / -${x.left}${wait})` : wait ? ` (${wait.slice(2)})` : ''}`);
    }
    if (s.completed.length) {
      lines.push('', 'Bu dönem yayına alınanlar:');
      for (const c of s.completed.slice(0, LIMIT_LEVELS[0]!.completed)) {
        lines.push(`- ${c.name} (${[people(c), timesText(c.times)].filter(Boolean).join(' · ')}) ${c.url}`.trimEnd());
      }
    }
    if (s.durations.length) {
      lines.push('', 'Sorumluda geçen süre (hattaki makaleler, revize hariç):');
      for (const c of s.durations.slice(0, LIMIT_LEVELS[0]!.durations)) {
        lines.push(`- ${c.name} — ${c.listName}, ${timesText(c.times)} (${people(c)}) ${c.url}`.trimEnd());
      }
    }
    if (s.stale.length) {
      lines.push('', `${s.staleDays}+ gündür aynı aşamada:`);
      for (const c of s.stale.slice(0, LIMIT_LEVELS[0]!.stale)) {
        lines.push(`- ${c.name} — ${c.listName}, ${daysText(c.daysInStage ?? 0, c.daysInStageAtLeast)} (${people(c)}) ${c.url}`.trimEnd());
      }
    }
    if (s.members.length) {
      lines.push('', 'Kişi bazında (hatta / ilerleyen / yayınlanan / bekleyen):');
      for (const m of s.members) lines.push(`- ${m.name}: ${m.active} / ${m.advanced} / ${m.completed} / ${m.stale}`);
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

export function renderReport(stats: BoardStats[], meta: RenderMeta, level = 0): RenderedReport {
  const limits = LIMIT_LEVELS[Math.min(level, LIMIT_LEVELS.length - 1)]!;
  const d = dates(meta.timezone);
  const brand = meta.brandColor;
  const onBrand = textOn(brand);
  const t = sumTotals(stats);
  const first = stats[0];
  const range = first ? d.range(first.period.start, first.period.end) : d.day(meta.generatedAt);
  const boards = stats.map((s) => s.board.name).join(', ');
  const multi = stats.length > 1;
  const staleDays = first?.staleDays ?? 14;
  const usesDue = stats.some((s) => s.usesDue);

  const subject = `${meta.title}: ${range} · ${t.completed} yayına alındı, ${t.advanced ?? 0} aşama ilerledi${meta.demo ? ' (örnek)' : ''}`;
  const preheader = `${t.completed} makale yayına alındı, ${t.advanced ?? 0} makale aşama ilerledi, ${t.returned ?? 0} makale revizyona döndü. Hatta ${t.active} makale var.`;
  const doneNames = [...new Set(stats.flatMap((s) => s.doneListNames))];
  const ignoredNames = [...new Set(stats.flatMap((s) => s.ignoredListNames))];
  // Eski arşiv kayıtlarında revize listesi bilgisi yoktur
  const reviseNames = [...new Set(stats.flatMap((s) => s.reviseListNames ?? []))];
  const templates = stats.reduce((a, s) => a + s.excluded.templates, 0);
  const separators = stats.reduce((a, s) => a + s.excluded.separators, 0);
  const skipped = [templates && `${n(templates)} şablon`, separators && `${n(separators)} bölüm başlığı kartı`].filter(Boolean);

  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(meta.title)}</title>
<style>
  @media (max-width: 540px) {
    .wrap { padding: 20px 16px !important; }
    .kpi { display: inline-block !important; width: 50% !important; box-sizing: border-box !important; vertical-align: top; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page}">${esc(preheader)}</div>
${table(`<tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;border-collapse:separate;background:${C.card};border-radius:12px;overflow:hidden">
    <tr><td bgcolor="${brand}" style="background:${brand};padding:24px 28px" class="wrap">
      <div style="font:600 12px/1.3 ${FONT};letter-spacing:.08em;text-transform:uppercase;color:${onBrand};opacity:.85">${esc(range)}${meta.demo ? ' · örnek veri' : ''}</div>
      <div style="font:700 24px/1.25 ${FONT};color:${onBrand};padding-top:6px">${esc(meta.title)}</div>
      <div style="font:400 14px/1.4 ${FONT};color:${onBrand};opacity:.9;padding-top:4px">${esc(boards)}</div>
    </td></tr>
    <tr><td class="wrap" style="padding:16px 28px 28px">
      ${summary(t, meta.previous ?? null, meta.periodDays ?? first?.period.days ?? 7, staleDays, usesDue)}
      ${stats.map((s) => boardSection(s, brand, d, multi, limits)).join(`<div style="height:1px;background:${C.rule};margin:28px 0 0"></div>`)}
    </td></tr>
    <tr><td class="wrap" style="padding:18px 28px 24px;border-top:1px solid ${C.rule};font:400 12px/1.55 ${FONT};color:${C.faint}">
      Bu rapor ${esc(d.stamp(meta.generatedAt))} tarihinde Trello verilerinden otomatik oluşturuldu.
      Dönem: son ${n(first?.period.days ?? 0)} gün.
      ${doneNames.length ? `Yayında sayılan listeler: ${esc(doneNames.join(', '))}.` : 'Uyarı: hiçbir liste "yayında/tamamlandı" olarak eşleşmedi; Rapor ayarlarındaki "Yayında sayılan listeler"i kontrol edin.'}
      ${ignoredNames.length ? `Rapor dışı listeler: ${esc(ignoredNames.join(', '))}.` : ''}
      ${skipped.length ? `Sayılmayan: ${skipped.join(', ')}.` : ''}
      Süreler son ${n(first?.historyDays ?? 90)} günün kart hareketlerinden hesaplanır; daha eskiye uzananlar "+" ile alt sınır olarak gösterilir.
      Sorumluda geçen süre: kart bir kişiye atanmışken revize ve yayın listeleri dışında geçen süre.
      ${reviseNames.length ? `Revize sayılan listeler: ${esc(reviseNames.join(', '))}.` : 'Revize sayılan liste yok; Rapor ayarlarındaki "Revize listeleri"ni kontrol edin.'}
      ${level > 0 ? 'E-posta boyut sınırı nedeniyle makale listeleri kısaltıldı; tamamı Trello panolarında.' : ''}
    </td></tr>
  </table>
</td></tr>`, `background:${C.page}`)}
</body>
</html>`;

  return { subject, html: minifyHtml(html), text: textVersion(stats, meta, t, range) };
}
