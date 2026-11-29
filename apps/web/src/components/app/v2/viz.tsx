"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { PublicKey } from "@solana/web3.js";
import { fmtDuration, fmtRatioBps, fmtTime, fmtUsdc, fmtUsdcCompact, ratioBpsOf, shortAddr, usdcFloat } from "@/lib/app/format";
import type { PriceView } from "@/lib/app/v2/models";
import { useNow } from "@/lib/app/store";
import { cx } from "../primitives";

const ZERO = BigInt(0);

// ---------------------------------------------------------------------------
// Live Pyth price
// ---------------------------------------------------------------------------

const PRICE_ERROR_TEXT: Record<string, string> = {
  InvalidPriceAccount: "not a verified Pyth update",
  WrongPriceFeed: "wrong feed",
  StalePrice: "too old for the pool",
  PriceConfidenceTooWide: "confidence too wide",
};

/** A Pyth price with its age against the pool's limit. Ticks every second between reads. */
export function PriceTag({ price, maxAge, compact }: { price: PriceView | undefined; maxAge: number; compact?: boolean }) {
  const now = useNow();
  if (!price) return <span className="num text-[0.8rem] text-steel">No price account</span>;
  if (!price.update) return <span className="num text-[0.8rem] text-breach">Price account missing</span>;
  const age = now ? Math.max(0, now - price.update.publishTime) : price.age ?? 0;
  const fresh = price.check.ok && age <= maxAge;
  const reason = !price.check.ok ? PRICE_ERROR_TEXT[price.check.error] ?? price.check.error : age > maxAge ? "too old for the pool" : null;
  const conf = Number(price.update.conf) * Math.pow(10, price.update.expo);
  return (
    <span className={cx("inline-flex min-w-0 flex-col", compact ? "gap-0.5" : "gap-1")}>
      <span className="flex items-baseline gap-2">
        <span className={cx("num font-medium", compact ? "text-[0.86rem]" : "text-[1.15rem]", fresh ? "text-ink" : "text-warn")}>
          ${(price.value ?? 0).toFixed(price.value && price.value < 10 ? 4 : 2)}
        </span>
        {!compact ? <span className="num text-[0.72rem] text-steel">± {conf.toFixed(conf < 1 ? 4 : 2)}</span> : null}
      </span>
      <span className={cx("num text-[0.68rem]", fresh ? "text-steel" : "text-warn")}>
        {price.label} · Pyth, {fmtDuration(age)} old{reason ? `: ${reason}` : ` (limit ${fmtDuration(maxAge)})`}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Timelines: the redemption epoch and the Fender window
// ---------------------------------------------------------------------------

/** The open epoch as a bar that fills toward its end. */
export function EpochBar({ endsAt, length, id }: { endsAt: number; length: number; id: number }) {
  const now = useNow();
  const start = endsAt - length;
  const frac = now ? Math.max(0, Math.min(1, (now - start) / Math.max(1, length))) : 0;
  const left = now ? endsAt - now : length;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[0.86rem]">
          Epoch <span className="num">{id}</span>
        </span>
        <span className={cx("num text-[0.8rem]", left <= 0 ? "text-ok" : "text-ink")}>{left > 0 ? `closes in ${fmtDuration(left)}` : "ended: ready to process"}</span>
      </div>
      <div className="relative h-1.5 w-full bg-seam" role="meter" aria-label={`Epoch ${id} elapsed`} aria-valuemin={0} aria-valuemax={length} aria-valuenow={Math.round(frac * length)}>
        <div className={cx("absolute inset-y-0 left-0 transition-[width] duration-1000 ease-linear", left <= 0 ? "bg-ok" : "bg-ink")} style={{ width: `${frac * 100}%` }} />
      </div>
    </div>
  );
}

/**
 * The Fender redemption window over one period: the open stretch drawn on the
 * period, with now marked. Windows repeat every `period` from `anchor`.
 */
export function WindowBar({ anchor, period, length }: { anchor: number; period: number; length: number }) {
  const now = useNow();
  if (period <= 0) return <p className="text-[0.84rem] text-steel">Fender can redeem at any time (no windows).</p>;
  const t = now || anchor;
  const r = (((t - anchor) % period) + period) % period;
  const open = r < length;
  const start = t - r;
  const nextOpen = open ? start : start + period;
  const closes = open ? start + length : nextOpen + length;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className={cx("text-[0.86rem] font-medium", open ? "text-ok" : "text-ink")}>{open ? "Window open" : "Window closed"}</span>
        <span className="num text-[0.8rem] text-ink">{open ? `closes in ${fmtDuration(closes - t)}` : `opens in ${fmtDuration(nextOpen - t)}`}</span>
      </div>
      <div className="relative h-3 w-full border border-seam bg-concrete" aria-hidden>
        <div className="absolute inset-y-0 left-0 bg-ok/25" style={{ width: `${(length / period) * 100}%` }} />
        <div className="absolute -top-1 bottom-[-4px] w-[2px] bg-ink" style={{ left: `calc(${(r / period) * 100}% - 1px)` }} />
      </div>
      <p className="num text-[0.7rem] text-steel">
        Open {fmtDuration(length)} of every {fmtDuration(period)}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Approval stamps (Squads threshold)
// ---------------------------------------------------------------------------

/**
 * One stamped plate per signature the council needs. A plate is struck when a
 * member approves; extra approvals beyond the threshold add plates.
 */
export function ApprovalStamps({ approved, threshold, you }: { approved: PublicKey[]; threshold: number; you?: PublicKey | null }) {
  const slots = Math.max(threshold, approved.length);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" aria-label={`${approved.length} of ${threshold} approvals`}>
      {Array.from({ length: slots }, (_, i) => {
        const k = approved[i];
        const mine = !!(k && you && k.equals(you));
        return (
          <span
            key={i}
            title={k ? `Approved by ${k.toBase58()}` : "Waiting for an approval"}
            className={cx(
              "inline-flex h-6 min-w-[4.25rem] items-center justify-center rounded-[2px] border-[1.5px] px-1.5 font-mono text-[0.6rem] uppercase tracking-[0.06em]",
              k ? (mine ? "border-rope text-rope-ink" : "border-ink text-ink") : "border-dashed border-seam text-steel",
            )}
          >
            {k ? (mine ? "You" : shortAddr(k, 3)) : "Open"}
          </span>
        );
      })}
      <span className="num ml-1 text-[0.72rem] text-steel">
        {approved.length}/{threshold}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Waterfall (v2: collateral at haircut value)
// ---------------------------------------------------------------------------

export interface WaterfallLine {
  /** Collateral value counted for the line, capped at its debt (null when it cannot be valued). */
  value: bigint | null;
  debt: bigint;
}

/** Loss order from live values: collateral value first, then Fender, then Senior. */
export function WaterfallV2({ lines, fender, senior, recovery, symbol }: { lines: WaterfallLine[]; fender: bigint; senior: bigint; recovery: bigint; symbol: string }) {
  let collateral = ZERO;
  let unsecured = ZERO;
  let debt = ZERO;
  let unvalued = 0;
  for (const l of lines) {
    debt += l.debt;
    if (l.value === null) {
      unvalued++;
      unsecured += l.debt;
      continue;
    }
    const c = l.value < l.debt ? l.value : l.debt;
    collateral += c;
    unsecured += l.debt - c;
  }
  const axis = collateral + fender + senior;
  const w = (v: bigint) => (axis === ZERO ? 0 : (usdcFloat(v) / usdcFloat(axis)) * 100);
  const seniorHit = unsecured > fender ? unsecured - fender : ZERO;
  const fenderLeft = fender > unsecured ? fender - unsecured : ZERO;
  const steps = [
    { name: "Borrower collateral", value: collateral, swatch: "bg-steel", note: "At haircut value, capped per asset. Seized at default up to each line's debt." },
    { name: "Fender", value: fender, swatch: "bg-rope", note: "Absorbs whatever collateral does not cover, until it reaches zero." },
    { name: "Senior", value: senior, swatch: "bg-ink", note: "Loses only the part of a loss larger than Fender's whole value." },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="relative pt-7">
        {axis > ZERO && debt > ZERO ? (
          <>
            <span className={cx("label absolute top-0 whitespace-nowrap", w(debt) > 55 ? "-translate-x-full pr-1.5" : "pl-1.5")} style={{ left: `${Math.min(100, w(debt))}%` }}>
              All lines lost: {fmtUsdcCompact(debt)}
            </span>
            <span aria-hidden className="absolute top-5 bottom-[-6px] w-[2px] bg-breach" style={{ left: `calc(${Math.min(100, w(debt))}% - 1px)` }} />
          </>
        ) : null}
        <div className="flex h-9 w-full gap-[2px] overflow-hidden border border-seam bg-concrete" role="img" aria-label="Loss order: collateral, then Fender, then Senior">
          {axis === ZERO ? <span className="label m-auto">No value yet</span> : null}
          <span className="h-full bg-steel/70" style={{ width: `${w(collateral)}%` }} />
          <span className="h-full bg-rope" style={{ width: `${w(fender)}%` }} />
          <span className="h-full bg-ink" style={{ width: `${w(senior)}%` }} />
        </div>
      </div>
      <ol className="divide-y divide-seam border-y border-seam">
        {steps.map((s, i) => (
          <li key={s.name} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 py-3">
            <span className="num text-[0.75rem] text-steel">{i + 1}</span>
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[0.92rem] font-medium">
                <i className={cx("h-2.5 w-2.5 shrink-0", s.swatch)} aria-hidden />
                {s.name}
              </p>
              <p className="mt-0.5 text-[0.8rem] leading-snug text-steel">{s.note}</p>
            </div>
            <span className="num text-right text-[0.95rem]">{fmtUsdc(s.value, 0)}</span>
          </li>
        ))}
      </ol>
      <p className="text-[0.86rem] leading-relaxed text-steel">
        {debt === ZERO ? (
          "No line owes anything, so there is nothing at risk."
        ) : seniorHit === ZERO ? (
          <>
            If every line failed today and only collateral came back at haircut value, the loss would be{" "}
            <span className="num text-ink">{fmtUsdc(unsecured, 0)}</span> {symbol}. Fender covers it with <span className="num text-ink">{fmtUsdc(fenderLeft, 0)}</span> to spare.
          </>
        ) : (
          <>
            If every line failed today and only collateral came back, the loss would be <span className="num text-ink">{fmtUsdc(unsecured, 0)}</span> {symbol}: Fender
            goes to zero and Senior loses <span className="num text-breach">{fmtUsdc(seniorHit, 0)}</span>.
          </>
        )}{" "}
        {recovery > ZERO ? (
          <>
            Seized collateral already held for sale is marked at <span className="num text-ink">{fmtUsdc(recovery)}</span> and sits inside pool value.
          </>
        ) : null}
        {unvalued ? ` ${unvalued} line${unvalued === 1 ? "" : "s"} could not be valued (stale price) and count as fully unsecured here.` : ""}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// History chart
// ---------------------------------------------------------------------------

export interface ChartSeries {
  key: string;
  label: string;
  /** CSS color for the mark (a token var). */
  color: string;
  /** "step": the value holds until the next point. "points": discrete observations joined by a line. */
  mode: "step" | "points";
  points: Array<{ t: number; y: number; note?: string }>;
  dashed?: boolean;
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setW(Math.floor(entries[0]!.contentRect.width)));
    ro.observe(el);
    setW(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const FMT_SECONDS = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const FMT_MINUTES = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const FMT_DAYS = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
/** Axis time labels at the precision the span needs. */
function timeLabel(t: number, span: number): string {
  const d = new Date(t * 1000);
  if (span < 2 * 3_600) return FMT_SECONDS.format(d);
  if (span < 3 * 86_400) return FMT_MINUTES.format(d);
  return FMT_DAYS.format(d);
}

function niceTicks(min: number, max: number, n = 4): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

function valueAt(s: ChartSeries, t: number): number | null {
  let v: number | null = null;
  for (const p of s.points) {
    if (p.t <= t) v = p.y;
    else break;
  }
  return s.mode === "step" ? v : s.points.find((p) => p.t === t)?.y ?? null;
}

/**
 * A small line chart: hairline grid, 2px lines, 8px end markers with a surface
 * ring, direct end labels, a crosshair that snaps to the nearest observation
 * (pointer or arrow keys), and a table view.
 */
export function LineChart({
  series,
  format,
  height = 180,
  yMin,
  yMax,
  caption,
}: {
  series: ChartSeries[];
  format: (y: number) => string;
  height?: number;
  yMin?: number;
  yMax?: number;
  caption: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const tableId = useId();
  const [hover, setHover] = useState<number | null>(null);
  // Y ticks sit in the left margin; the right margin is kept for the series end labels.
  const pad = { l: 46, r: 96, t: 10, b: 22 };
  const all = series.flatMap((s) => s.points);
  const times = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p.t)))].sort((a, b) => a - b), [series]);
  const t0 = times[0] ?? 0;
  const t1 = times[times.length - 1] ?? 1;
  const ys = all.map((p) => p.y);
  let lo = yMin ?? Math.min(...ys);
  let hi = yMax ?? Math.max(...ys);
  if (!(hi > lo)) {
    const m = Math.abs(lo) * 0.01 || 0.01;
    lo -= m;
    hi += m;
  } else if (yMin === undefined || yMax === undefined) {
    const m = (hi - lo) * 0.12;
    if (yMin === undefined) lo -= m;
    if (yMax === undefined) hi += m;
  }
  const iw = Math.max(1, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const x = (t: number) => pad.l + (t1 === t0 ? iw : ((t - t0) / (t1 - t0)) * iw);
  const y = (v: number) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
  const ticks = niceTicks(lo, hi, 3);
  const xTicks = times.length > 1 ? [t0, t0 + (t1 - t0) / 2, t1] : [t0];

  const path = (s: ChartSeries) => {
    if (!s.points.length) return "";
    let d = "";
    s.points.forEach((p, i) => {
      if (i === 0) d += `M${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`;
      else if (s.mode === "step") d += `H${x(p.t).toFixed(1)}V${y(p.y).toFixed(1)}`;
      else d += `L${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`;
    });
    if (s.mode === "step") d += `H${x(t1).toFixed(1)}`;
    return d;
  };

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0;
    times.forEach((t, i) => {
      if (Math.abs(x(t) - px) < Math.abs(x(times[best]!) - px)) best = i;
    });
    setHover(best);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight") setHover((h) => Math.min(times.length - 1, (h ?? -1) + 1));
    else if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? times.length) - 1));
    else if (e.key === "Escape") setHover(null);
    else return;
    e.preventDefault();
  };
  const ht = hover !== null ? times[hover] : null;
  // Direct end labels only when they cannot collide; the legend carries identity otherwise.
  const ends = series.map((s) => s.points[s.points.length - 1]).filter((p): p is NonNullable<typeof p> => !!p).map((p) => y(p.y));
  const labelsFit = ends.every((a, i) => ends.every((b, j) => i === j || Math.abs(a - b) >= 14));

  return (
    <figure className="flex flex-col gap-3">
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 ? (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={caption}
            aria-describedby={tableId}
            tabIndex={0}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
            className="block touch-pan-y outline-none focus-visible:outline-2 focus-visible:outline-rope"
          >
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.l} x2={pad.l + iw} y1={y(v)} y2={y(v)} stroke="var(--seam)" strokeWidth={1} />
                <text x={pad.l - 6} y={y(v) + 3} textAnchor="end" className="fill-steel font-mono text-[9px]">
                  {format(v)}
                </text>
              </g>
            ))}
            {xTicks.map((t, i) => (
              <text
                key={t}
                x={x(t)}
                y={height - 6}
                textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"}
                className="fill-steel font-mono text-[9px]"
              >
                {timeLabel(t, t1 - t0)}
              </text>
            ))}
            {series.map((s) => (
              <path
                key={s.key}
                d={path(s)}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={s.dashed ? "4 3" : undefined}
              />
            ))}
            {series.map((s) =>
              s.mode === "points"
                ? s.points.map((p) => <circle key={`${s.key}${p.t}`} cx={x(p.t)} cy={y(p.y)} r={3} fill={s.color} stroke="var(--slab)" strokeWidth={1.5} />)
                : null,
            )}
            {series.map((s) => {
              const last = s.points[s.points.length - 1];
              if (!last) return null;
              return (
                <g key={`${s.key}-end`}>
                  <circle cx={x(t1)} cy={y(last.y)} r={4} fill={s.color} stroke="var(--slab)" strokeWidth={2} />
                </g>
              );
            })}
            {ht !== null && ht !== undefined ? <line x1={x(ht)} x2={x(ht)} y1={pad.t} y2={pad.t + ih} stroke="var(--ink)" strokeWidth={1} /> : null}
          </svg>
        ) : null}
        {width > 0 && ht !== null && ht !== undefined ? (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-[9rem] border border-seam bg-slab px-2.5 py-2 shadow-[0_1px_0_var(--seam)]"
            style={x(ht) > width / 2 ? { right: width - x(ht) + 8 } : { left: x(ht) + 8 }}
            aria-hidden
          >
            <p className="num text-[0.64rem] text-steel">{fmtTime(ht)}</p>
            {series.map((s) => {
              const v = valueAt(s, ht);
              return (
                <p key={s.key} className="mt-1 flex items-center gap-2">
                  <span className="inline-block h-[2px] w-3" style={{ background: s.color }} />
                  <span className="num text-[0.8rem] font-medium text-ink">{v === null ? "–" : format(v)}</span>
                  <span className="text-[0.7rem] text-steel">{s.label}</span>
                </p>
              );
            })}
          </div>
        ) : null}
        {width > 0 && labelsFit
          ? series.map((s) => {
              const last = s.points[s.points.length - 1];
              if (!last) return null;
              return (
                <span key={`${s.key}-label`} className="pointer-events-none absolute text-[0.68rem] leading-none whitespace-nowrap text-ink" style={{ left: x(t1) + 8, top: y(last.y) - 14 }}>
                  {s.label}
                </span>
              );
            })
          : null}
      </div>
      {series.length > 1 ? (
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-2 text-[0.78rem] text-steel">
              <span className="inline-block h-[2px] w-4" style={{ background: s.color }} aria-hidden />
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
      <figcaption className="text-[0.78rem] leading-relaxed text-steel">{caption}</figcaption>
      <details id={tableId}>
        <summary className="cursor-pointer text-[0.8rem] text-rope-ink">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto border border-seam">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-slab">
              <tr className="border-b border-seam">
                <th scope="col" className="label px-3 py-2 font-normal">
                  Time
                </th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="label px-3 py-2 text-right font-normal">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-seam">
              {[...times].reverse().map((t) => (
                <tr key={t}>
                  <td className="num px-3 py-1.5 text-[0.72rem]">{fmtTime(t)}</td>
                  {series.map((s) => {
                    const v = valueAt(s, t);
                    return (
                      <td key={s.key} className="num px-3 py-1.5 text-right text-[0.72rem]">
                        {v === null ? "–" : format(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Ratio text that never rounds across a mark (for collateral value vs debt). */
export function ratioText(value: bigint | null, debt: bigint): string {
  if (value === null) return "Can't value";
  if (debt === ZERO) return "No debt";
  return fmtRatioBps(ratioBpsOf(value, debt));
}
