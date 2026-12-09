import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Notice, PageHeader, SetupError } from '../../_components/ui.tsx';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn } from '../../_components/ui.tsx';
import { currentUser } from '../../_lib/auth.ts';
import { panel } from '../../_lib/panel.ts';
import { refreshIfStale } from '../../_lib/refresh.ts';
import { markAllReadAction } from './actions.ts';

export const metadata: Metadata = { title: 'Bildirimler' };
export const dynamic = 'force-dynamic';
// Sayfa açılınca arka planda Trello yenilenebilir (after): bu sayfanın süresini kullanır
export const maxDuration = 120;

const KIND: Record<string, string> = { mention: '@', assigned: '＋', comment: '💬', due_soon: '⏰', overdue: '⚠' };
const when = (iso: string): string => new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Bildirimler (aşama 5): Trello'daki değişikliklerden aktarımda üretilir (@anma, karta atanma, kartıma yorum, teslim tarihi).
 * Uygulamada yazı yazılmadığı için kendi eylemlerimizden bildirim üretilmez. Yalnızca kişi hesabıyla girenler görür.
 */
export default async function NotificationsPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const user = await currentUser();
  if (user?.kind !== 'account') {
    return (
      <>
        <PageHeader title="Bildirimler" />
        <Notice tone="neutral" title="Bildirimler kişi hesabıyla görünür">
          Yönetici şifresiyle girdiniz; bildirimler kişiye özeldir. Kendi hesabınızı <Link href="/hesaplar" className="font-medium text-accent hover:underline">Hesaplar</Link> sayfasından açıp o hesapla girin.
        </Notice>
      </>
    );
  }
  if (!p.repo) return <Notice tone="warn" title="Bildirimler gösterilemez">{p.dbError ?? 'Neon bağlantısı (DATABASE_URL) gerekli.'}</Notice>;
  const [items, boards] = await Promise.all([p.repo.listNotifications(user.memberId), p.repo.boardStatuses().catch(() => [])]);
  refreshIfStale(p.config, p.repo, boards[0]?.syncedAt ?? null);
  const unread = items.filter((n) => !n.read).length;
  return (
    <>
      <PageHeader
        title="Bildirimler"
        description="Sizi anan yorumlar, atandığınız kartlar, kartlarınıza yazılan yorumlar ve teslim tarihleri. Trello'daki değişikliklerden üretilir; sayfa açılınca yenilenir."
        actions={
          unread ? (
            <form action={markAllReadAction}>
              <SubmitButton pending="İşaretleniyor…" className={btn.secondary}>Tümünü okundu işaretle</SubmitButton>
            </form>
          ) : null
        }
      />
      <Card>
        {items.length ? (
          <ul className="divide-y divide-line">
            {items.map((n) => (
              <li key={n.id}>
                <Link href={`/pano?kart=${encodeURIComponent(n.cardId)}`} className="flex gap-3 py-3 transition hover:bg-sunken">
                  <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent">{KIND[n.kind] ?? '•'}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words text-sm ${n.read ? 'text-muted' : 'font-medium'}`}>{n.text}</span>
                    <span className="text-xs text-muted tabular-nums">{when(n.createdAt)}</span>
                  </span>
                  {!n.read ? <span aria-label="Okunmadı" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-accent" /> : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Henüz bildirim yok. Yeni yorum, atama ve teslim tarihleri burada görünür.</p>
        )}
      </Card>
    </>
  );
}
