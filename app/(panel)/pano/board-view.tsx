'use client';

import { useMemo, useState } from 'react';
import type { BoardView as View } from '../../../src/store/board-store.ts';
import { fieldBox } from '../../_components/ui.tsx';
import { CardDialog } from './card-dialog.tsx';

/** Trello etiket renkleri (açık/koyu tema ikisinde de okunur orta tonlar) */
const LABEL_COLORS: Record<string, string> = {
  green: '#4bce97', yellow: '#e2b203', orange: '#fea362', red: '#f87168', purple: '#9f8fef', blue: '#579dff', sky: '#6cc3e0', lime: '#94c748', pink: '#e774bb', black: '#8590a2',
};
const labelColor = (c: string | null): string => LABEL_COLORS[(c ?? '').replace(/_(dark|light)$/, '')] ?? '#8590a2';

const initials = (name: string): string =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toLocaleUpperCase('tr-TR')).join('');

const fold = (s: string): string => s.toLocaleLowerCase('tr-TR');
const dueText = (iso: string): string => new Date(iso).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short' });

/** Salt okunur pano: sütunlar (listeler) ve kartlar; arama ve kişi süzgeci; karta tıklayınca detay. Düzenleme yok (geçiş gününe kadar). */
export function BoardView({ view, initialCardId }: { view: View; initialCardId?: string }) {
  const [q, setQ] = useState('');
  const [member, setMember] = useState('');
  const [openId, setOpenId] = useState<string | null>(initialCardId ?? null);
  const open = openId ? view.cards.find((c) => c.id === openId) : undefined;
  const labels = useMemo(() => new Map(view.labels.map((l) => [l.id, l])), [view.labels]);
  const members = useMemo(() => new Map(view.members.map((m) => [m.id, m.name])), [view.members]);
  const now = Date.now();
  const query = fold(q.trim());
  const visible = (c: View['cards'][number]): boolean =>
    (!member || c.members.includes(member)) && (!query || fold(c.name).includes(query));
  const filtering = !!member || !!query;
  const total = view.cards.filter((c) => !c.separator).length;
  const shown = view.cards.filter((c) => !c.separator && visible(c)).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{view.name}</h1>
          <p className="mt-1 text-sm text-muted">
            Trello'nun yansıması, salt okunur{view.syncedAt ? ` · son aktarım ${new Date(view.syncedAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' })}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kart ara…" aria-label="Kart ara" className={`${fieldBox} w-48`} />
          <select value={member} onChange={(e) => setMember(e.target.value)} aria-label="Kişiye göre süz" className={`${fieldBox} w-44`}>
            <option value="">Herkes</option>
            {view.members.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
          <span className="text-sm text-muted tabular-nums">{filtering ? `${shown} / ${total}` : total} kart</span>
        </div>
      </div>

      <div className="-mx-4 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:px-0">
        {view.lists.map((list) => {
          const cards = view.cards.filter((c) => c.listId === list.id);
          const count = cards.filter((c) => !c.separator).length;
          const matching = cards.filter((c) => !c.separator && visible(c)).length;
          return (
            <section key={list.id} aria-label={list.name} className="w-[82vw] max-w-72 shrink-0 snap-start rounded-2xl border border-line bg-sunken p-2.5 md:w-72">
              <header className="flex items-baseline justify-between gap-2 px-1.5 pb-2">
                <h2 className="min-w-0 break-words text-sm font-semibold">{list.name}</h2>
                <span className="shrink-0 text-xs text-muted tabular-nums">{filtering ? `${matching} / ${count}` : count}</span>
              </header>
              <ul className="flex max-h-[calc(100dvh-15rem)] flex-col gap-2 overflow-y-auto pr-0.5">
                {cards.filter((c) => c.separator || visible(c)).map((c) =>
                  c.separator ? (
                    <li key={c.id} className="px-1.5 pt-2 text-[11px] font-semibold tracking-wider text-faint uppercase">{c.name}</li>
                  ) : (
                    <li key={c.id}>
                      <button type="button" onClick={() => setOpenId(c.id)} className="block w-full rounded-xl border border-line bg-surface p-2.5 text-left text-sm shadow-card transition hover:border-accent">
                        {c.labels.length ? (
                          <div className="mb-1.5 flex flex-wrap gap-1">
                            {c.labels.map((id) => {
                              const l = labels.get(id);
                              return l ? <span key={id} title={l.name} className="h-1.5 w-8 rounded-full" style={{ background: labelColor(l.color) }} /> : null;
                            })}
                          </div>
                        ) : null}
                        <p className="break-words leading-snug">{c.name}</p>
                        {c.hasDescription || c.comments || c.checkTotal || c.attachments ? (
                          <p className="mt-1.5 flex flex-wrap gap-x-2.5 text-[11px] text-muted tabular-nums">
                            {c.hasDescription ? <span title="Açıklama var">≡</span> : null}
                            {c.comments ? <span title="Yorum">💬 {c.comments}</span> : null}
                            {c.attachments ? <span title="Ek">📎 {c.attachments}</span> : null}
                            {c.checkTotal ? <span title="Kontrol listesi" className={c.checkDone === c.checkTotal ? 'text-good' : ''}>☑ {c.checkDone}/{c.checkTotal}</span> : null}
                          </p>
                        ) : null}
                        {c.due || c.members.length ? (
                          <div className="mt-2 flex items-center justify-between gap-2">
                            {c.due ? (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                                  c.dueComplete ? 'bg-good-soft text-good' : Date.parse(c.due) < now ? 'bg-bad-soft text-bad' : 'bg-sunken text-muted'
                                }`}
                              >
                                {dueText(c.due)}
                              </span>
                            ) : (
                              <span />
                            )}
                            <span className="flex -space-x-1.5">
                              {c.members.slice(0, 4).map((id) => (
                                <span key={id} title={members.get(id) ?? ''} className="grid h-6 w-6 place-items-center rounded-full border border-surface bg-accent-soft text-[10px] font-semibold text-accent">
                                  {initials(members.get(id) ?? '?')}
                                </span>
                              ))}
                            </span>
                          </div>
                        ) : null}
                      </button>
                    </li>
                  ),
                )}
              </ul>
            </section>
          );
        })}
      </div>
      {open ? <CardDialog card={open} view={view} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}
