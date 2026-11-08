import type { RunStatus } from '../../src/db/repository.ts';
import { WEEKDAY_NAMES, type CalendarDay } from '../../src/schedule.ts';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

export function formatDateTime(iso: string | null, timezone: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('tr-TR', { timeZone: timezone, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function formatShortDate(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat('tr-TR', { timeZone: timezone, day: 'numeric', month: 'short' }).format(new Date(iso));
}

/** "10 Kasım Pazartesi" */
export function formatCalendarDay(d: CalendarDay): string {
  return `${d.day} ${MONTHS[d.month - 1]} ${WEEKDAY_NAMES[d.weekday - 1]}`;
}

export const STATUS_LABEL: Record<RunStatus, string> = { sent: 'Gönderildi', failed: 'Hata', running: 'Hazırlanıyor' };
export const STATUS_TONE: Record<RunStatus, 'good' | 'bad' | 'warn'> = { sent: 'good', failed: 'bad', running: 'warn' };

/** "2026-11-09~7g" -> "7 günlük" */
export function periodLabel(periodKey: string): string {
  const days = /~(\d+)g$/.exec(periodKey)?.[1];
  return days === '7' ? 'Haftalık' : days && Number(days) >= 28 ? 'Aylık' : days ? `${days} günlük` : '';
}
