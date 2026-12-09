'use server';

import { revalidatePath } from 'next/cache';
import { currentUser } from '../../_lib/auth.ts';
import { panel } from '../../_lib/panel.ts';

/** Kendi bildirimlerini okundu işaretler (yalnızca oturumdaki kişinin; başkasınınkine dokunamaz) */
export async function markAllReadAction(): Promise<void> {
  const user = await currentUser();
  if (user?.kind !== 'account') return;
  const p = await panel();
  if (!p.ok || !p.repo) return;
  await p.repo.markAllRead(user.memberId);
  revalidatePath('/', 'layout');
}
