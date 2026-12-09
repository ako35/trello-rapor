import type { Metadata } from 'next';
import Link from 'next/link';
import { Notice, SetupError } from '../../_components/ui.tsx';
import { panel } from '../../_lib/panel.ts';
import { refreshIfStale } from '../../_lib/refresh.ts';
import { BoardView } from './board-view.tsx';

export const metadata: Metadata = { title: 'Pano' };
export const dynamic = 'force-dynamic';
// Sayfa açılınca arka planda Trello yenilenebilir (after): bu sayfanın süresini kullanır
export const maxDuration = 120;

/**
 * Kendi pano sistemi, aşama 3: panonun Trello'nun yansıması olarak SALT OKUNUR görünümü (listeler, kartlar, üyeler,
 * etiketler, teslim tarihleri). Trello'ya hiçbir şey yazılmaz ve uygulamada düzenleme yoktur: günlük senkron Trello'daki
 * hâli geri getirirdi; kart taşıma ve düzenleme geçiş gününe kadar kapalıdır (kullanıcı kararı 2026-12-10).
 */
export default async function BoardPage({ searchParams }: { searchParams: Promise<{ kart?: string }> }) {
  const { kart } = await searchParams;
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  if (!p.repo) {
    return <Notice tone="warn" title="Pano gösterilemez">{p.dbError ?? 'Pano için Neon bağlantısı (DATABASE_URL) gerekli.'}</Notice>;
  }
  const boardId = p.config.boardIds[0];
  const view = boardId ? await p.repo.boardView(boardId).catch(() => null) : null;
  if (!view) {
    return (
      <Notice tone="warn" title="Pano henüz aktarılmamış">
        Önce Trello'dan aktarın: <Link href="/gecis" className="font-medium text-accent hover:underline">Trello'dan geçiş</Link> sayfasında "Trello'dan aktar" düğmesine basın.
      </Notice>
    );
  }
  // Son aktarım 10 dakikadan eskiyse yanıttan sonra arka planda yenilenir (yalnızca Trello'dan okuma)
  refreshIfStale(p.config, p.repo, view.syncedAt);
  return (
    <div className="pano-sayfa">
      <BoardView view={view} initialCardId={view.cards.some((c) => c.id === kart) ? kart : undefined} />
    </div>
  );
}
