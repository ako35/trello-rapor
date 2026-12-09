'use client';

import { useActionState, useState } from 'react';
import type { MemberAccount } from '../../../src/store/accounts.ts';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn, Card, Notice, Pill } from '../../_components/ui.tsx';
import { accountAction, type AccountsState } from './actions.ts';

const STATE_TEXT = { yok: 'Hesap yok', 'davet-bekliyor': 'Davet bekliyor', aktif: 'Aktif' } as const;
const STATE_TONE = { yok: 'neutral', 'davet-bekliyor': 'warn', aktif: 'good' } as const;

export function AccountsForm({ members, validDays }: { members: MemberAccount[]; validDays: number }) {
  const [state, action] = useActionState<AccountsState, FormData>(accountAction, { version: 0 });
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      {state.error ? <Notice tone="bad" title="Yapılamadı">{state.error}</Notice> : null}
      {state.closed ? <Notice tone="good" title="Hesap kapatıldı">{state.closed} artık giriş yapamaz.</Notice> : null}
      {state.link ? (
        <Notice tone="accent" title={`${state.name} için davet bağlantısı`}>
          <p className="break-all rounded-lg bg-sunken px-3 py-2 font-mono text-xs select-all">{state.link}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" className={btn.secondary} onClick={() => navigator.clipboard?.writeText(state.link!).then(() => setCopied(true)).catch(() => setCopied(false))}>
              {copied ? 'Kopyalandı' : 'Bağlantıyı kopyala'}
            </button>
            <p className="text-xs text-muted">Bağlantı yalnızca şimdi görünür ve {validDays} gün, tek kullanım için geçerli. Kişiye kendiniz iletin; şifreyi kişi kendisi belirler.</p>
          </div>
        </Notice>
      ) : null}
      <Card title="Kişiler" description="Panodaki üyeler. Davet bağlantısıyla her kişi kendi şifresini belirler; sonra Trello kullanıcı adı ve şifresiyle girer.">
        <ul className="divide-y divide-line">
          {members.map((m) => (
            <li key={m.memberId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium">{m.name}</p>
                <p className="text-xs text-muted">@{m.username}{m.lastLoginAt ? ` · son giriş ${new Date(m.lastLoginAt).toLocaleDateString('tr-TR')}` : ''}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone={STATE_TONE[m.state]}>{STATE_TEXT[m.state]}</Pill>
                <form action={action}>
                  <input type="hidden" name="memberId" value={m.memberId} />
                  <SubmitButton name="intent" value="invite" pending="Üretiliyor…" className={btn.secondary}>
                    {m.state === 'aktif' ? 'Şifreyi sıfırlat' : m.state === 'davet-bekliyor' ? 'Yeni davet' : 'Davet bağlantısı'}
                  </SubmitButton>
                </form>
                {m.state !== 'yok' ? (
                  <form action={action}>
                    <input type="hidden" name="memberId" value={m.memberId} />
                    <SubmitButton name="intent" value="close" pending="Kapatılıyor…" className={btn.quiet}>
                      Hesabı kapat
                    </SubmitButton>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
