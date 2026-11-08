'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

/** Form gönderilirken kendini kilitleyen ve bekleme yazısı gösteren düğme. */
export function SubmitButton({ children, pending, className, name, value }: { children: ReactNode; pending: string; className: string; name?: string; value?: string }) {
  const status = useFormStatus();
  return (
    <button type="submit" className={className} disabled={status.pending} aria-busy={status.pending} name={name} value={value}>
      {status.pending ? pending : children}
    </button>
  );
}
