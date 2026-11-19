import type { Config } from '../../src/config.ts';
import { createTrelloClient } from '../../src/trello/client.ts';
import type { TrelloMember } from '../../src/trello/types.ts';

/** Raporlanan panoların üyeleri (yazar hedefleri için), ada göre sıralı. Trello'ya ulaşılamazsa hata mesajı döner. */
export async function boardMembers(config: Config): Promise<{ members: TrelloMember[]; error: string | null }> {
  if (!config.trelloKey || !config.trelloToken || !config.boardIds.length) {
    return { members: [], error: 'Trello bağlantısı ya da pano tanımlı değil (TRELLO_API_KEY, TRELLO_TOKEN, TRELLO_BOARD_IDS).' };
  }
  try {
    const client = createTrelloClient({ key: config.trelloKey, token: config.trelloToken });
    const lists = await Promise.all(
      config.boardIds.map((id) => client.get<TrelloMember[]>(`/boards/${encodeURIComponent(id)}/members`, { fields: 'fullName,username' })),
    );
    const byId = new Map(lists.flat().map((m) => [m.id, m]));
    return { members: [...byId.values()].sort((a, b) => (a.fullName || a.username).localeCompare(b.fullName || b.username, 'tr')), error: null };
  } catch (err) {
    return { members: [], error: err instanceof Error ? err.message : String(err) };
  }
}
