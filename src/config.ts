export type Frequency = 'weekly' | 'monthly';

/** İzlenen aşama: liste adı (ya da bir parçası) ve gün sınırı */
export interface WatchStage {
  name: string;
  days: number;
}

export interface Config {
  /** Neon bağlantı dizesi. Yoksa arşiv, karşılaştırma, panel ayarları ve çift gönderim koruması devre dışıdır. */
  databaseUrl: string | undefined;
  trelloKey: string | undefined;
  trelloToken: string | undefined;
  /** Pano kimlikleri ya da kısa kodları (trello.com/b/<KOD>/...). */
  boardIds: string[];
  /** Rapor verisinin kaynağı: trello (varsayılan) ya da internal (kendi pano sistemi; Neon'daki tablolar). DATA_SOURCE */
  dataSource: 'trello' | 'internal';
  /** Adı bu kelimelerden birini içeren listeler "tamamlandı" (yayında) sayılır: üretim hattının sonu. */
  doneListNames: string[];
  /** Adı bu kelimelerden birini içeren listeler rapora hiç girmez (örn. seri kataloğu). */
  ignoreListNames: string[];
  /**
   * Adı bu kelimelerden birini içeren listeler revize sayılır: kart buradayken süre "revizede" işler,
   * sorumlunun süresi durur ve kart revizeden çıkınca kaldığı yerden devam eder.
   */
  reviseListNames: string[];
  /**
   * Adı bu kelimelerden birini içeren listeler yazım aşaması sayılır: yazarın süresi yalnızca burada işler.
   * Onay, görsel ve SEO aşamalarında geçen süre ayrı tutulur.
   */
  writerListNames: string[];
  /**
   * Yazarların haftalık hedefi (biten makale). Anahtar Trello üye kimliği, tam adı ya da kullanıcı adı.
   * Panelde kaydedilen hedefler bunun yerine geçer. Hedefi olmayan kişiler puanlanmaz.
   */
  writerTargets: Record<string, number>;
  /**
   * Hedef geçmişi (yalnızca panelden): her kayıt `from` haftasından sonraki kayda kadar geçerli hedefler. Devreden hedef
   * geçmiş haftaları kendi hedefiyle hesaplar; yoksa bugünkü hedef kullanılır.
   */
  writerTargetHistory?: { from: string; targets: Record<string, number> }[];
  /** Panelde yazar olarak işaretlenen kişiler (Trello üye kimliği). Yalnızca panelden gelir; yoksa hedefi olanlar yazardır. */
  writers?: string[];
  /** Otomatik gönderim açık mı (panelden duraklatılabilir) */
  enabled: boolean;
  /** weekly: her hafta `weekday` günü · monthly: her ay `monthDay` günü */
  frequency: Frequency;
  /** 1 = Pazartesi … 7 = Pazar */
  weekday: number;
  /** 1..28 (her ayda bulunan günler) */
  monthDay: number;
  /** Yerel çalışmada (npm start) gönderim saati. Vercel'de saat vercel.json'daki Cron'dadır. */
  sendHour: number;
  dueSoonDays: number;
  /** Aynı aşamada bu kadar gün ya da daha uzun duran kartlar "bekleyen" sayılır. */
  staleDays: number;
  /**
   * "Makale aşamaları" bölümünde izlenen aşamalar ve sınırları (kullanıcı kararı): makale bu aşamalardan birinde
   * sınır kadar ya da daha uzun süre hareketsiz kalırsa rapora girer, diğer aşamalardakiler girmez. Ad, liste adının bir parçası.
   */
  watchStages: WatchStage[];
  reportTitle: string;
  brandColor: string;
  timezone: string;
  outDir: string;
  resendApiKey: string | undefined;
  mailFrom: string | undefined;
  mailTo: string[];
}

/** "Makale Canlı Yayında" gibi yayın listeleri de tamamlanmış sayılır ("Yayına Hazır" eşleşmez). */
export const DEFAULT_DONE_LIST_NAMES = 'Yayında,Yayınlandı,Done,Bitti,Tamamlandı,Tamamlanan,Yapıldı,Kapandı';
/** Kart değil katalog tutan liste: her kartı bir seri olan "Onaylanmış Seriler". */
export const DEFAULT_IGNORE_LIST_NAMES = 'Onaylanmış Seriler';
/** "Makale Revize" gibi listeler: sorumlunun süresini durdurur, süre revizeye yazılır. */
export const DEFAULT_REVISE_LIST_NAMES = 'Revize,Revizyon,Düzeltme';
/** "Makaleye Başlananlar" gibi listeler: yazarın üzerinde çalıştığı aşama */
export const DEFAULT_WRITER_LIST_NAMES = 'Başlanan,Yazım,Yazılan,Yazılıyor,Taslak';
/**
 * "Makale aşamaları" bölümünde izlenen aşamalar ve gün sınırları (kullanıcı kararı 2026-11-25: Makaleye Başlananlar
 * 7 gün, diğer izlenen aşamalar 15 gün; Yayına Hazır 2026-11-24'te çıkarıldı, izlenmez)
 */
export const DEFAULT_WATCH_STAGES = 'Başlanan=7,İç Onay=15,İstanbul Onay=15,Yayın Öncesi SEO=15';

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function parseFrequency(raw: string): Frequency | null {
  const v = raw.trim().toLocaleLowerCase('tr-TR');
  if (['weekly', 'haftalık', 'haftalik'].includes(v)) return 'weekly';
  if (['monthly', 'aylık', 'aylik'].includes(v)) return 'monthly';
  return null;
}

/** Ortam değişkenleri: process.env ya da testlerde düz bir nesne. */
export type Env = Readonly<Record<string, string | undefined>>;

export function loadConfig(env: Env = process.env): Config {
  const text = (key: string): string | undefined => env[key]?.trim() || undefined;

  const int = (key: string, def: number, min: number, max: number): number => {
    const raw = text(key);
    if (raw === undefined) return def;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${key} geçersiz: "${raw}" (${min}..${max} arası tam sayı bekleniyor)`);
    return n;
  };

  const bool = (key: string, def: boolean): boolean => {
    const raw = text(key)?.toLowerCase();
    if (raw === undefined) return def;
    if (['true', '1', 'yes', 'evet'].includes(raw)) return true;
    if (['false', '0', 'no', 'hayir', 'hayır'].includes(raw)) return false;
    throw new Error(`${key} geçersiz: "${raw}" (true/false bekleniyor)`);
  };

  const list = (key: string, def = ''): string[] =>
    (text(key) ?? def).split(',').map((s) => s.trim()).filter(Boolean);

  const brandColor = text('REPORT_BRAND_COLOR') ?? '#1F4ED8';
  if (!HEX_COLOR.test(brandColor)) throw new Error(`REPORT_BRAND_COLOR geçersiz: "${brandColor}" (#RRGGBB bekleniyor)`);

  const timezone = text('REPORT_TIMEZONE') ?? 'Europe/Istanbul';
  try {
    new Intl.DateTimeFormat('tr-TR', { timeZone: timezone });
  } catch {
    throw new Error(`REPORT_TIMEZONE geçersiz: "${timezone}" (örn. Europe/Istanbul)`);
  }

  const frequencyRaw = text('REPORT_FREQUENCY') ?? 'weekly';
  const frequency = parseFrequency(frequencyRaw);
  if (!frequency) throw new Error(`REPORT_FREQUENCY geçersiz: "${frequencyRaw}" (weekly ya da monthly bekleniyor)`);

  const mailTo = list('REPORT_TO');
  for (const addr of mailTo) {
    if (!EMAIL.test(addr)) throw new Error(`REPORT_TO içinde geçersiz adres: "${addr}"`);
  }

  return {
    writerTargets: parseWriterTargets(text('WRITER_TARGETS') ?? ''),
    databaseUrl: text('DATABASE_URL'),
    trelloKey: text('TRELLO_API_KEY'),
    trelloToken: text('TRELLO_TOKEN'),
    boardIds: list('TRELLO_BOARD_IDS'),
    dataSource: text('DATA_SOURCE')?.toLowerCase() === 'internal' ? 'internal' : 'trello',
    doneListNames: list('DONE_LIST_NAMES', DEFAULT_DONE_LIST_NAMES),
    ignoreListNames: list('IGNORE_LIST_NAMES', DEFAULT_IGNORE_LIST_NAMES),
    reviseListNames: list('REVISE_LIST_NAMES', DEFAULT_REVISE_LIST_NAMES),
    writerListNames: list('WRITER_LIST_NAMES', DEFAULT_WRITER_LIST_NAMES),
    enabled: bool('REPORT_ENABLED', true),
    frequency,
    weekday: int('REPORT_WEEKDAY', 1, 1, 7),
    monthDay: int('REPORT_MONTH_DAY', 1, 1, 28),
    sendHour: int('REPORT_HOUR', 9, 0, 23),
    dueSoonDays: int('DUE_SOON_DAYS', 7, 1, 90),
    staleDays: int('STALE_DAYS', 14, 1, 365),
    watchStages: parseWatchStages(text('WATCH_STAGES') ?? DEFAULT_WATCH_STAGES),
    reportTitle: text('REPORT_TITLE') ?? 'Trello İş Raporu',
    brandColor,
    timezone,
    outDir: text('REPORT_OUT_DIR') ?? 'reports',
    resendApiKey: text('RESEND_API_KEY'),
    mailFrom: text('REPORT_FROM'),
    mailTo,
  };
}

/** Trello'ya bağlanmak için gereken alanlar eksikse anlaşılır bir hata verir. */
export function requireTrello(config: Config): { key: string; token: string; boardIds: string[] } {
  const missing = [
    !config.trelloKey && 'TRELLO_API_KEY',
    !config.trelloToken && 'TRELLO_TOKEN',
  ].filter(Boolean);
  if (missing.length) {
    throw new Error(`${missing.join(' ve ')} tanımlı değil. .env dosyasına ekleyin (bkz. .env.example).`);
  }
  return { key: config.trelloKey!, token: config.trelloToken!, boardIds: config.boardIds };
}

export const MAX_WRITER_TARGET = 100;

/**
 * WRITER_TARGETS: "Onur Yılmaz=4, Eren Aksu=3" (virgül, noktalı virgül ya da satır sonuyla ayrılmış "kişi=haftalık hedef").
 * Kişi Trello'daki tam adı, kullanıcı adı ya da üye kimliği olabilir.
 */
/** "Başlanan=7,İç Onay=15": liste adı (ya da bir parçası) ve gün sınırı (1..365) */
export function parseWatchStages(raw: string): WatchStage[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const eq = part.lastIndexOf('=');
      const name = eq > 0 ? part.slice(0, eq).trim() : '';
      const days = Number(eq > 0 ? part.slice(eq + 1).trim() : '');
      if (!name || !Number.isInteger(days) || days < 1 || days > 365) {
        throw new Error(`WATCH_STAGES geçersiz: "${part}" ("Liste adı=14" biçiminde, 1..365 arası gün bekleniyor)`);
      }
      return { name, days };
    });
}

export function parseWriterTargets(raw: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of raw.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const eq = part.lastIndexOf('=');
    const name = eq > 0 ? part.slice(0, eq).trim() : '';
    const n = Number(eq > 0 ? part.slice(eq + 1).trim() : '');
    if (!name || !Number.isInteger(n) || n < 0 || n > MAX_WRITER_TARGET) {
      throw new Error(`WRITER_TARGETS geçersiz: "${part}" ("Ad Soyad=4" biçiminde, 0..${MAX_WRITER_TARGET} arası tam sayı bekleniyor)`);
    }
    if (n > 0) out[name] = n;
  }
  return out;
}
