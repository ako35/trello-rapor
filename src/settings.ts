import { EMAIL, MAX_WRITER_TARGET, parseFrequency, type Config, type Frequency } from './config.ts';

/** Formda yazar hedefi alanlarının ön eki: target:<Trello üye kimliği> */
export const TARGET_FIELD_PREFIX = 'target:';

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
  /** Yazarların haftalık hedefi (Trello üye kimliği → biten makale). Eski kayıtlarda yoktur. */
  writerTargets?: Record<string, number>;
}

export function settingsFromConfig(c: Config): ReportSettings {
  return {
    enabled: c.enabled,
    recipients: c.mailTo,
    frequency: c.frequency,
    weekday: c.weekday,
    monthDay: c.monthDay,
    writerTargets: c.writerTargets,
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
    writerTargets: s.writerTargets ?? c.writerTargets,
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

  // Yazar hedefleri: formda bu bölüm yoksa (Trello'ya ulaşılamadıysa) mevcut hedefler korunur
  let writerTargets = current.writerTargets;
  const targetFields = [...form.keys()].filter((k) => k.startsWith(TARGET_FIELD_PREFIX));
  if (targetFields.length) {
    const next: Record<string, number> = {};
    const badTargets: string[] = [];
    for (const k of new Set(targetFields)) {
      const raw = str(k);
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > MAX_WRITER_TARGET) badTargets.push(raw);
      else if (n > 0) next[k.slice(TARGET_FIELD_PREFIX.length)] = n;
    }
    if (badTargets.length) errors.writerTargets = `Hedef 0 ile ${MAX_WRITER_TARGET} arasında bir tam sayı olmalı (hatalı: ${badTargets.join(', ')}).`;
    else writerTargets = next;
  }

  const value: ReportSettings = {
    enabled: form.get('enabled') === 'on',
    recipients: bad.length ? current.recipients : recipients,
    frequency: frequency ?? current.frequency,
    weekday: int('weekday', 1, 7, 'Gün'),
    monthDay: int('monthDay', 1, 28, 'Ayın günü'),
    writerTargets,
  };
  return { value, errors };
}
