/** Logo: üç Trello sütununu andıran işaret + ad. */
export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 28 28" aria-hidden="true" className="h-7 w-7 shrink-0 text-accent">
        <rect x="1" y="2" width="7.5" height="24" rx="2" fill="currentColor" opacity=".18" />
        <rect x="10.25" y="2" width="7.5" height="24" rx="2" fill="currentColor" opacity=".18" />
        <rect x="19.5" y="2" width="7.5" height="24" rx="2" fill="currentColor" opacity=".18" />
        <rect x="2.4" y="3.6" width="4.7" height="13" rx="1" fill="currentColor" />
        <rect x="11.65" y="3.6" width="4.7" height="8" rx="1" fill="currentColor" />
        <rect x="20.9" y="3.6" width="4.7" height="17" rx="1" fill="currentColor" />
      </svg>
      <span className="text-[15px] font-bold tracking-tight">Trello Rapor</span>
    </div>
  );
}
