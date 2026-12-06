import type { Config } from './config.ts';

/**
 * Zamanlama: gönderim günü mü, dönem kaç gün, sonraki gönderim ne zaman?
 * Hepsi rapor saat dilimindeki takvim gününe göre hesaplanır.
 */
const DAY = 86_400_000;

export const WEEKDAY_NAMES = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const SHORT_DAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export interface LocalDate {
  year: number;
  month: number;
  day: number;
  hour: number;
  /** 1 = Pazartesi … 7 = Pazar */
  weekday: number;
}

export function localDate(d: Date, timezone: string): LocalDate {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      hourCycle: 'h23',
      weekday: 'short',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { year: +p.year!, month: +p.month!, day: +p.day!, hour: +p.hour!, weekday: SHORT_DAYS[p.weekday!] ?? 1 };
}

/** t anında saat diliminin UTC'den farkı (ms; İstanbul için +3 saat) */
function zoneOffset(t: number, timezone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - Math.floor(t / 1000) * 1000;
}

/** Takvim gününün (UTC gece yarısı olarak verilen) saat dilimindeki 00:00 anı; yaz saati geçişinde ikinci adım düzeltir */
function localMidnight(utcDay: number, timezone: string): number {
  const first = utcDay - zoneOffset(utcDay, timezone);
  return utcDay - zoneOffset(first, timezone);
}

export type WriterWeek = 'current' | 'previous';

/**
 * Yazar hedeflerinin haftası (kullanıcı kararı 2026-12-01): Pazartesi 00:00 – Pazar 24:00, rapor saat diliminde.
 * current: bu hafta (Pazartesi 00:00'dan şimdiye; Pazartesi gelince sıfırlanır; panel). previous: biten hafta (önceki
 * Pazartesi 00:00 – bu Pazartesi 00:00, bitiş hariç; Pazartesi giden e-posta).
 */
export function writerWeek(now: Date, timezone: string, week: WriterWeek): { start: number; end: number } {
  const t = localDate(now, timezone);
  const monday = Date.UTC(t.year, t.month - 1, t.day - (t.weekday - 1));
  const thisWeek = localMidnight(monday, timezone);
  return week === 'current' ? { start: thisWeek, end: now.getTime() } : { start: localMidnight(monday - 7 * DAY, timezone), end: thisWeek };
}

/** Bir hafta başlangıcından (Pazartesi 00:00, rapor saat diliminde) sonraki haftanın başlangıcı; yaz saati geçişine dayanıklı */
export function nextWeekStart(weekStart: number, timezone: string): number {
  const t = localDate(new Date(weekStart), timezone);
  return localMidnight(Date.UTC(t.year, t.month - 1, t.day + 7), timezone);
}

/** Bugün otomatik gönderim günü mü? */
export function isDue(c: Config, now: Date): boolean {
  if (!c.enabled) return false;
  const t = localDate(now, c.timezone);
  return c.frequency === 'weekly' ? t.weekday === c.weekday : t.day === c.monthDay;
}

/** Raporun kapsadığı gün sayısı: haftalıkta 7, aylıkta geçen ayın aynı gününden bugüne (28–31). */
export function periodDaysFor(c: Pick<Config, 'frequency' | 'timezone'>, now: Date): number {
  if (c.frequency === 'weekly') return 7;
  const t = localDate(now, c.timezone);
  const py = t.month === 1 ? t.year - 1 : t.year;
  const pm = t.month === 1 ? 12 : t.month - 1;
  const daysInPrev = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return Math.round((Date.UTC(t.year, t.month - 1, t.day) - Date.UTC(py, pm - 1, Math.min(t.day, daysInPrev))) / DAY);
}

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
  weekday: number;
}

/**
 * Sonraki otomatik gönderim günleri. Bugün gönderim günüyse ve saat henüz gelmediyse bugün de sayılır.
 * Gönderim kapalıysa boş liste.
 */
export function upcomingSends(c: Config, now: Date, count = 3, sentToday = false): CalendarDay[] {
  if (!c.enabled) return [];
  const t = localDate(now, c.timezone);
  const out: CalendarDay[] = [];
  const startOffset = t.hour < c.sendHour && !sentToday ? 0 : 1;
  for (let i = startOffset; i < 400 && out.length < count; i++) {
    const d = new Date(Date.UTC(t.year, t.month - 1, t.day + i)); // takvim günü: saat diliminden bağımsız
    const day: CalendarDay = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: ((d.getUTCDay() + 6) % 7) + 1 };
    if (c.frequency === 'weekly' ? day.weekday === c.weekday : day.day === c.monthDay) out.push(day);
  }
  return out;
}

/** "Her pazartesi 09:00" · "Her ayın 1'inde 09:00" */
export function describeSchedule(c: Pick<Config, 'frequency' | 'weekday' | 'monthDay' | 'sendHour' | 'enabled'>): string {
  if (!c.enabled) return 'Otomatik gönderim kapalı';
  const hour = `${String(c.sendHour).padStart(2, '0')}:00`;
  return c.frequency === 'weekly'
    ? `Her ${WEEKDAY_NAMES[c.weekday - 1]!.toLocaleLowerCase('tr-TR')} ${hour}`
    : `Her ayın ${c.monthDay}. günü ${hour}`;
}
