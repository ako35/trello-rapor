/** Logo: renk geçişli kutuda üç Trello sütununu andıran işaret + ad. */
export function Brand({ subtitle = 'Yönetim paneli' }: { subtitle?: string | null }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-linear-to-br from-accent to-accent-2 shadow-pop">
        <svg viewBox="0 0 28 28" aria-hidden="true" className="h-5 w-5 text-white">
          <rect x="2.4" y="3.6" width="5.6" height="14" rx="1.6" fill="currentColor" />
          <rect x="11.2" y="3.6" width="5.6" height="9" rx="1.6" fill="currentColor" opacity=".85" />
          <rect x="20" y="3.6" width="5.6" height="19" rx="1.6" fill="currentColor" opacity=".7" />
        </svg>
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-[15px] font-semibold tracking-tight">Trello Rapor</span>
        {subtitle ? <span className="text-xs text-muted">{subtitle}</span> : null}
      </span>
    </div>
  );
}
