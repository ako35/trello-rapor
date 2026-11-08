import type { FetchLike } from '../trello/client.ts';

export interface MailMessage {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
}

export interface Mailer {
  /** false: anahtar yok, gönderim yapılmaz (dry-run) */
  readonly live: boolean;
  send(msg: MailMessage): Promise<{ id: string | null }>;
}

export class MailError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'MailError';
  }
}

const ENDPOINT = 'https://api.resend.com/emails';

/** Resend HTTP API'si (https://resend.com/docs/api-reference/emails/send-email). */
export function createResendMailer(
  apiKey: string | undefined,
  opts: { fetch?: FetchLike; sleep?: (ms: number) => Promise<void> } = {},
): Mailer {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  return {
    live: Boolean(apiKey),
    async send(msg) {
      if (!apiKey) throw new MailError('RESEND_API_KEY tanımlı değil; e-posta gönderilemez.', 0);
      const body = JSON.stringify({ from: msg.from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text });

      for (let attempt = 0; ; attempt++) {
        const res = await doFetch(ENDPOINT, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body,
          signal: AbortSignal.timeout(30_000),
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as { id?: string };
          return { id: data.id ?? null };
        }
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
          await sleep(1_500 * (attempt + 1));
          continue;
        }
        const detail = (await res.json().catch(() => null)) as { message?: string } | null;
        const hint =
          res.status === 401 || res.status === 403
            ? ' RESEND_API_KEY değerini ve REPORT_FROM adresinin alan adının Resend\'de doğrulandığını kontrol edin.'
            : '';
        throw new MailError(`E-posta gönderilemedi (${res.status})${detail?.message ? `: ${detail.message}` : ''}.${hint}`, res.status);
      }
    },
  };
}
