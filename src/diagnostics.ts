import { resolveCname, resolveTxt } from 'node:dns/promises';
import type { Config, Env } from './config.ts';
import type { Repository } from './db/repository.ts';
import { analyze, analyzeOptions, snapshotOptions, type BoardStats } from './report/analyze.ts';
import { renderWithinBudget } from './report/html.ts';
import { describeSchedule, periodDaysFor, upcomingSends } from './schedule.ts';
import { createTrelloClient, type FetchLike, type TrelloClient } from './trello/client.ts';

/**
 * Kurulum kontrolü: hesapların ve ayarların gerçekten çalışıp çalışmadığını tek seferde denetler.
 * Hiçbir şey göndermez, hiçbir şey yazmaz. `npm run check` ve paneldeki "Kurulum kontrolü" sayfası kullanır.
 */
export type CheckStatus = 'ok' | 'warn' | 'fail';
export type CheckGroup = 'Panel ve güvenlik' | 'Veritabanı' | 'Trello' | 'E-posta' | 'Zamanlama';

export interface Check {
  group: CheckGroup;
  title: string;
  status: CheckStatus;
  detail: string;
}

export interface DnsLookup {
  txt(name: string): Promise<string[]>;
  cname(name: string): Promise<string[]>;
}

export interface DiagnosticsDeps {
  /** Ham ortam değişkenleri (ADMIN_PASSWORD, CRON_SECRET) */
  env: Env;
  repo?: Repository | null;
  dbError?: string | null;
  client?: TrelloClient;
  fetch?: FetchLike;
  dns?: DnsLookup;
  now?: Date;
}

const GMAIL_CLIP_BYTES = 102_000;
const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'yandex.com', 'yandex.com.tr', 'proton.me', 'protonmail.com', 'aol.com']);
const SECOND_LEVEL = new Set(['com', 'net', 'org', 'gov', 'edu', 'gen', 'bel', 'k12', 'av', 'dr', 'co', 'ac']);

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const kb = (bytes: number): string => `${Math.round(bytes / 1000)} KB`;

const systemDns: DnsLookup = {
  txt: async (name) => (await resolveTxt(name)).map((parts) => parts.join('')),
  cname: (name) => resolveCname(name),
};

/** "Rapor <rapor@ornek.com>" -> "ornek.com" */
export function senderDomain(from: string): string | null {
  const addr = /<([^>]+)>/.exec(from)?.[1] ?? from;
  const at = addr.trim().lastIndexOf('@');
  return at > 0 ? addr.trim().slice(at + 1).toLowerCase() : null;
}

/** Kurumsal alan adı (DMARC'ın arandığı yer): mail.sirket.com.tr -> sirket.com.tr */
export function orgDomain(domain: string): string {
  const parts = domain.split('.');
  const take = parts.length >= 3 && parts.at(-1)!.length === 2 && SECOND_LEVEL.has(parts.at(-2)!) ? 3 : 2;
  return parts.slice(-take).join('.');
}

async function quiet<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

function securityChecks(env: Env): Check[] {
  const out: Check[] = [];
  const pw = env.ADMIN_PASSWORD?.trim() ?? '';
  out.push(
    !pw
      ? { group: 'Panel ve güvenlik', title: 'Panel şifresi', status: 'fail', detail: 'ADMIN_PASSWORD tanımlı değil; panele giriş yapılamaz.' }
      : pw.length < 12
        ? { group: 'Panel ve güvenlik', title: 'Panel şifresi', status: 'warn', detail: `Şifre kısa (${pw.length} karakter). En az 16 karakter önerilir.` }
        : { group: 'Panel ve güvenlik', title: 'Panel şifresi', status: 'ok', detail: `Tanımlı (${pw.length} karakter).` },
  );
  const secret = env.CRON_SECRET?.trim() ?? '';
  out.push(
    !secret
      ? { group: 'Panel ve güvenlik', title: 'Otomatik gönderim anahtarı', status: 'warn', detail: "CRON_SECRET tanımlı değil. Vercel'de otomatik gönderim çalışmaz (yerel worker için gerekmez)." }
      : !/^[A-Za-z0-9]{16,}$/.test(secret)
        ? { group: 'Panel ve güvenlik', title: 'Otomatik gönderim anahtarı', status: 'fail', detail: 'CRON_SECRET yalnızca harf ve rakamdan oluşmalı, en az 16 karakter olmalı.' }
        : { group: 'Panel ve güvenlik', title: 'Otomatik gönderim anahtarı', status: 'ok', detail: 'CRON_SECRET tanımlı ve biçimi uygun.' },
  );
  return out;
}

async function databaseChecks(config: Config, deps: DiagnosticsDeps): Promise<Check[]> {
  const title = 'Neon bağlantısı';
  if (!config.databaseUrl) {
    return [{ group: 'Veritabanı', title, status: 'warn', detail: "DATABASE_URL tanımlı değil: panel ayarları, arşiv ve karşılaştırma çalışmaz (Vercel'de zorunlu)." }];
  }
  if (deps.dbError || !deps.repo) return [{ group: 'Veritabanı', title, status: 'fail', detail: deps.dbError ?? 'Bağlanılamadı.' }];
  try {
    const [last] = await deps.repo.recentRuns(1);
    return [{ group: 'Veritabanı', title, status: 'ok', detail: last ? `Bağlantı çalışıyor. Son rapor: ${last.periodKey} (${last.status}).` : 'Bağlantı çalışıyor. Henüz rapor kaydı yok.' }];
  } catch (err) {
    return [{ group: 'Veritabanı', title, status: 'fail', detail: msg(err) }];
  }
}

function boardCheck(s: BoardStats, listNames: string[]): Check {
  const t = s.totals;
  const notes = [
    `${s.stages.filter((x) => !x.done).length} aşama, hatta ${t.active} kart, yayında ${t.done} kart.`,
    `Son ${s.period.days} günde ${t.completed} kart yayına alındı, ${t.advanced ?? 0} kart aşama ilerledi, ${t.returned ?? 0} kart geri gönderildi, ${t.created} yeni kart eklendi.`,
  ];
  let status: CheckStatus = 'ok';
  if (!s.doneListNames.length) {
    status = 'warn';
    notes.push(`Hiçbir liste "yayında/tamamlandı" olarak eşleşmedi. Bu panodaki listeler: ${listNames.join(', ') || '—'}. Hattın son listesinin adını DONE_LIST_NAMES ("Yayında sayılan listeler") ortam değişkenine ekleyin.`);
  } else {
    notes.push(`Yayında sayılan: ${s.doneListNames.join(', ')}.`);
  }
  if (s.ignoredListNames.length) notes.push(`Rapor dışı: ${s.ignoredListNames.join(', ')}.`);
  notes.push(
    s.reviseListNames.length
      ? `Revize sayılan: ${s.reviseListNames.join(', ')} (yazarın süresi burada durur).`
      : 'Revize sayılan liste yok: revize süresi ayrı tutulmaz.',
  );
  notes.push(
    s.writerListNames.length
      ? `Yazım aşaması: ${s.writerListNames.join(', ')} (yazarın süresi yalnızca burada işler).`
      : 'Yazım aşaması bulunamadı: revize ve yayın dışındaki tüm süre yazara yazılır (WRITER_LIST_NAMES).',
  );
  notes.push(`Süreler son ${s.historyDays} günün hareketlerinden hesaplanıyor.`);
  const skipped = [s.excluded.templates && `${s.excluded.templates} şablon`, s.excluded.separators && `${s.excluded.separators} bölüm başlığı kartı`].filter(Boolean);
  if (skipped.length) notes.push(`Sayılmayan: ${skipped.join(', ')}.`);
  if (t.active > 4 && t.unassigned / t.active > 0.5) notes.push(`Hattaki kartların %${Math.round((t.unassigned / t.active) * 100)}'i kimseye atanmamış; kişi bazlı tablo eksik görünür.`);
  return { group: 'Trello', title: `Pano: ${s.board.name}`, status, detail: notes.join(' ') };
}

async function trelloChecks(config: Config, deps: DiagnosticsDeps, now: Date): Promise<Check[]> {
  if (!config.trelloKey || !config.trelloToken) {
    return [{ group: 'Trello', title: 'Trello bağlantısı', status: 'fail', detail: 'TRELLO_API_KEY ve TRELLO_TOKEN tanımlanmalı.' }];
  }
  const client = deps.client ?? createTrelloClient({ key: config.trelloKey, token: config.trelloToken });
  const out: Check[] = [];
  try {
    const boards = await client.myBoards();
    out.push({ group: 'Trello', title: 'Trello bağlantısı', status: 'ok', detail: `Anahtar geçerli; ${boards.length} açık panoya erişim var.` });
  } catch (err) {
    return [{ group: 'Trello', title: 'Trello bağlantısı', status: 'fail', detail: msg(err) }];
  }
  if (!config.boardIds.length) {
    out.push({ group: 'Trello', title: 'Pano seçimi', status: 'fail', detail: 'Raporlanacak pano seçilmedi: TRELLO_BOARD_IDS ortam değişkenine pano kodunu yazın (kodları görmek için: npm run boards).' });
    return out;
  }

  const days = periodDaysFor(config, now);
  const opts = analyzeOptions(config, now, days);
  const stats: BoardStats[] = [];
  for (const id of config.boardIds) {
    try {
      const snap = await client.fetchSnapshot(id, snapshotOptions(opts));
      const s = analyze(snap, opts);
      stats.push(s);
      out.push(boardCheck(s, snap.lists.filter((l) => !l.closed).map((l) => l.name)));
    } catch (err) {
      out.push({ group: 'Trello', title: `Pano: ${id}`, status: 'fail', detail: msg(err) });
    }
  }

  if (stats.length) {
    const r = renderWithinBudget(stats, { title: config.reportTitle, brandColor: config.brandColor, timezone: config.timezone, generatedAt: now, periodDays: days });
    out.push(
      r.bytes > GMAIL_CLIP_BYTES
        ? { group: 'E-posta', title: 'Rapor boyutu', status: 'fail', detail: `${kb(r.bytes)}: Gmail 102 KB üstünü kırpar. Daha az pano seçin.` }
        : r.level > 0
          ? { group: 'E-posta', title: 'Rapor boyutu', status: 'ok', detail: `${kb(r.bytes)}. Gmail sınırına sığması için kart listeleri kısaltılıyor${r.level >= 5 ? ' (çok pano: özet görünüm)' : ''}.` }
          : { group: 'E-posta', title: 'Rapor boyutu', status: 'ok', detail: `${kb(r.bytes)}; Gmail sınırının (102 KB) altında.` },
    );
  }
  return out;
}

type DomainInfo = { name: string; status: string; region?: string };

async function emailChecks(config: Config, deps: DiagnosticsDeps): Promise<Check[]> {
  const out: Check[] = [];
  const g: CheckGroup = 'E-posta';
  out.push(
    config.mailTo.length
      ? { group: g, title: 'Alıcılar', status: 'ok', detail: `${config.mailTo.length} alıcı: ${config.mailTo.join(', ')}` }
      : { group: g, title: 'Alıcılar', status: 'fail', detail: 'Alıcı yok (Rapor ayarları ya da REPORT_TO).' },
  );
  if (!config.mailFrom) {
    out.push({ group: g, title: 'Gönderen adres', status: 'fail', detail: 'REPORT_FROM tanımlı değil.' });
    return out;
  }
  const domain = senderDomain(config.mailFrom);
  if (!domain) {
    out.push({ group: g, title: 'Gönderen adres', status: 'fail', detail: `REPORT_FROM geçerli bir adres değil: "${config.mailFrom}".` });
    return out;
  }
  if (FREE_MAIL.has(domain)) {
    out.push({ group: g, title: 'Gönderen adres', status: 'fail', detail: `${domain} gibi ücretsiz adreslerden gönderilemez. Resend'de doğruladığınız kendi alan adınızdan bir adres kullanın.` });
    return out;
  }

  // Resend: anahtar ve alan adı durumu
  let verifiedByApi = false;
  if (!config.resendApiKey) {
    out.push({ group: g, title: 'Resend anahtarı', status: 'fail', detail: 'RESEND_API_KEY tanımlı değil.' });
  } else {
    const doFetch = deps.fetch ?? ((url, init) => fetch(url, init));
    try {
      const res = await doFetch('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${config.resendApiKey}` }, signal: AbortSignal.timeout(15_000) });
      const body = (await res.json().catch(() => ({}))) as { data?: DomainInfo[]; name?: string; message?: string };
      if (res.ok) {
        const match = (body.data ?? []).find((d) => domain === d.name || domain.endsWith(`.${d.name}`));
        if (!match) {
          out.push({ group: g, title: 'Gönderen alan adı', status: 'fail', detail: `${domain} Resend'e eklenmemiş. Resend → Domains'ten ekleyip DNS kayıtlarını girin.` });
        } else if (match.status === 'verified') {
          verifiedByApi = true;
          out.push({ group: g, title: 'Gönderen alan adı', status: 'ok', detail: `${match.name} Resend'de doğrulanmış${match.region ? ` (${match.region})` : ''}.` });
        } else {
          out.push({ group: g, title: 'Gönderen alan adı', status: match.status === 'partially_verified' ? 'warn' : 'fail', detail: `${match.name} durumu: ${match.status}. Resend → Domains sayfasındaki DNS kayıtlarını eksiksiz ekleyin.` });
        }
        out.push({ group: g, title: 'Resend anahtarı', status: 'ok', detail: 'Geçerli. Not: tam yetkili anahtar; yalnızca gönderim yetkili (sending access) bir anahtar daha güvenlidir.' });
      } else if (body.name === 'restricted_api_key') {
        out.push({ group: g, title: 'Resend anahtarı', status: 'ok', detail: 'Geçerli ve yalnızca gönderim yetkili (önerilen). Alan adı durumu DNS kayıtlarından kontrol edildi.' });
      } else {
        out.push({ group: g, title: 'Resend anahtarı', status: 'fail', detail: `Resend anahtarı reddetti (${res.status}${body.message ? `: ${body.message}` : ''}). RESEND_API_KEY değerini kontrol edin.` });
      }
    } catch (err) {
      out.push({ group: g, title: 'Resend anahtarı', status: 'warn', detail: `Resend'e ulaşılamadı: ${msg(err)}` });
    }
  }

  // DNS: spam filtrelerinin baktığı kayıtlar
  const dns = deps.dns ?? systemDns;
  if (!verifiedByApi) {
    const dkimTxt = await quiet(dns.txt(`resend._domainkey.${domain}`), []);
    const dkimCname = dkimTxt.length ? [] : await quiet(dns.cname(`resend._domainkey.${domain}`), []);
    out.push(
      dkimTxt.length || dkimCname.length
        ? { group: g, title: 'DKIM imzası', status: 'ok', detail: `resend._domainkey.${domain} kaydı bulundu.` }
        : { group: g, title: 'DKIM imzası', status: 'warn', detail: `resend._domainkey.${domain} kaydı bulunamadı. Resend → Domains'teki DKIM kaydını ekleyin; yoksa e-postalar spam'e düşebilir.` },
    );
  }
  const org = orgDomain(domain);
  const dmarc = [...(await quiet(dns.txt(`_dmarc.${domain}`), [])), ...(domain !== org ? await quiet(dns.txt(`_dmarc.${org}`), []) : [])].find((r) => /^v=DMARC1/i.test(r.trim()));
  if (dmarc) {
    const policy = /p=(\w+)/i.exec(dmarc)?.[1]?.toLowerCase() ?? '?';
    out.push({ group: g, title: 'DMARC', status: 'ok', detail: `Kayıt var (p=${policy}).${policy === 'none' ? ' Başlangıç için uygun; teslimler düzgünse ileride p=quarantine yapılabilir.' : ''}` });
  } else {
    out.push({ group: g, title: 'DMARC', status: 'warn', detail: `_dmarc.${org} kaydı yok. Gmail ve Yahoo DMARC'sız e-postaları spam'e atabilir. Önerilen TXT kaydı: v=DMARC1; p=none;` });
  }
  return out;
}

function scheduleChecks(config: Config, now: Date): Check[] {
  if (!config.enabled) return [{ group: 'Zamanlama', title: 'Otomatik gönderim', status: 'warn', detail: 'Kapalı (Rapor ayarları → Otomatik gönderim açık).' }];
  const next = upcomingSends(config, now, 1)[0];
  return [
    {
      group: 'Zamanlama',
      title: 'Otomatik gönderim',
      status: 'ok',
      detail: `${describeSchedule(config)} (${config.timezone}).${next ? ` Sıradaki: ${next.day}.${next.month}.${next.year}.` : ''}`,
    },
  ];
}

export async function runDiagnostics(config: Config, deps: DiagnosticsDeps): Promise<Check[]> {
  const now = deps.now ?? new Date();
  const [db, trello, email] = await Promise.all([databaseChecks(config, deps), trelloChecks(config, deps, now), emailChecks(config, deps)]);
  const order: CheckGroup[] = ['Panel ve güvenlik', 'Veritabanı', 'Trello', 'E-posta', 'Zamanlama'];
  const all = [...securityChecks(deps.env), ...db, ...trello, ...email, ...scheduleChecks(config, now)];
  return all.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}
