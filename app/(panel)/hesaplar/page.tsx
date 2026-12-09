import type { Metadata } from 'next';
import { INVITE_DAYS } from '../../../src/store/accounts.ts';
import { Notice, PageHeader, SetupError } from '../../_components/ui.tsx';
import { requireAdmin } from '../../_lib/auth.ts';
import { panel } from '../../_lib/panel.ts';
import { AccountsForm } from './accounts-form.tsx';

export const metadata: Metadata = { title: 'Hesaplar' };
export const dynamic = 'force-dynamic';

/** Kişi hesapları (aşama 5): yalnızca yönetici. Kişiler Trello'dan aktarılan pano üyeleridir; önce Trello'dan aktarılmış olmalı. */
export default async function AccountsPage() {
  await requireAdmin();
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  const members = p.repo ? await p.repo.listMemberAccounts().catch(() => []) : [];
  return (
    <>
      <PageHeader title="Hesaplar" description="Ekipteki herkes kendi hesabıyla girer; bildirimler kişiye özel olur. Hesabı siz açmazsınız, yalnızca davet bağlantısı üretirsiniz." />
      {!p.repo ? (
        <Notice tone="warn" title="Hesap açılamaz">{p.dbError ?? 'Hesaplar için Neon bağlantısı (DATABASE_URL) gerekli.'}</Notice>
      ) : members.length ? (
        <AccountsForm members={members} validDays={INVITE_DAYS} />
      ) : (
        <Notice tone="warn" title="Kişi listesi boş">Önce Trello'dan aktarın (Ayarlar → Trello'dan geçiş); panodaki üyeler buraya gelir.</Notice>
      )}
    </>
  );
}
