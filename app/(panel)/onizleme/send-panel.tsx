'use client';

import { useActionState, useState } from 'react';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn, Notice } from '../../_components/ui.tsx';
import { sendNowAction, type SendState } from '../actions.ts';

/** "Şimdi gönder": önce alıcıları gösterip onay ister; gönderim sonucu aynı yerde görünür. */
export function SendPanel({ recipients, missing, archived }: { recipients: string[]; missing: string[]; archived: boolean }) {
  const [state, action] = useActionState<SendState, FormData>(sendNowAction, null);
  const [confirming, setConfirming] = useState(false);

  if (missing.length) {
    return (
      <p className="text-sm text-muted">
        Göndermek için eksik: <span className="text-ink">{missing.join(', ')}</span>.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {state ? <Notice tone={state.tone}>{state.message}</Notice> : null}

      {confirming ? (
        <form action={action} onSubmit={() => setConfirming(false)} className="flex flex-col gap-3">
          <div className="rounded-lg border border-line bg-sunken p-3 text-sm">
            <p className="font-medium">Rapor şu adreslere gidecek:</p>
            <ul className="mt-1 flex flex-col gap-0.5 font-mono text-xs break-all text-muted">
              {recipients.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
          {archived ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="force" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
              <span>
                Bugün gönderildiyse de gönder
                <span className="block text-xs text-muted">Aynı dönemin ikinci kez gönderilmesini engelleyen korumayı bir kez atlar.</span>
              </span>
            </label>
          ) : null}
          <div className="flex gap-2">
            <SubmitButton className={`${btn.primary} flex-1`} pending="Gönderiliyor…">
              Gönder
            </SubmitButton>
            <button type="button" className={btn.secondary} onClick={() => setConfirming(false)}>
              Vazgeç
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="text-sm text-muted">
            {recipients.length} alıcıya gider{archived ? ' ve arşive kaydedilir' : ''}.
          </p>
          <button type="button" className={btn.primary} onClick={() => setConfirming(true)}>
            Şimdi gönder…
          </button>
        </>
      )}
    </div>
  );
}
