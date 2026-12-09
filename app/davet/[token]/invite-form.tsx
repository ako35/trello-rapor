'use client';

import { useActionState } from 'react';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn, field } from '../../_components/ui.tsx';
import { acceptInviteAction } from './actions.ts';

export function InviteForm({ token }: { token: string }) {
  const [state, action] = useActionState(acceptInviteAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-medium">Yeni şifre</label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required autoFocus className={field} />
        <p className="text-xs text-muted">En az 8 karakter. Şifrenizi yalnızca siz bilirsiniz.</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="confirm" className="text-sm font-medium">Şifre (tekrar)</label>
        <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required className={field} aria-invalid={!!state?.error} aria-describedby={state?.error ? 'invite-error' : undefined} />
        {state?.error ? <p id="invite-error" role="alert" className="text-sm text-bad">{state.error}</p> : null}
      </div>
      <SubmitButton className={`${btn.primary} w-full`} pending="Kaydediliyor…">Şifremi belirle ve gir</SubmitButton>
    </form>
  );
}
