import type { ReactNode } from 'react';

export type Tone = 'good' | 'bad' | 'warn' | 'neutral' | 'accent';

export const btn = {
  primary:
    'inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-linear-to-b from-accent to-accent/90 px-4 text-sm font-semibold text-accent-ink shadow-pop transition hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60',
  secondary:
    'inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink shadow-card transition hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-60',
  quiet:
    'inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium text-muted transition hover:bg-sunken hover:text-ink',
  danger:
    'inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-bad px-4 text-sm font-semibold text-surface transition hover:brightness-110 disabled:opacity-60',
};

/**
 * Girdi kutusu görünümü, genişlik olmadan (yan yana dizilen küçük kutular için, örn. w-24).
 * Telefonda yazı 16px: iOS daha küçük yazılı kutuya dokununca sayfayı yakınlaştırır.
 */
export const fieldBox =
  'block rounded-xl border border-line bg-surface px-3.5 py-2.5 text-base text-ink md:text-sm shadow-card placeholder:text-faint transition focus-visible:border-accent focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/15';
export const field = `${fieldBox} w-full`;

const PILL: Record<Tone, string> = {
  good: 'bg-good-soft text-good',
  bad: 'bg-bad-soft text-bad',
  warn: 'bg-warn-soft text-warn',
  neutral: 'bg-sunken text-muted',
  accent: 'bg-accent-soft text-accent',
};

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${PILL[tone]}`}>{children}</span>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-balance">{title}</h1>
        {description ? <p className="mt-1.5 max-w-[65ch] text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function Card({ title, description, action, children, className = '' }: { title?: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-line bg-surface p-6 shadow-card ${className}`}>
      {title ? (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight">{title}</h2>
            {description ? <p className="mt-1 max-w-[70ch] text-[13px] leading-relaxed text-muted">{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const NOTICE: Record<Tone, string> = {
  good: 'border-good/30 bg-good-soft',
  bad: 'border-bad/30 bg-bad-soft',
  warn: 'border-warn/30 bg-warn-soft',
  neutral: 'border-line bg-sunken',
  accent: 'border-accent/30 bg-accent-soft',
};

export function Notice({ tone = 'neutral', title, children }: { tone?: Tone; title?: string; children: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${NOTICE[tone]}`}>
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={title ? 'mt-1 text-ink/90' : ''}>{children}</div>
    </div>
  );
}

export function SetupError({ message }: { message: string }) {
  return (
    <Notice tone="bad" title="Ayarlar okunamadı">
      <p>{message}</p>
      <p className="mt-1 text-muted">Ortam değişkenlerini (yerelde .env, Vercel'de Settings → Environment Variables) düzeltip sayfayı yenileyin.</p>
    </Notice>
  );
}
