'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { INVITE_DAYS } from '../../../src/store/accounts.ts';
import { requireAdmin } from '../../_lib/auth.ts';
import { panel } from '../../_lib/panel.ts';

export type AccountsState = { version: number; error?: string; link?: string; name?: string; closed?: string };

/** Davet bağlantısı üretir ya da hesabı kapatır. Yalnızca yönetici (ADMIN_PASSWORD ile girenler). */
export async function accountAction(prev: AccountsState, form: FormData): Promise<AccountsState> {
  await requireAdmin();
  const version = prev.version + 1;
  const p = await panel();
  if (!p.ok) return { version, error: p.error };
  if (!p.repo) return { version, error: 'Hesaplar için Neon bağlantısı (DATABASE_URL) gerekli.' };
  const memberId = String(form.get('memberId') ?? '');
  const member = (await p.repo.listMemberAccounts()).find((m) => m.memberId === memberId);
  if (!member) return { version, error: 'Üye bulunamadı.' };
  try {
    if (form.get('intent') === 'close') {
      await p.repo.closeAccount(memberId);
      revalidatePath('/hesaplar');
      return { version, closed: member.name };
    }
    const token = await p.repo.createInvite(memberId);
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost';
    const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
    revalidatePath('/hesaplar');
    return { version, link: `${proto}://${host}/davet/${token}`, name: member.name };
  } catch (err) {
    return { version, error: (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 200) };
  }
}

