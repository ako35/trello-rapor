'use server';

import { redirect } from 'next/navigation';
import { loadConfig } from '../../../src/config.ts';
import { hashPassword, passwordProblem } from '../../../src/web/password.ts';
import { startAccountSession } from '../../_lib/auth.ts';
import { repositoryFor } from '../../_lib/db.ts';

export type InviteState = { error?: string } | null;

/** Davet bağlantısıyla parolayı kişinin kendisi belirler (parola yalnızca özet olarak saklanır; yönetici de görmez). */
export async function acceptInviteAction(_prev: InviteState, form: FormData): Promise<InviteState> {
  const token = String(form.get('token') ?? '');
  const password = String(form.get('password') ?? '');
  if (password !== String(form.get('confirm') ?? '')) return { error: 'İki parola aynı değil.' };
  const problem = passwordProblem(password);
  if (problem) return { error: problem };
  let id: string | null = null;
  try {
    const repo = await repositoryFor(loadConfig());
    if (!repo) return { error: 'Veritabanı bağlantısı yok.' };
    id = await repo.acceptInvite(token, await hashPassword(password));
  } catch {
    return { error: 'Şu an kaydedilemedi. Biraz sonra tekrar deneyin.' };
  }
  if (!id) return { error: 'Davet bağlantısı geçersiz ya da süresi dolmuş. Yöneticiden yenisini isteyin.' };
  await startAccountSession(id);
  redirect('/');
}
