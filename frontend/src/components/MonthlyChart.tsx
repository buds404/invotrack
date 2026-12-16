import { useEffect, useRef, useState } from "react";

import { formatMoney, monthLabel } from "../lib/format";

interface Point {
  month: string;
  invoiced: string;
  collected: string;
}

const SERIES = [
  { key: "invoiced", label: "Invoiced", color: "var(--color-series-invoiced)" },
  { key: "collected", label: "Collected", color: "var(--color-series-collected)" },
] as const;

/** Nice round axis maximum: 1, 2, 2.5 or 5 times a power of ten. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (value <= step * power) return step * power;
  }
  return 10 * power;
}

/** Grouped bars: invoiced vs collected per month. One axis, thin bars, hover for values. */
export function MonthlyChart({
  points,
  currency,
  width: initialWidth = 560,
  height = 200,
}: {
  points: Point[];
  currency: string;
  /** Starting size in SVG units, used until the real width is measured. */
  width?: number;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // Draw at the width the chart actually gets, so labels stay at their real size on any screen.
  const box = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setMeasured(Math.max(280, Math.round(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const width = measured ?? initialWidth;
  const values = points.flatMap((p) => [Number(p.invoiced), Number(p.collected)]);
  const max = niceMax(Math.max(0, ...values));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);

  const left = 52;
  const bottom = 24;
  const top = 8;
  const plotW = width - left - 8;
  const plotH = height - bottom - top;
  const group = plotW / Math.max(1, points.length);
  const barW = Math.min(24, group / 4);
  const y = (v: number) => top + plotH - (v / max) * plotH;

  return (
    <div className="relative" ref={box}>
      <div className="mb-3 flex items-center gap-4 text-[12px] text-ink-2">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label="Invoiced and collected amounts for the last six months"
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={left}
              x2={width - 8}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--color-line)"
              strokeDasharray={t === 0 ? undefined : "2 4"}
            />
            <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-4 text-[10.5px]">
              {formatMoney(t, currency, { compact: true })}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const cx = left + group * i + group / 2;
          return (
            <g key={p.month} onMouseEnter={() => setHover(i)}>
              <rect
                x={cx - group / 2}
                y={top}
                width={group}
                height={plotH}
                fill={hover === i ? "rgb(0 0 0 / 0.03)" : "transparent"}
              />
              {SERIES.map((s, si) => {
                const v = Number(p[s.key]);
                const h = Math.max(v > 0 ? 2 : 0, (v / max) * plotH);
                const x = cx + (si === 0 ? -barW - 1 : 1);
                return <path key={s.key} d={roundedTop(x, top + plotH - h, barW, h, Math.min(4, h))} fill={s.color} />;
              })}
              <text x={cx} y={height - 6} textAnchor="middle" className="fill-ink-3 text-[11px]">
                {monthLabel(p.month)}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && points[hover] && (
        <div
          className="pointer-events-none absolute top-8 z-10 min-w-40 rounded-lg bg-surface px-3 py-2 text-[12px] shadow-pop"
          style={{
            left: `${((left + group * hover + group / 2) / width) * 100}%`,
            transform: hover > points.length / 2 ? "translateX(calc(-100% - 16px))" : "translateX(16px)",
          }}
        >
          <div className="mb-1 font-medium">
            {new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(
              new Date(`${points[hover].month}-01T00:00:00`),
            )}
          </div>
          {SERIES.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-ink-3">
                <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="tabular font-medium">{formatMoney(points[hover]![s.key], currency)}</span>
            </div>
          ))}
        </div>
      )}
      <table className="sr-only">
        <caption>Invoiced and collected by month</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>Invoiced</th>
            <th>Collected</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.month}>
              <td>{p.month}</td>
              <td>{formatMoney(p.invoiced, currency)}</td>
              <td>{formatMoney(p.collected, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return "";
  const radius = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + w - radius}Q${x + w},${y} ${x + w},${y + radius}V${y + h}Z`;
}
