'use client';

import { useActionState } from 'react';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn, field, Notice } from '../../_components/ui.tsx';
import { sendTestAction, type SendState } from '../actions.ts';

/** Raporu yalnızca bir adrese göndererek gelen kutusunda (Gmail, Outlook, telefon) görünümünü denemek için. */
export function TestPanel({ demo, ready }: { demo: boolean; ready: boolean }) {
  const [state, action] = useActionState<SendState, FormData>(sendTestAction, null);
  if (!ready) return <p className="text-sm text-muted">Test için RESEND_API_KEY ve REPORT_FROM tanımlanmalı.</p>;
  return (
    <form action={action} className="flex flex-col gap-3">
      {state ? <Notice tone={state.tone}>{state.message}</Notice> : null}
      <input type="hidden" name="demo" value={demo ? '1' : '0'} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="testTo" className="text-sm font-medium">
          Adres
        </label>
        <input id="testTo" name="testTo" type="email" required placeholder="ben@sirketim.com" autoComplete="email" className={field} />
        <p className="text-xs text-muted">
          Konusu &quot;[Test]&quot; ile başlar, arşive girmez. Spam puanı için mail-tester.com&apos;un verdiği adrese de gönderebilirsiniz.
        </p>
      </div>
      <SubmitButton className={btn.secondary} pending="Gönderiliyor…">
        Test e-postası gönder{demo ? ' (örnek veri)' : ''}
      </SubmitButton>
    </form>
  );
}
