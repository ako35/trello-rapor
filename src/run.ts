import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { EMAIL, requireTrello, type Config } from './config.ts';
import type { Repository } from './db/repository.ts';
import { log } from './log.ts';
import { createResendMailer, type Mailer } from './mail/resend.ts';
import { analyze, analyzeOptions, snapshotOptions, sumTotals, type AnalyzeOptions, type BoardStats, type Totals } from './report/analyze.ts';
import { renderPanelHtml, renderWithinBudget } from './report/html.ts';
import { scoreWriters } from './report/writers.ts';
import { isDue, periodDaysFor } from './schedule.ts';
import { applySettings } from './settings.ts';
import { createTrelloClient, type TrelloClient } from './trello/client.ts';
import type { BoardSnapshot } from './trello/types.ts';

const DAY = 86_400_000;
/** Bir raporun en uzun süresi + pay: çöken bir çağrının kilidi bu sürede kendiliğinden düşer. */
const LOCK_SECONDS = 300;

export interface RunOptions {
  config: Config;
  /** Raporu e-postayla gönder (aksi hâlde yalnızca üretilir) */
  send?: boolean;
  /** Bu dönemin raporu daha önce gönderilmiş olsa da yeniden gönder */
  force?: boolean;
  /**
   * Test gönderimi: rapor yalnızca bu adreslere, konusu "[Test]" ile gider; arşive yazılmaz,
   * "bugün gönderildi" korumasını etkilemez. Alıcı listesi (REPORT_TO) gerekmez.
   */
  testTo?: string[];
  /** reports/ klasörüne HTML + JSON yaz. Vercel'de kapalıdır (dosya sistemi salt okunur; arşiv Neon'dadır). */
  writeFiles?: boolean;
  /** Neon arşivi. Yoksa karşılaştırma ve çift gönderim koruması devre dışıdır. */
  repo?: Repository;
  now?: Date;
  client?: TrelloClient;
  mailer?: Mailer;
  /** Raporun panelde sayfaya gömülen sürümünü de üret (RunResult.panelHtml) */
  panel?: boolean;
}

export interface RunResult {
  /** generated: üretildi (gönderilmedi) · sent: gönderildi · skipped: atlandı */
  status: 'generated' | 'sent' | 'skipped';
  /**
   * already-sent: bu dönem zaten gönderilmiş · busy: aynı rapor şu an başka bir çağrıda hazırlanıyor
   * not-due: bugün gönderim günü değil · disabled: otomatik gönderim panelden kapatılmış
   */
  skipped?: 'already-sent' | 'busy' | 'not-due' | 'disabled';
  periodKey: string;
  subject?: string;
  html?: string;
  /** Panelde sayfaya gömülen sürüm (yalnızca panel: true istendiyse) */
  panelHtml?: string;
  htmlPath?: string;
  jsonPath?: string;
  stats: BoardStats[];
  /** Önceki dönemle karşılaştırma yapılabildi mi */
  compared: boolean;
  messageId?: string | null;
  runId?: number;
}

/** Saat dilimine göre tarih/saat parçaları. */
function localParts(d: Date, timezone: string): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
}

/** Dosya adı için "2026-11-07_0915" biçiminde zaman damgası. */
export function fileStamp(d: Date, timezone: string): string {
  const p = localParts(d, timezone);
  return `${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}`;
}

/** Dönem anahtarı: rapor gününün yerel tarihi + dönem uzunluğu. Aynı gün aynı dönem iki kez gönderilmez. */
export function periodKey(d: Date, timezone: string, days: number): string {
  const p = localParts(d, timezone);
  return `${p.year}-${p.month}-${p.day}~${days}g`;
}

/** Gönderim için gereken e-posta ayarlarını denetler. */
/** Test gönderimi için ayarlar: alıcı listesi yerine verilen adresler. */
export function testMailSettings(config: Config, to: string[]): { from: string; to: string[] } {
  const missing = [!config.resendApiKey && 'RESEND_API_KEY', !config.mailFrom && 'REPORT_FROM'].filter(Boolean);
  if (missing.length) throw new Error(`Test e-postası için ${missing.join(', ')} tanımlanmalı (bkz. .env.example).`);
  const bad = to.filter((a) => !EMAIL.test(a));
  if (!to.length || bad.length) throw new Error(`Geçerli bir test adresi girin${bad.length ? `: "${bad.join(', ')}" geçersiz` : ''}.`);
  return { from: config.mailFrom!, to };
}

export function mailSettings(config: Config): { from: string; to: string[] } {
  const missing = [
    !config.resendApiKey && 'RESEND_API_KEY',
    !config.mailFrom && 'REPORT_FROM',
    !config.mailTo.length && 'REPORT_TO',
  ].filter(Boolean);
  if (missing.length) throw new Error(`E-posta göndermek için ${missing.join(', ')} tanımlanmalı (bkz. .env.example).`);
  return { from: config.mailFrom!, to: config.mailTo };
}

async function loadSnapshots(o: RunOptions, opts: AnalyzeOptions): Promise<BoardSnapshot[]> {
  // Kendi pano sistemi (DATA_SOURCE=internal): veri Neon'daki tablolardan, Trello'ya hiç gidilmez
  if (o.config.dataSource === 'internal') {
    if (!o.repo) throw new Error('DATA_SOURCE=internal için DATABASE_URL (Neon) tanımlı olmalı.');
    if (!o.config.boardIds.length) throw new Error('Pano kimliği yok: TRELLO_BOARD_IDS (aktarılan panonun kimliği) tanımlı olmalı.');
    return Promise.all(o.config.boardIds.map((id) => o.repo!.boardSnapshot(id, snapshotOptions(opts))));
  }
  const { key, token, boardIds } = requireTrello(o.config);
  if (!boardIds.length) {
    throw new Error('TRELLO_BOARD_IDS boş. Raporlanacak pano kodlarını .env dosyasına ekleyin; erişebildiğiniz panoları görmek için: npm run boards');
  }
  const client = o.client ?? createTrelloClient({ key, token });
  const snapshots: BoardSnapshot[] = [];
  for (const id of boardIds) {
    log.info(`Pano okunuyor: ${id}`);
    const snap = await client.fetchSnapshot(id, snapshotOptions(opts));
    log.info(`  "${snap.board.name}": ${snap.cards.length} kart, ${snap.actions.length} hareket`);
    snapshots.push(snap);
  }
  return snapshots;
}

/** Tüm panoların önceki dönemi biliniyorsa toplamı; biri bile eksikse karşılaştırma yapılmaz (yanıltıcı olur). */
async function previousTotals(o: RunOptions, stats: BoardStats[], since: Date, days: number): Promise<Totals | null> {
  if (!o.repo || !stats.length) return null;
  try {
    const prev = await o.repo.previousTotals(stats.map((s) => s.board.id), since, days);
    const all = stats.map((s) => prev.get(s.board.id));
    return all.every((t): t is Totals => !!t) ? sumTotals(all.map((totals) => ({ totals }))) : null;
  } catch (err) {
    log.warn('Önceki dönem okunamadı, rapor karşılaştırmasız hazırlanacak', err);
    return null;
  }
}

export async function runReport(o: RunOptions): Promise<RunResult> {
  const { config } = o;
  const now = o.now ?? new Date();
  const days = periodDaysFor(config, now);
  const since = new Date(now.getTime() - days * DAY);
  const key = periodKey(now, config.timezone, days);

  // Gönderim isteniyorsa ayarları en başta denetle: Trello'yu boşuna sorgulamamak için
  const isTest = !!o.testTo?.length;
  const mail = isTest ? testMailSettings(config, o.testTo!) : o.send ? mailSettings(config) : null;
  // Arşiv yalnızca gerçek gönderimlerde tutulur (önizleme ve test gönderimi karşılaştırma tabanını bozmasın)
  const archive = mail && !isTest ? o.repo : undefined;

  const lockName = `report:${key}`;
  if (archive) {
    if (!(await archive.tryAcquireLock(lockName, LOCK_SECONDS))) {
      log.info(`Atlandı: ${key} raporu şu an başka bir çağrıda hazırlanıyor`);
      return { status: 'skipped', skipped: 'busy', periodKey: key, stats: [], compared: false };
    }
  }

  let runId: number | undefined;
  try {
    if (archive) {
      // Kontrol kilit alındıktan sonra yapılır: bitmek üzere olan bir çağrıyla yarışıp çift gönderim olmasın
      const existing = await archive.findRun(key);
      if (existing?.status === 'sent' && !o.force) {
        log.info(`Atlandı: ${key} raporu zaten gönderilmiş (yeniden göndermek için --force)`);
        return { status: 'skipped', skipped: 'already-sent', periodKey: key, stats: [], compared: false };
      }
      runId = await archive.startRun({ periodKey: key, start: since, end: now, days });
    }

    const opts = analyzeOptions(config, now, days);
    const snapshots = await loadSnapshots(o, opts);
    const stats = snapshots.map((s) => {
      const st = analyze(s, opts);
      // Yazar hedefleri takvim haftasına göre (kullanıcı kararı 2026-12-01): panelde bu hafta (Pazartesi sıfırlanır),
      // e-postada biten hafta (Pazartesi giden e-posta önceki Pazartesi–Pazar'ın son durumunu gösterir)
      // Hedefin eksik kalanı sonraki haftaya birikerek devreder (kullanıcı kararı 2026-12-06); geçmiş haftalar kendi hedefiyle
      const writers = scoreWriters(s, opts, config.writerTargets, {
        timezone: config.timezone,
        week: o.panel ? 'current' : 'previous',
        history: config.writerTargetHistory,
      });
      return writers.writers.length || writers.unknownTargets.length ? { ...st, writers } : st;
    });
    const previous = await previousTotals(o, stats, since, days);
    const meta = {
      title: config.reportTitle,
      brandColor: config.brandColor,
      timezone: config.timezone,
      generatedAt: now,
      previous,
      periodDays: days,
    };
    const report = renderWithinBudget(stats, meta);

    const result: RunResult = {
      status: 'generated',
      periodKey: key,
      subject: report.subject,
      html: report.html,
      ...(o.panel ? { panelHtml: renderPanelHtml(stats, meta) } : {}),
      stats,
      compared: previous !== null,
      runId,
    };

    if (o.writeFiles ?? true) {
      const dir = resolve(config.outDir);
      await mkdir(dir, { recursive: true });
      const base = `rapor-${fileStamp(now, config.timezone)}`;
      result.htmlPath = join(dir, `${base}.html`);
      result.jsonPath = join(dir, `${base}.json`);
      await writeFile(result.htmlPath, report.html, 'utf8');
      await writeFile(
        result.jsonPath,
        JSON.stringify({ generatedAt: now.toISOString(), periodKey: key, subject: report.subject, previous, stats }, null, 2),
        'utf8',
      );
      log.info(`Rapor yazıldı: ${result.htmlPath}`);
    }

    if (mail) {
      const mailer = o.mailer ?? createResendMailer(config.resendApiKey);
      const subject = isTest ? `[Test] ${report.subject}` : report.subject;
      const sent = await mailer.send({ ...mail, subject, html: report.html, text: report.text });
      result.status = 'sent';
      result.messageId = sent.id;
      log.info(`E-posta gönderildi → ${mail.to.join(', ')}${sent.id ? ` (id: ${sent.id})` : ''}`);
      if (archive && runId !== undefined) {
        await archive.finishRun(runId, { subject: report.subject, recipients: mail.to, messageId: sent.id, html: report.html, stats });
      }
    }
    return result;
  } catch (err) {
    if (archive && runId !== undefined) {
      await archive.failRun(runId, err instanceof Error ? err.message : String(err)).catch((e) => log.warn('Hata kaydedilemedi', e));
    }
    throw err;
  } finally {
    if (archive) await archive.releaseLock(lockName).catch(() => undefined);
  }
}

export interface ScheduledOptions extends Omit<RunOptions, 'send'> {
  /** Takvime bakmadan hemen gönder (elle tetikleme) */
  ignoreSchedule?: boolean;
}

/**
 * Zamanlanmış çalıştırma (Vercel Cron her gün, worker her gün belirlenen saatte çağırır).
 * Panelde kaydedilen ayarlar .env'in üzerine uygulanır; gönderim günü değilse hiçbir şey yapılmaz.
 */
export async function runScheduled(o: ScheduledOptions): Promise<RunResult> {
  const now = o.now ?? new Date();
  const saved = o.repo ? await o.repo.getSettings() : null;
  const config = applySettings(o.config, saved);
  const days = periodDaysFor(config, now);
  if (!o.ignoreSchedule) {
    if (!config.enabled) return { status: 'skipped', skipped: 'disabled', periodKey: periodKey(now, config.timezone, days), stats: [], compared: false };
    if (!isDue(config, now)) return { status: 'skipped', skipped: 'not-due', periodKey: periodKey(now, config.timezone, days), stats: [], compared: false };
  }
  return runReport({ ...o, config, now, send: true });
}
