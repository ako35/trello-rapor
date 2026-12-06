import { EMAIL, MAX_WRITER_TARGET, parseFrequency, type Config, type Frequency } from './config.ts';
import { writerWeek } from './schedule.ts';

/** Formda yazar hedefi alanlarının ön eki: target:<Trello üye kimliği> */
export const TARGET_FIELD_PREFIX = 'target:';
/** Formda "yazar" kutuları (değer: Trello üye kimliği) */
export const WRITER_FIELD = 'writer';
/** Formda yazar seçimi bölümünün bulunduğunu belirten gizli alan (hiç kutu işaretli değilse de gönderilir) */
export const WRITER_SECTION_FIELD = 'writerSection';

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
  /** Yazar olarak işaretlenen kişiler (Trello üye kimliği). Hedef yalnızca bunlara verilir. Eski kayıtlarda yoktur. */
  writers?: string[];
  /**
   * Hedef geçmişi: hedef her değiştiğinde o haftadan (Pazartesi 00:00) geçerli kayıt eklenir; devreden hedef geçmiş
   * haftaları kendi hedefiyle hesaplar. İlk değişiklikte önceki hedefler en eski kayıt olur. Eski kayıtlarda yoktur.
   */
  writerTargetHistory?: TargetHistory;
}

export type TargetHistory = { from: string; targets: Record<string, number> }[];

/** Hedef geçmişindeki en eski kayıt: ilk değişiklikten önceki hedefler "her zaman" geçerliydi */
const SINCE_ALWAYS = new Date(0).toISOString();

const sameTargets = (a: Record<string, number> | undefined, b: Record<string, number> | undefined): boolean => {
  const norm = (t: Record<string, number> | undefined): string => JSON.stringify(Object.entries(t ?? {}).sort(([x], [y]) => x.localeCompare(y)));
  return norm(a) === norm(b);
};

/**
 * Hedefler değiştiyse geçmişe bu haftadan geçerli kayıt ekler (aynı haftadaki önceki değişikliğin yerine geçer);
 * değişmediyse geçmiş olduğu gibi kalır.
 */
export function nextTargetHistory(
  current: Pick<ReportSettings, 'writerTargets' | 'writerTargetHistory'>,
  next: Record<string, number> | undefined,
  weekStart: string,
): TargetHistory | undefined {
  if (sameTargets(current.writerTargets, next)) return current.writerTargetHistory;
  const before = current.writerTargetHistory ?? (current.writerTargets && Object.keys(current.writerTargets).length ? [{ from: SINCE_ALWAYS, targets: current.writerTargets }] : []);
  const at = Date.parse(weekStart);
  return [...before.filter((e) => Date.parse(e.from) < at), { from: weekStart, targets: next ?? {} }];
}

/** Hedefleri yalnızca yazar olarak işaretlenen kişilere indirir */
function onlyWriters(targets: Record<string, number>, writers: string[] | undefined): Record<string, number> {
  if (!writers) return targets;
  const keep = new Set(writers);
  return Object.fromEntries(Object.entries(targets).filter(([id]) => keep.has(id)));
}

export function settingsFromConfig(c: Config): ReportSettings {
  return {
    enabled: c.enabled,
    recipients: c.mailTo,
    frequency: c.frequency,
    weekday: c.weekday,
    monthDay: c.monthDay,
    writerTargets: c.writerTargets,
    writers: c.writers,
    ...(c.writerTargetHistory ? { writerTargetHistory: c.writerTargetHistory } : {}),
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
    // Panelde kaydedilen hedefler kişi kimliğiyledir ve yalnızca yazarlar için geçerlidir
    writerTargets: s.writerTargets ? onlyWriters(s.writerTargets, s.writers) : c.writerTargets,
    writers: s.writers ?? c.writers,
    ...(s.writerTargetHistory
      ? { writerTargetHistory: s.writerTargetHistory.map((e) => ({ from: e.from, targets: onlyWriters(e.targets, s.writers) })) }
      : {}),
  };
}

export type SettingsErrors = Partial<Record<keyof ReportSettings, string>>;

/**
 * Panelden gelen form değerlerini denetler. Satır ya da virgülle ayrılmış listeleri kabul eder. Hedefler değiştiyse
 * hedef geçmişine bu haftadan (now, timezone) geçerli kayıt eklenir.
 */
export function parseSettingsForm(
  form: FormData,
  current: ReportSettings,
  { now = new Date(), timezone = 'Europe/Istanbul' }: { now?: Date; timezone?: string } = {},
): { value: ReportSettings; errors: SettingsErrors } {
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

  // Yazarlar: formda bu bölüm yoksa (Trello'ya ulaşılamadıysa) mevcut seçim korunur
  const writers = form.has(WRITER_SECTION_FIELD)
    ? [...new Set(form.getAll(WRITER_FIELD).map((v) => String(v).trim()).filter(Boolean))]
    : current.writers;

  // Yazar hedefleri: formda bu bölüm yoksa mevcut hedefler korunur; yazar olmayanın hedefi kaydedilmez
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
    else writerTargets = onlyWriters(next, writers);
  }

  const history = nextTargetHistory(current, writerTargets, new Date(writerWeek(now, timezone, 'current').start).toISOString());
  const value: ReportSettings = {
    enabled: form.get('enabled') === 'on',
    recipients: bad.length ? current.recipients : recipients,
    frequency: frequency ?? current.frequency,
    weekday: int('weekday', 1, 7, 'Gün'),
    monthDay: int('monthDay', 1, 28, 'Ayın günü'),
    writerTargets,
    writers,
    ...(history ? { writerTargetHistory: history } : {}),
  };
  return { value, errors };
}
