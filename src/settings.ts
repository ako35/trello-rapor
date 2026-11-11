import { EMAIL, HEX_COLOR, parseFrequency, type Config, type Frequency } from './config.ts';

/**
 * Panelden değiştirilebilen rapor ayarları. Neon'daki `settings` tablosunda saklanır;
 * kaydedilmemiş alanlar için .env değerleri kullanılır. Gizli anahtarlar (Trello token,
 * Resend anahtarı) burada değil, yalnızca ortam değişkenlerinde durur.
 */
export interface ReportSettings {
  enabled: boolean;
  boardIds: string[];
  recipients: string[];
  frequency: Frequency;
  weekday: number;
  monthDay: number;
  reportTitle: string;
  brandColor: string;
  doneListNames: string[];
  ignoreListNames: string[];
  reviseListNames: string[];
  dueSoonDays: number;
  staleDays: number;
}

export function settingsFromConfig(c: Config): ReportSettings {
  return {
    enabled: c.enabled,
    boardIds: c.boardIds,
    recipients: c.mailTo,
    frequency: c.frequency,
    weekday: c.weekday,
    monthDay: c.monthDay,
    reportTitle: c.reportTitle,
    brandColor: c.brandColor,
    doneListNames: c.doneListNames,
    ignoreListNames: c.ignoreListNames,
    reviseListNames: c.reviseListNames,
    dueSoonDays: c.dueSoonDays,
    staleDays: c.staleDays,
  };
}

/** Kayıtlı ayarları ortam ayarlarının üzerine uygular. Kayıt yoksa ortam ayarları aynen kalır. */
export function applySettings(c: Config, s: Partial<ReportSettings> | null | undefined): Config {
  if (!s) return c;
  return {
    ...c,
    enabled: s.enabled ?? c.enabled,
    boardIds: s.boardIds ?? c.boardIds,
    mailTo: s.recipients ?? c.mailTo,
    frequency: s.frequency ?? c.frequency,
    weekday: s.weekday ?? c.weekday,
    monthDay: s.monthDay ?? c.monthDay,
    reportTitle: s.reportTitle ?? c.reportTitle,
    brandColor: s.brandColor ?? c.brandColor,
    doneListNames: s.doneListNames ?? c.doneListNames,
    ignoreListNames: s.ignoreListNames ?? c.ignoreListNames,
    reviseListNames: s.reviseListNames ?? c.reviseListNames,
    dueSoonDays: s.dueSoonDays ?? c.dueSoonDays,
    staleDays: s.staleDays ?? c.staleDays,
  };
}

export type SettingsErrors = Partial<Record<keyof ReportSettings, string>>;

/** Panelden gelen form değerlerini denetler. Satır ya da virgülle ayrılmış listeleri kabul eder. */
export function parseSettingsForm(form: FormData, current: ReportSettings): { value: ReportSettings; errors: SettingsErrors } {
  const errors: SettingsErrors = {};
  const str = (k: string): string => String(form.get(k) ?? '').trim();
  const items = (k: string): string[] =>
    [...new Set(str(k).split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];
  const int = (k: keyof ReportSettings, min: number, max: number, label: string): number => {
    const n = Number(str(k));
    if (!Number.isInteger(n) || n < min || n > max) {
      errors[k] = `${label} ${min} ile ${max} arasında bir tam sayı olmalı.`;
      return current[k] as number;
    }
    return n;
  };

  const recipients = items('recipients');
  const bad = recipients.filter((r) => !EMAIL.test(r));
  if (bad.length) errors.recipients = `Geçersiz adres: ${bad.join(', ')}`;
  else if (!recipients.length) errors.recipients = 'En az bir alıcı adresi girin.';

  const frequency = parseFrequency(str('frequency'));
  if (!frequency) errors.frequency = 'Sıklık haftalık ya da aylık olmalı.';

  const reportTitle = str('reportTitle');
  if (!reportTitle) errors.reportTitle = 'Rapor başlığı boş olamaz.';
  else if (reportTitle.length > 80) errors.reportTitle = 'Rapor başlığı en fazla 80 karakter olabilir.';

  const brandColor = str('brandColor');
  if (!HEX_COLOR.test(brandColor)) errors.brandColor = 'Renk #RRGGBB biçiminde olmalı.';

  const doneListNames = items('doneListNames');
  if (!doneListNames.length) errors.doneListNames = 'En az bir liste adı girin (örn. Yayında).';
  // Boş bırakılabilir: hiçbir liste rapor dışı tutulmaz
  const ignoreListNames = items('ignoreListNames');
  // Boş bırakılabilir: revize ayrı tutulmaz, tüm süre sorumluya yazılır
  const reviseListNames = items('reviseListNames');

  const value: ReportSettings = {
    enabled: form.get('enabled') === 'on',
    boardIds: current.boardIds, // pano seçimi kendi sayfasından kaydedilir
    recipients: bad.length ? current.recipients : recipients,
    frequency: frequency ?? current.frequency,
    weekday: int('weekday', 1, 7, 'Gün'),
    monthDay: int('monthDay', 1, 28, 'Ayın günü'),
    reportTitle: errors.reportTitle ? current.reportTitle : reportTitle,
    brandColor: errors.brandColor ? current.brandColor : brandColor,
    doneListNames: doneListNames.length ? doneListNames : current.doneListNames,
    ignoreListNames,
    reviseListNames,
    dueSoonDays: int('dueSoonDays', 1, 90, 'Yaklaşan teslim süresi'),
    staleDays: int('staleDays', 1, 365, 'Aşamada bekleme sınırı'),
  };
  return { value, errors };
}
