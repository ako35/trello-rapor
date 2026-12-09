'use client';

import { useActionState } from 'react';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn, Card, Notice } from '../../_components/ui.tsx';
import { migrationAction, type MigrationState } from './actions.ts';

/** Aktar ve karşılaştır düğmeleri; sonuç altında görünür (uzun sürebilir: Trello'yu okur). */
export function MigrationForm({ canRun }: { canRun: boolean }) {
  const [state, action] = useActionState<MigrationState, FormData>(migrationAction, { version: 0 });
  return (
    <Card title="Aktar ve karşılaştır" description="Önce aktarın, sonra karşılaştırın. İkisi de Trello'yu okuduğu için birkaç on saniye sürebilir; sayfayı kapatmayın.">
      <form action={action} className="flex flex-wrap gap-3">
        <SubmitButton name="intent" value="import" pending="Aktarılıyor…" className={btn.primary}>
          Trello'dan aktar
        </SubmitButton>
        <SubmitButton name="intent" value="compare" pending="Karşılaştırılıyor…" className={btn.secondary}>
          Raporları karşılaştır
        </SubmitButton>
      </form>
      {!canRun ? <p className="mt-3 text-sm text-muted">Neon bağlantısı olmadığı için çalışmaz.</p> : null}
      <div className="mt-4 flex flex-col gap-3" aria-live="polite">
        {state.error ? <Notice tone="bad" title="Başarısız">{state.error}</Notice> : null}
        {state.imported?.map((r) => (
          <Notice key={r.boardId} tone="good" title={`Aktarıldı: ${r.boardName}`}>
            {r.cards} kart ve {r.actions} hareket yazıldı ({Math.round(r.ms / 1000)} sn). Hareketler {r.since ? new Date(r.since).toLocaleDateString('tr-TR') : '—'} tarihinden beri.
          </Notice>
        ))}
        {state.compared?.map((c) =>
          c.equal ? (
            <Notice key={c.boardId} tone="good" title={`Fark yok: ${c.boardName}`}>
              İki kaynaktan üretilen rapor birebir aynı ({c.checked.stages} aşama, {c.checked.articles} makale, {c.checked.writers} yazar kontrol edildi).
            </Notice>
          ) : (
            <Notice key={c.boardId} tone="warn" title={`${c.differences.length} fark var: ${c.boardName}`}>
              <ul className="mt-1 flex flex-col gap-2">
                {c.differences.map((d) => (
                  <li key={d.section} className="break-words">
                    <strong>{d.section}</strong>
                    <div className="text-xs text-muted">Trello: {d.trello}</div>
                    <div className="text-xs text-muted">Kendi sistem: {d.internal}</div>
                  </li>
                ))}
              </ul>
            </Notice>
          ),
        )}
      </div>
    </Card>
  );
}
