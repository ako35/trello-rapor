'use client';

import { useActionState } from 'react';
import { SubmitButton } from '../_components/submit-button.tsx';
import { btn, field } from '../_components/ui.tsx';
import { loginAction } from './actions.ts';

export function LoginForm() {
  const [state, action] = useActionState(loginAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="username" className="text-sm font-medium">
          Kullanıcı adı
        </label>
        <input id="username" name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="Trello kullanıcı adınız" className={field} />
        <p className="text-xs text-muted">Yönetici şifresiyle giriyorsanız boş bırakın.</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-medium">
          Şifre
        </label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className={field} aria-invalid={!!state?.error} aria-describedby={state?.error ? 'login-error' : undefined} />
        {state?.error ? (
          <p id="login-error" role="alert" className="text-sm text-bad">
            {state.error}
          </p>
        ) : null}
      </div>
      <SubmitButton className={`${btn.primary} w-full`} pending="Giriş yapılıyor…">
        Giriş yap
      </SubmitButton>
    </form>
  );
}
