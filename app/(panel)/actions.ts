'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { runReport } from '../../src/run.ts';
import { parseSettingsForm, type SettingsErrors } from '../../src/settings.ts';
import { endSession } from '../_lib/auth.ts';
import { panel } from '../_lib/panel.ts';

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect('/giris');
}

/** Pano seçimini kaydeder (Panolar sayfası). */
export async function saveBoardsAction(form: FormData): Promise<void> {
  const p = await panel();
  if (!p.ok || !p.repo) redirect('/panolar?durum=veritabani-yok');
  const boardIds = [...new Set(form.getAll('board').map(String).filter(Boolean))];
  await p.repo.saveSettings({ ...p.settings, boardIds });
  revalidatePath('/', 'layout');
  redirect('/panolar?durum=kaydedildi');
}

export type SettingsState = {
  saved?: boolean;
  error?: string;
  errors?: SettingsErrors;
  /** Hata durumunda formun kullanıcının yazdıklarıyla yeniden çizilmesi için */
  raw?: Record<string, string>;
  version: number;
};

/** Rapor ayarlarını kaydeder (Rapor ayarları sayfası). */
export async function saveSettingsAction(prev: SettingsState, form: FormData): Promise<SettingsState> {
  const version = prev.version + 1;
  const p = await panel();
  if (!p.ok) return { error: p.error, version };
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  if (!p.repo) return { error: 'Ayarları kaydetmek için Neon bağlantısı (DATABASE_URL) gerekli.', raw, version };
  const { value, errors } = parseSettingsForm(form, p.settings);
  if (Object.keys(errors).length) return { errors, raw, version };
  await p.repo.saveSettings(value);
  revalidatePath('/', 'layout');
  return { saved: true, version };
}

export type SendState = { tone: 'good' | 'warn' | 'bad'; message: string } | null;

/** Raporu gerçek Trello verisiyle hemen gönderir (Önizleme sayfası). */
export async function sendNowAction(_prev: SendState, form: FormData): Promise<SendState> {
  const p = await panel();
  if (!p.ok) return { tone: 'bad', message: p.error };
  try {
    const r = await runReport({ config: p.config, repo: p.repo ?? undefined, send: true, force: form.get('force') === 'on', writeFiles: false });
    if (r.skipped === 'already-sent') {
      return { tone: 'warn', message: 'Bu dönemin raporu bugün zaten gönderilmiş. Yine de göndermek için "Bugün gönderildiyse de gönder" kutusunu işaretleyin.' };
    }
    if (r.skipped === 'busy') return { tone: 'warn', message: 'Aynı rapor şu an başka bir yerde hazırlanıyor. Birkaç dakika sonra tekrar deneyin.' };
    revalidatePath('/', 'layout');
    return { tone: 'good', message: `Rapor gönderildi: ${p.config.mailTo.join(', ')}` };
  } catch (err) {
    return { tone: 'bad', message: message(err) };
  }
}

/** Raporu yalnızca girilen adrese "[Test]" konusuyla gönderir; arşive yazmaz. */
export async function sendTestAction(_prev: SendState, form: FormData): Promise<SendState> {
  const p = await panel();
  if (!p.ok) return { tone: 'bad', message: p.error };
  const to = String(form.get('testTo') ?? '').trim();
  try {
    await runReport({ config: p.config, repo: p.repo ?? undefined, demo: form.get('demo') === '1', testTo: [to], writeFiles: false });
    return { tone: 'good', message: `Test e-postası ${to} adresine gönderildi. Gelen kutusunu (ve spam klasörünü) kontrol edin.` };
  } catch (err) {
    return { tone: 'bad', message: message(err) };
  }
}
