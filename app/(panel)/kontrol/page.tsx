import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import type { Config } from '../../../src/config.ts';
import type { Repository } from '../../../src/db/repository.ts';
import { runDiagnostics, type Check, type CheckStatus } from '../../../src/diagnostics.ts';
import { Card, PageHeader, Pill, SetupError, btn } from '../../_components/ui.tsx';
import { panel } from '../../_lib/panel.ts';

export const metadata: Metadata = { title: 'Kurulum kontrolü' };
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const LABEL: Record<CheckStatus, string> = { ok: 'Hazır', warn: 'Uyarı', fail: 'Hata' };
const TONE: Record<CheckStatus, 'good' | 'warn' | 'bad'> = { ok: 'good', warn: 'warn', fail: 'bad' };
const ICON: Record<CheckStatus, string> = { ok: '✓', warn: '!', fail: '✕' };

async function Results({ config, repo, dbError }: { config: Config; repo: Repository | null; dbError: string | null }) {
  const checks = await runDiagnostics(config, { env: process.env, repo, dbError });
  const groups = [...new Set(checks.map((c) => c.group))];
  const fails = checks.filter((c) => c.status === 'fail').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted" role="status">
        {fails ? `${fails} hata` : 'Hata yok'}
        {warns ? `, ${warns} uyarı` : ''} · {checks.length} kontrol
      </p>
      {groups.map((g) => (
        <Card key={g} title={g}>
          <ul className="divide-y divide-line">
            {checks
              .filter((c: Check) => c.group === g)
              .map((c, i) => (
                <li key={i} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${c.status === 'ok' ? 'bg-good-soft text-good' : c.status === 'warn' ? 'bg-warn-soft text-warn' : 'bg-bad-soft text-bad'}`}>
                    {ICON[c.status]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words">{c.title}</p>
                    <p className="mt-0.5 text-sm break-words text-muted">{c.detail}</p>
                  </div>
                  <Pill tone={TONE[c.status]}>{LABEL[c.status]}</Pill>
                </li>
              ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

export default async function CheckPage() {
  const p = await panel();
  if (!p.ok) return <SetupError message={p.error} />;
  return (
    <>
      <PageHeader
        title="Kurulum kontrolü"
        description="Trello, Resend, Neon ve ayarların gerçekten çalışıp çalışmadığını denetler. Hiçbir şey göndermez ve kaydetmez."
        actions={
          <Link href="/kontrol" className={btn.secondary} prefetch={false}>
            Yeniden çalıştır
          </Link>
        }
      />
      <Suspense
        fallback={
          <p className="text-sm text-muted" aria-busy="true">
            Trello panoları ve Resend alan adı denetleniyor…
          </p>
        }
      >
        <Results config={p.config} repo={p.repo} dbError={p.dbError} />
      </Suspense>
    </>
  );
}
