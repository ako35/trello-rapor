'use server';

import type { CardDetail } from '../../../src/store/board-store.ts';
import { requireLogin } from '../../_lib/auth.ts';
import { panel } from '../../_lib/panel.ts';

/** Kart detayı (açıklama, kontrol listeleri, ekler, yorumlar): yalnızca OKUR, hiçbir şey yazmaz; yalnızca giriş yapmış kişi. */
export async function cardDetailAction(cardId: string): Promise<{ detail: CardDetail | null; error?: string }> {
  await requireLogin();
  const p = await panel();
  if (!p.ok) return { detail: null, error: p.error };
  if (!p.repo) return { detail: null, error: 'Neon bağlantısı yok.' };
  try {
    return { detail: await p.repo.cardDetail(String(cardId)) };
  } catch (err) {
    return { detail: null, error: (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 200) };
  }
}
