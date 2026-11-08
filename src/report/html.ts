import { sumTotals, type BoardStats, type CardRef, type Totals } from './analyze.ts';

/**
 * E-posta şablonu. E-posta istemcileri (Gmail, Outlook, iOS Mail) dış CSS, web fontu ve SVG'yi
 * güvenilir biçimde göstermediği için tablo tabanlı düzen, satır içi stiller ve tablo hücresinden
 * çizilen çubuk grafikler kullanılır. Görsel dosya üretmeye gerek kalmaz.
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
  overdue: number;
  dueSoon: number;
  completed: number;
  stale: number;
  /** Kartların altındaki etiket rozetleri */
  labels: boolean;
  /** full: pano başına tüm bölümler · summary: yalnızca ilerleme ve temel sayılar (çok pano) */
  sections: 'full' | 'summary';
}

export const LIMIT_LEVELS: readonly ListLimits[] = [
  { overdue: 10, dueSoon: 10, completed: 15, stale: 10, labels: true, sections: 'full' },
  { overdue: 6, dueSoon: 6, completed: 8, stale: 5, labels: true, sections: 'full' },
  { overdue: 4, dueSoon: 4, completed: 5, stale: 3, labels: false, sections: 'full' },
  { overdue: 3, dueSoon: 2, completed: 3, stale: 2, labels: false, sections: 'full' },
  // Kart adları yerine yalnızca sayılar ve "panoda görün" bağlantısı
  { overdue: 0, dueSoon: 0, completed: 0, stale: 0, labels: false, sections: 'full' },
  // Son kademe (çok pano): pano başına özet; ayrıntı panelde ve Trello'da
  { overdue: 0, dueSoon: 0, completed: 0, stale: 0, labels: false, sections: 'summary' },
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

function barRow(label: string, value: number, max: number, color: string, right: string, swatch?: string): string {
  const dot = swatch
    ? `<span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${swatch};margin-right:6px;vertical-align:middle"></span>`
    : '';
  return `<tr>
    <td width="38%" style="padding:5px 10px 5px 0;font:400 13px/1.35 ${FONT};color:${C.ink};vertical-align:middle">${dot}${esc(label)}</td>
    <td style="padding:5px 0;vertical-align:middle">${bar(value, max, color)}</td>
    <td width="64" align="right" style="padding:5px 0 5px 10px;font:600 13px/1.35 ${FONT};color:${C.ink};white-space:nowrap;vertical-align:middle">${right}</td>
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

function cardRow(card: CardRef, badge: string, showLabels: boolean): string {
  const url = safeUrl(card.url);
  const name = url
    ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none;font-weight:600">${esc(card.name)}</a>`
    : `<span style="font-weight:600">${esc(card.name)}</span>`;
  const people = card.members.length ? card.members.join(', ') : 'Atanmamış';
  const meta = [card.listName, people].filter(Boolean).map(esc).join(' · ');
  return `<tr>
    <td style="padding:9px 10px 9px 0;border-top:1px solid ${C.rule};vertical-align:top">
      <div style="font:400 14px/1.4 ${FONT};color:${C.ink}">${name}</div>
      <div style="font:400 12px/1.4 ${FONT};color:${C.muted};padding-top:2px">${meta}</div>
      ${showLabels && card.labels.length ? `<div>${labelChips(card)}</div>` : ''}
    </td>
    <td align="right" style="padding:9px 0;border-top:1px solid ${C.rule};vertical-align:top;white-space:nowrap">${badge}</td>
  </tr>`;
}

function moreLine(hidden: number, boardUrl: string, brand: string): string {
  if (hidden <= 0) return '';
  const url = safeUrl(boardUrl);
  const text = `+ ${n(hidden)} kart daha`;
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

function summary(t: Totals, prev: Totals | null, days: number): string {
  const ch = (cur: number, before: number | undefined, good: 'up' | 'down' | 'none', unit = ''): string =>
    prev && before !== undefined ? changeBadge(cur, before, good, unit) : '';
  const tiles = [
    kpiTile(n(t.completed), 'Bu dönem tamamlanan', t.completed ? C.green : C.ink, ch(t.completed, prev?.completed, 'up')),
    kpiTile(n(t.created), 'Yeni açılan kart', C.ink, ch(t.created, prev?.created, 'none')),
    kpiTile(n(t.overdue), 'Geciken görev', t.overdue ? C.red : C.ink, ch(t.overdue, prev?.overdue, 'down')),
    kpiTile(`%${t.progressPct}`, 'Genel ilerleme', C.ink, ch(t.progressPct, prev?.progressPct, 'up', ' puan')),
  ].join('');
  const facts = [
    `${n(t.active)} açık iş`,
    `${n(t.dueSoon)} yaklaşan teslim`,
    `${n(t.unassigned)} atanmamış`,
    `${n(t.stale)} bekleyen`,
  ].join(' &nbsp;·&nbsp; ');
  const note = prev ? `<div style="font:400 12px/1.5 ${FONT};color:${C.faint}">Oklar ${compareLabel(days)} değişimi gösterir.</div>` : '';
  return `${table(`<tr>${tiles}</tr>`)}
    <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding:2px 0 2px">${facts}</div>${note}`;
}

function boardSection(s: BoardStats, brand: string, d: ReturnType<typeof dates>, multi: boolean, limits: ListLimits): string {
  const rows: string[] = [];
  const url = safeUrl(s.board.url);
  const total = s.totals.active + s.totals.done;

  // Başlık + ilerleme
  rows.push(`<tr><td style="padding:${multi ? '28px' : '8px'} 0 0">
    <div style="font:700 19px/1.3 ${FONT};color:${C.ink}">${
      url ? `<a href="${esc(url)}" style="color:${C.ink};text-decoration:none">${esc(s.board.name)}</a>` : esc(s.board.name)
    }</div>
    <div style="font:400 13px/1.5 ${FONT};color:${C.muted};padding:4px 0 8px">İlerleme: <strong style="color:${C.ink}">%${s.totals.progressPct}</strong> — ${n(s.totals.done)} / ${n(total)} kart tamamlanan listelerde</div>
    ${bar(s.totals.done, total, brand)}
  </td></tr>`);
  if (multi || limits.sections === 'summary') {
    rows.push(`<tr><td style="padding:10px 0 0;font:400 13px/1.5 ${FONT};color:${C.muted}">${[
      `${n(s.totals.completed)} tamamlandı`,
      `${n(s.totals.created)} yeni`,
      `${n(s.totals.overdue)} gecikmede`,
      `${n(s.totals.dueSoon)} yaklaşan`,
      `${n(s.totals.unassigned)} atanmamış`,
    ].join(' &nbsp;·&nbsp; ')}</td></tr>`);
  }
  if (limits.sections === 'summary') {
    if (url) rows.push(`<tr><td style="padding:6px 0 0;font:400 13px/1.5 ${FONT}"><a href="${esc(url)}" style="color:${brand};text-decoration:none">Ayrıntılar panoda →</a></td></tr>`);
    return table(rows.join(''));
  }

  // Liste dağılımı
  rows.push(sectionTitle('Listelere göre kartlar'));
  if (s.lists.length) {
    const max = Math.max(...s.lists.map((l) => l.count), 1);
    rows.push(`<tr><td>${table(
      s.lists.map((l) => barRow(l.name, l.count, max, l.done ? C.green : brand, n(l.count))).join(''),
    )}</td></tr>`);
  } else rows.push(emptyLine('Panoda açık liste yok.'));

  // Etiket dağılımı
  rows.push(sectionTitle('Etiketlere göre iş dağılımı', 'Açık kartlar · parantez içinde bu dönem tamamlananlar'));
  if (s.labels.length) {
    const max = Math.max(...s.labels.map((l) => l.open), 1);
    rows.push(`<tr><td>${table(
      s.labels
        .map((l) =>
          barRow(l.name, l.open, max, labelHex(l.color), `${n(l.open)}${l.completed ? ` <span style="color:${C.green};font-weight:400">(+${n(l.completed)})</span>` : ''}`, labelHex(l.color)),
        )
        .join(''),
    )}</td></tr>`);
  } else rows.push(emptyLine('Açık ya da bu dönem tamamlanan kart yok.'));

  // Kişi bazlı iş yükü
  rows.push(sectionTitle('Kişi bazlı iş yükü'));
  if (s.members.length) {
    const max = Math.max(...s.members.map((m) => m.open), 1);
    const th = (t: string, align = 'right'): string =>
      `<th align="${align}" style="padding:0 0 6px;font:600 11px/1.3 ${FONT};letter-spacing:.04em;text-transform:uppercase;color:${C.faint}">${t}</th>`;
    const td = (v: number, color: string): string =>
      `<td width="72" align="right" style="padding:7px 0;border-top:1px solid ${C.rule};font:600 13px/1.3 ${FONT};color:${v ? color : C.faint}">${n(v)}</td>`;
    rows.push(`<tr><td>${table(
      `<tr>${th('Kişi', 'left')}${th('')}${th('Açık')}${th('Geciken')}${th('Biten')}</tr>` +
        s.members
          .map(
            (m) => `<tr>
              <td style="padding:7px 10px 7px 0;border-top:1px solid ${C.rule};font:400 13px/1.3 ${FONT};color:${m.id === '__none__' ? C.muted : C.ink}">${esc(m.name)}</td>
              <td width="28%" style="padding:7px 4px;border-top:1px solid ${C.rule}">${bar(m.open, max, brand)}</td>
              ${td(m.open, C.ink)}${td(m.overdue, C.red)}${td(m.completed, C.green)}
            </tr>`,
          )
          .join(''),
    )}</td></tr>`);
  } else rows.push(emptyLine('Kimseye atanmış açık iş yok.'));

  // Kart listeleri
  const list = (
    title: string,
    note: string | undefined,
    cards: CardRef[],
    limit: number,
    badge: (c: CardRef) => string,
    empty: string,
  ): void => {
    rows.push(sectionTitle(`${title} (${n(cards.length)})`, note));
    if (!cards.length) {
      rows.push(emptyLine(empty));
      return;
    }
    rows.push(`<tr><td>${table(
      cards.slice(0, limit).map((c) => cardRow(c, badge(c), limits.labels)).join('') + moreLine(cards.length - limit, s.board.url, brand),
    )}</td></tr>`);
  };

  list(
    'Geciken görevler',
    undefined,
    s.overdue,
    limits.overdue,
    (c) => chip(c.daysLate ? `${n(c.daysLate)} gün gecikti` : 'Bugün gecikti', C.red, C.redSoft),
    'Geciken görev yok.',
  );
  list(
    'Yaklaşan teslimler',
    undefined,
    s.dueSoon,
    limits.dueSoon,
    (c) =>
      chip(
        c.daysLeft === 0 ? 'Bugün' : c.daysLeft === 1 ? 'Yarın' : `${n(c.daysLeft ?? 0)} gün kaldı`,
        C.amber,
        C.amberSoft,
      ),
    'Önümüzdeki günlerde teslim tarihi olan açık iş yok.',
  );
  list(
    'Bu dönem tamamlananlar',
    undefined,
    s.completed,
    limits.completed,
    (c) => chip(c.completedAt ? d.day(c.completedAt) : 'Tamamlandı', C.green, C.greenSoft),
    'Bu dönemde tamamlanan listeye taşınan kart yok.',
  );
  list(
    'Bekleyen işler',
    'Uzun süredir hiçbir hareket görmemiş açık kartlar',
    s.stale,
    limits.stale,
    (c) => chip(`${n(c.idleDays ?? 0)} gündür hareketsiz`, C.muted, C.slateSoft),
    'Uzun süredir bekleyen iş yok.',
  );

  return table(rows.join(''));
}

// ---------- düz metin sürümü ----------

function textVersion(stats: BoardStats[], meta: RenderMeta, t: Totals, range: string): string {
  const lines: string[] = [`${meta.title}${meta.demo ? ' (örnek veri)' : ''}`, range, ''];
  const p = meta.previous;
  const was = (v: number | undefined, prefix = ''): string => (p && v !== undefined ? ` (önceki dönem: ${prefix}${v})` : '');
  lines.push(
    `Bu dönem tamamlanan: ${t.completed}${was(p?.completed)}`,
    `Yeni açılan kart: ${t.created}${was(p?.created)}`,
    `Geciken görev: ${t.overdue}${was(p?.overdue)}`,
    `Genel ilerleme: %${t.progressPct}${was(p?.progressPct, '%')}`,
    `Açık iş: ${t.active} · Yaklaşan teslim: ${t.dueSoon} · Atanmamış: ${t.unassigned} · Bekleyen: ${t.stale}`,
  );
  for (const s of stats) {
    lines.push('', `== ${s.board.name} (${s.board.url}) ==`, `İlerleme: %${s.totals.progressPct}`);
    if (s.overdue.length) {
      lines.push('', 'Geciken görevler:');
      for (const c of s.overdue.slice(0, LIMIT_LEVELS[0]!.overdue)) {
        lines.push(`- ${c.name} — ${c.daysLate ? `${c.daysLate} gün gecikti` : 'bugün gecikti'} (${c.members.join(', ') || 'atanmamış'}) ${c.url}`);
      }
    }
    if (s.members.length) {
      lines.push('', 'Kişi bazlı (açık / geciken / biten):');
      for (const m of s.members) lines.push(`- ${m.name}: ${m.open} / ${m.overdue} / ${m.completed}`);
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

  const subject = `${meta.title}: ${range} · ${t.completed} tamamlandı, ${t.overdue} gecikmede${meta.demo ? ' (örnek)' : ''}`;
  const preheader = `${t.completed} iş tamamlandı, ${t.created} yeni kart açıldı, ${t.overdue} görev gecikmede. İlerleme %${t.progressPct}.`;
  const doneNames = [...new Set(stats.flatMap((s) => s.doneListNames))];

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
      ${summary(t, meta.previous ?? null, meta.periodDays ?? first?.period.days ?? 7)}
      ${stats.map((s) => boardSection(s, brand, d, multi, limits)).join(`<div style="height:1px;background:${C.rule};margin:28px 0 0"></div>`)}
    </td></tr>
    <tr><td class="wrap" style="padding:18px 28px 24px;border-top:1px solid ${C.rule};font:400 12px/1.55 ${FONT};color:${C.faint}">
      Bu rapor ${esc(d.stamp(meta.generatedAt))} tarihinde Trello verilerinden otomatik oluşturuldu.
      Dönem: son ${n(first?.period.days ?? 0)} gün.
      ${doneNames.length ? `Tamamlanmış sayılan listeler: ${esc(doneNames.join(', '))}.` : 'Uyarı: hiçbir liste "tamamlandı" olarak eşleşmedi; DONE_LIST_NAMES ayarını kontrol edin.'}
      ${level > 0 ? 'E-posta boyut sınırı nedeniyle kart listeleri kısaltıldı; tamamı Trello panolarında.' : ''}
    </td></tr>
  </table>
</td></tr>`, `background:${C.page}`)}
</body>
</html>`;

  return { subject, html: minifyHtml(html), text: textVersion(stats, meta, t, range) };
}
