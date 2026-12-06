'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { parseSettingsForm, type SettingsErrors } from '../../src/settings.ts';
import { endSession } from '../_lib/auth.ts';
import { panel } from '../_lib/panel.ts';

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect('/giris');
}

export type SettingsState = {
  saved?: boolean;
  error?: string;
  errors?: SettingsErrors;
  /** Hata durumunda formun kullanıcının yazdıklarıyla yeniden çizilmesi için */
  raw?: Record<string, string>;
  version: number;
};

/** Genel bakış raporunun durumu: sayfa yenisi hazırlanırken bunu sorar (rapor HTML'i gönderilmez) */
export async function panelReportStatusAction(): Promise<{ generatedAt: string | null; attemptedAt: string | null; error: string | null }> {
  const p = await panel();
  const r = p.ok && p.repo ? await p.repo.getPanelReport(false) : null;
  return { generatedAt: r?.generatedAt ?? null, attemptedAt: r?.attemptedAt ?? null, error: r?.error ?? null };
}

/** Rapor ayarlarını kaydeder (Rapor ayarları sayfası). */
export async function saveSettingsAction(prev: SettingsState, form: FormData): Promise<SettingsState> {
  const version = prev.version + 1;
  const p = await panel();
  if (!p.ok) return { error: p.error, version };
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  if (!p.repo) return { error: 'Ayarları kaydetmek için Neon bağlantısı (DATABASE_URL) gerekli.', raw, version };
  const { value, errors } = parseSettingsForm(form, p.settings, { timezone: p.config.timezone });
  if (Object.keys(errors).length) return { errors, raw, version };
  await p.repo.saveSettings(value);
  revalidatePath('/', 'layout');
  return { saved: true, version };
}
