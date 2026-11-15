import { EMAIL, parseFrequency, type Config, type Frequency } from './config.ts';

/**
 * Panelden değiştirilebilen ayarlar: gönderim takvimi ve alıcılar. Neon'daki `settings` tablosunda
 * saklanır; kaydedilmemiş alanlar için .env değerleri kullanılır.
 *
 * Gizli anahtarlar, raporlanacak pano (TRELLO_BOARD_IDS) ve rapor içeriği (başlık, renk, liste adları,
 * bekleme sınırı) yalnızca ortam değişkenlerinde durur. Eski kayıtlarda kalmış bu alanlar yok sayılır.
 */
export interface ReportSettings {
  enabled: boolean;
  recipients: string[];
  frequency: Frequency;
  weekday: number;
  monthDay: number;
}

export function settingsFromConfig(c: Config): ReportSettings {
  return {
    enabled: c.enabled,
    recipients: c.mailTo,
    frequency: c.frequency,
    weekday: c.weekday,
    monthDay: c.monthDay,
  };
}

/** Kayıtlı ayarları ortam ayarlarının üzerine uygular. Kayıt yoksa ortam ayarları aynen kalır. */
export function applySettings(c: Config, s: Partial<ReportSettings> | null | undefined): Config {
  if (!s) return c;
  return {
    ...c,
    enabled: s.enabled ?? c.enabled,
    mailTo: s.recipients ?? c.mailTo,
    frequency: s.frequency ?? c.frequency,
    weekday: s.weekday ?? c.weekday,
    monthDay: s.monthDay ?? c.monthDay,
  };
}

export type SettingsErrors = Partial<Record<keyof ReportSettings, string>>;

/** Panelden gelen form değerlerini denetler. Satır ya da virgülle ayrılmış listeleri kabul eder. */
export function parseSettingsForm(form: FormData, current: ReportSettings): { value: ReportSettings; errors: SettingsErrors } {
  const errors: SettingsErrors = {};
  const str = (k: string): string => String(form.get(k) ?? '').trim();
  const items = (k: string): string[] =>
    [...new Set(str(k).split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];
  const int = (k: 'weekday' | 'monthDay', min: number, max: number, label: string): number => {
    const n = Number(str(k));
    if (!Number.isInteger(n) || n < min || n > max) {
      errors[k] = `${label} ${min} ile ${max} arasında bir tam sayı olmalı.`;
      return current[k];
    }
    return n;
  };

  const recipients = items('recipients');
  const bad = recipients.filter((r) => !EMAIL.test(r));
  if (bad.length) errors.recipients = `Geçersiz adres: ${bad.join(', ')}`;
  else if (!recipients.length) errors.recipients = 'En az bir alıcı adresi girin.';

  const frequency = parseFrequency(str('frequency'));
  if (!frequency) errors.frequency = 'Sıklık haftalık ya da aylık olmalı.';

  const value: ReportSettings = {
    enabled: form.get('enabled') === 'on',
    recipients: bad.length ? current.recipients : recipients,
    frequency: frequency ?? current.frequency,
    weekday: int('weekday', 1, 7, 'Gün'),
    monthDay: int('monthDay', 1, 28, 'Ayın günü'),
  };
  return { value, errors };
}
