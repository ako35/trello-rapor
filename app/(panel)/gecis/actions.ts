'use server';

import { requireLogin } from '../../_lib/auth.ts';
import { panel } from '../../_lib/panel.ts';
import { compareSources, importFromTrello, type Comparison, type ImportResult } from '../../../src/store/trello-import.ts';

export type MigrationState = {
  version: number;
  intent?: 'import' | 'compare';
  error?: string;
  imported?: ImportResult[];
  compared?: Comparison[];
};

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 300);

/** Trello'dan aktarır ya da iki kaynaktan raporu karşılaştırır (Geçiş sayfası); yalnızca giriş yapmış kişi çalıştırabilir. */
export async function migrationAction(prev: MigrationState, form: FormData): Promise<MigrationState> {
  await requireLogin();
  const version = prev.version + 1;
  const intent = form.get('intent') === 'compare' ? 'compare' : 'import';
  const p = await panel();
  if (!p.ok) return { version, intent, error: p.error };
  if (!p.repo) return { version, intent, error: 'Aktarım için Neon bağlantısı (DATABASE_URL) gerekli.' };
  try {
    if (intent === 'import') return { version, intent, imported: await importFromTrello({ config: p.config, repo: p.repo }) };
    return { version, intent, compared: await compareSources({ config: p.config, repo: p.repo }) };
  } catch (err) {
    return { version, intent, error: message(err) };
  }
}
