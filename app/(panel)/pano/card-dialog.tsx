'use client';

import { useEffect, useRef, useState } from 'react';
import type { BoardView, CardDetail } from '../../../src/store/board-store.ts';
import { cardDetailAction } from './actions.ts';

type Card = BoardView['cards'][number];

const LABEL_COLORS: Record<string, string> = {
  green: '#4bce97', yellow: '#e2b203', orange: '#fea362', red: '#f87168', purple: '#9f8fef', blue: '#579dff', sky: '#6cc3e0', lime: '#94c748', pink: '#e774bb', black: '#8590a2',
};
const labelColor = (c: string | null): string => LABEL_COLORS[(c ?? '').replace(/_(dark|light)$/, '')] ?? '#8590a2';
const when = (iso: string): string => new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' });
const size = (b: number | null): string => (b == null ? '' : b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="mb-2 text-xs font-semibold tracking-wider text-faint uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** Kart detayı: salt okunur (Trello'nun yansıması); Esc ya da dışına tıklayınca kapanır. */
export function CardDialog({ card, view, onClose }: { card: Card; view: BoardView; onClose: () => void }) {
  const [state, setState] = useState<{ detail: CardDetail | null; error?: string } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const listName = view.lists.find((l) => l.id === card.listId)?.name ?? '';
  const labels = card.labels.map((id) => view.labels.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
  const names = new Map(view.members.map((m) => [m.id, m.name]));

  useEffect(() => {
    let live = true;
    cardDetailAction(card.id)
      .then((r) => live && setState(r))
      .catch(() => live && setState({ detail: null, error: 'Detay alınamadı.' }));
    return () => {
      live = false;
    };
  }, [card.id]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const d = state?.detail;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 md:items-center md:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="kart-baslik" className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 shadow-pop md:rounded-2xl md:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="kart-baslik" className="break-words text-lg font-semibold leading-snug">{card.name}</h2>
            <p className="mt-0.5 text-sm text-muted">{listName} listesinde</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Kapat" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-sunken hover:text-ink">✕</button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {labels.map((l) => (
            <span key={l.id} className="rounded-md px-2 py-0.5 text-xs font-medium text-black/80" style={{ background: labelColor(l.color) }}>{l.name || 'Etiket'}</span>
          ))}
          {card.due ? <span className="rounded-md bg-sunken px-2 py-0.5 text-xs text-muted tabular-nums">Teslim: {when(card.due)}{card.dueComplete ? ' · tamamlandı' : ''}</span> : null}
          {card.members.map((id) => <span key={id} className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">{names.get(id) ?? '?'}</span>)}
          <a href={card.url} target="_blank" rel="noopener noreferrer" className="ml-auto text-xs font-medium text-accent hover:underline">Trello'da aç ↗</a>
        </div>

        {!state ? <p className="mt-6 text-sm text-muted">Yükleniyor…</p> : null}
        {state?.error ? <p className="mt-6 text-sm text-bad">{state.error}</p> : null}
        {state && !state.error && !d ? <p className="mt-6 text-sm text-muted">Bu kartın detayı henüz aktarılmamış.</p> : null}

        {d ? (
          <>
            {d.description ? <Section title="Açıklama"><p className="break-words text-sm leading-relaxed whitespace-pre-wrap">{d.description}</p></Section> : null}
            {d.checklists.map((cl) => {
              const done = cl.items.filter((i) => i.done).length;
              return (
                <Section key={cl.id} title={`${cl.name || 'Kontrol listesi'} · ${done}/${cl.items.length}`}>
                  {cl.items.length ? <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-good-fill" style={{ width: `${Math.round((done / cl.items.length) * 100)}%` }} /></div> : null}
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {cl.items.map((i) => (
                      <li key={i.id} className={`flex gap-2 ${i.done ? 'text-muted line-through' : ''}`}>
                        <span aria-hidden="true">{i.done ? '☑' : '☐'}</span>
                        <span className="min-w-0 break-words">{i.name}</span>
                      </li>
                    ))}
                  </ul>
                </Section>
              );
            })}
            {d.attachments.length ? (
              <Section title={`Ekler · ${d.attachments.length}`}>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {d.attachments.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2">
                      <a href={a.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-all text-accent hover:underline">{a.name || a.url}</a>
                      <span className="text-xs text-muted tabular-nums">{[a.isUpload ? 'dosya' : 'bağlantı', size(a.bytes), a.date ? when(a.date) : ''].filter(Boolean).join(' · ')}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
            {d.comments.length ? (
              <Section title={`Yorumlar · ${d.comments.length}`}>
                <ul className="flex flex-col gap-3">
                  {d.comments.map((c) => (
                    <li key={c.id} className="rounded-xl bg-sunken p-3 text-sm">
                      <p className="mb-1 text-xs text-muted"><strong className="text-ink">{c.author || (c.memberId && names.get(c.memberId)) || 'Panodan ayrılmış üye'}</strong> · {when(c.date)}</p>
                      <p className="break-words whitespace-pre-wrap">{c.text}</p>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
            {!d.description && !d.checklists.length && !d.attachments.length && !d.comments.length ? <p className="mt-6 text-sm text-muted">Bu kartta açıklama, yorum, kontrol listesi ya da ek yok.</p> : null}
          </>
        ) : null}
        <p className="mt-6 border-t border-line pt-3 text-xs text-faint">Trello'nun yansıması, salt okunur.</p>
      </div>
    </div>
  );
}
