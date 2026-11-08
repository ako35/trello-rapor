import type { Metadata } from 'next';
import { createTrelloClient, type BoardSummary } from '../../../src/trello/client.ts';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn, Card, Notice, PageHeader, SetupError } from '../../_components/ui.tsx';
import { panel } from '../../_lib/panel.ts';
import { saveBoardsAction } from '../actions.ts';

export const metadata: Metadata = { title: 'Panolar' };
export const dynamic = 'force-dynamic';

export default async function BoardsPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const { durum } = await searchParams;
  const { config } = p;

  const header = <PageHeader title="Panolar" description="Rapora girecek Trello panolarını seçin. Her pano raporda kendi bölümünde yer alır." />;

  if (!config.trelloKey || !config.trelloToken) {
    return (
      <>
        {header}
        <Notice tone="warn" title="Trello bağlantısı yok">
          TRELLO_API_KEY ve TRELLO_TOKEN ortam değişkenlerini ekleyin. Anahtarı https://trello.com/power-ups/admin adresinden alabilirsiniz.
        </Notice>
      </>
    );
  }

  let boards: BoardSummary[] = [];
  let error: string | null = null;
  try {
    boards = (await createTrelloClient({ key: config.trelloKey, token: config.trelloToken }).myBoards()).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const selected = new Set(config.boardIds);
  const isSelected = (b: BoardSummary): boolean => selected.has(b.id) || selected.has(b.shortLink);
  const unreachable = config.boardIds.filter((id) => !boards.some((b) => b.id === id || b.shortLink === id));

  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        {durum === 'kaydedildi' ? <Notice tone="good">Pano seçimi kaydedildi. Sonraki rapor bu panolarla hazırlanacak.</Notice> : null}
        {durum === 'veritabani-yok' || !p.repo ? (
          <Notice tone="warn" title="Seçim kaydedilemez">
            {p.dbError ?? 'Panelden yapılan seçimleri saklamak için Neon bağlantısı (DATABASE_URL) gerekli. Şimdilik TRELLO_BOARD_IDS ortam değişkeni kullanılıyor.'}
          </Notice>
        ) : null}
        {error ? <Notice tone="bad" title="Panolar Trello'dan alınamadı">{error}</Notice> : null}
        {unreachable.length && !error ? (
          <Notice tone="warn" title="Erişilemeyen pano">
            Seçili {unreachable.length === 1 ? 'pano' : 'panolar'} ({unreachable.join(', ')}) bu Trello hesabıyla açılamıyor. Pano silinmiş ya da hesabın erişimi kaldırılmış olabilir; kaydettiğinizde seçimden çıkar.
          </Notice>
        ) : null}

        {!error ? (
          <Card title={`${boards.length} pano`} description={`${boards.filter(isSelected).length} tanesi raporda`}>
            {boards.length ? (
              <form action={saveBoardsAction}>
                <fieldset>
                  <legend className="sr-only">Raporlanacak panolar</legend>
                  <ul className="divide-y divide-line">
                    {boards.map((b) => (
                      <li key={b.id} className="flex items-center gap-3 py-2.5">
                        <input id={`board-${b.id}`} type="checkbox" name="board" value={b.id} defaultChecked={isSelected(b)} className="h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
                        <label htmlFor={`board-${b.id}`} className="min-w-0 flex-1 cursor-pointer">
                          <span className="block truncate text-sm font-medium">{b.name}</span>
                          <span className="font-mono text-xs text-faint">{b.shortLink}</span>
                        </label>
                        <a href={b.url} target="_blank" rel="noopener noreferrer" className="shrink-0 text-xs font-medium text-accent hover:underline">
                          Trello&apos;da aç ↗
                        </a>
                      </li>
                    ))}
                  </ul>
                </fieldset>
                <div className="mt-4 flex justify-end border-t border-line pt-4">
                  <SubmitButton className={btn.primary} pending="Kaydediliyor…">
                    Seçimi kaydet
                  </SubmitButton>
                </div>
              </form>
            ) : (
              <p className="text-sm text-muted">Bu Trello hesabıyla erişilebilen açık pano yok.</p>
            )}
          </Card>
        ) : null}
      </div>
    </>
  );
}
