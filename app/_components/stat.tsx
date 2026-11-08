/** Özet kutusu: değer + (varsa) önceki rapora göre değişim. good: artışın iyi mi kötü mü olduğu. */
export function Stat({ label, value, current, previous, good = 'up', unit = '' }: { label: string; value: string; current?: number; previous?: number; good?: 'up' | 'down' | 'none'; unit?: string }) {
  let delta = null;
  if (current !== undefined && previous !== undefined) {
    const d = current - previous;
    if (d === 0) {
      delta = <p className="mt-1 text-xs text-faint">= önceki raporla aynı</p>;
    } else {
      const up = d > 0;
      const better = good === 'none' ? null : (good === 'up') === up;
      const tone = better === null ? 'text-muted' : better ? 'text-good' : 'text-bad';
      delta = (
        <p className={`mt-1 text-xs font-semibold ${tone}`}>
          {up ? '▲' : '▼'} {Math.abs(d)}
          {unit} <span className="font-normal text-faint">önceki rapora göre</span>
        </p>
      );
    }
  }
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface px-4 py-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {delta}
    </div>
  );
}
