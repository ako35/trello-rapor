'use client';

import { useEffect, useRef, useState } from 'react';

export interface TrendPointView {
  label: string;
  completed: number;
  advanced: number;
}

const SERIES = [
  { key: 'completed', name: 'Yayına alınan', color: 'var(--color-series-1)' },
  { key: 'advanced', name: 'Aşama ilerleyen', color: 'var(--color-series-2)' },
] as const;

const HEIGHT = 220;
const PAD = { top: 22, right: 8, bottom: 28, left: 34 };

/** 1, 2, 5 × 10^k basamaklı "temiz" eksen adımı */
function niceStep(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/** Yalnızca üst köşeleri yuvarlatılmış sütun (taban düz). */
function columnPath(x: number, w: number, top: number, base: number): string {
  const h = base - top;
  const r = Math.min(4, h, w / 2);
  return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${base} Z`;
}

/** Son raporlarda yayına alınan ve aşama ilerleyen makale sayısı: gruplanmış sütun grafiği + üzerine gelince ayrıntı + tablo görünümü. */
export function TrendChart({ points }: { points: TrendPointView[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = Math.max(1, ...points.flatMap((p) => [p.completed, p.advanced]));
  const step = Math.max(1, niceStep(max / 4));
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);

  const plotW = width - PAD.left - PAD.right;
  const base = HEIGHT - PAD.bottom;
  const y = (v: number): number => base - (v / top) * (base - PAD.top);
  const band = plotW / points.length;
  const barW = Math.max(6, Math.min(20, band * 0.28));
  const gap = 2;
  const groupX = (i: number): number => PAD.left + band * i + band / 2 - barW - gap / 2;
  const last = points.length - 1;
  const shown = active ?? null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted" aria-hidden="true">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>

      <div ref={box} className="relative">
        <svg width={width} height={HEIGHT} role="img" aria-label={`Son ${points.length} rapordaki yayına alınan ve aşama ilerleyen makale sayıları`} className="block max-w-full overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} shapeRendering="crispEdges" />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-faint text-[11px] tabular-nums">
                {t}
              </text>
            </g>
          ))}

          {points.map((p, i) => {
            const x0 = groupX(i);
            const values = [p.completed, p.advanced];
            return (
              <g
                key={i}
                tabIndex={0}
                role="listitem"
                aria-label={`${p.label}: ${p.completed} yayına alınan, ${p.advanced} aşama ilerleyen`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="outline-none"
              >
                {/* sütundan geniş, görünmez üzerine gelme alanı */}
                <rect x={PAD.left + band * i} y={PAD.top - 10} width={band} height={base - PAD.top + 10} fill={shown === i ? 'var(--color-sunken)' : 'transparent'} />
                {values.map((v, k) =>
                  v > 0 ? <path key={k} d={columnPath(x0 + k * (barW + gap), barW, y(v), base)} fill={SERIES[k]!.color} /> : null,
                )}
                {i === last
                  ? values.map((v, k) => (
                      <text key={`l${k}`} x={x0 + k * (barW + gap) + barW / 2} y={y(v) - 6} textAnchor="middle" className="fill-ink text-[11px] font-semibold tabular-nums">
                        {v}
                      </text>
                    ))
                  : null}
                <text x={PAD.left + band * i + band / 2} y={HEIGHT - 8} textAnchor="middle" className="fill-muted text-[11px]">
                  {p.label}
                </text>
              </g>
            );
          })}
          <line x1={PAD.left} x2={width - PAD.right} y1={base} y2={base} stroke="var(--color-faint)" strokeWidth={1} shapeRendering="crispEdges" />
        </svg>

        {shown !== null && points[shown] ? (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 min-w-36 -translate-x-1/2 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
            style={{ left: Math.min(Math.max(PAD.left + band * shown + band / 2, 80), width - 80), top: 0 }}
          >
            <p className="mb-1 font-semibold">{points[shown].label}</p>
            {SERIES.map((s) => (
              <p key={s.key} className="flex items-center justify-between gap-4 text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} />
                  {s.name}
                </span>
                <span className="font-semibold text-ink tabular-nums">{points[shown]![s.key]}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted hover:text-ink">Tablo olarak göster</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm tabular-nums">
            <thead>
              <tr className="text-xs text-faint">
                <th className="py-1 pr-4 font-medium">Rapor</th>
                <th className="py-1 pr-4 font-medium">Yayına alınan</th>
                <th className="py-1 font-medium">Aşama ilerleyen</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="py-1 pr-4">{p.label}</td>
                  <td className="py-1 pr-4">{p.completed}</td>
                  <td className="py-1">{p.advanced}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
