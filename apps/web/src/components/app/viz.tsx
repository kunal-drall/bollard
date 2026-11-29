"use client";

import { useEffect, useState } from "react";
import { fmtBps, fmtNav, fmtRatioBps, fmtUsdc, fmtUsdcCompact, ratioBpsOf, usdcFloat } from "@/lib/app/format";
import type { LineFigures } from "@/lib/app/models";
import { cx } from "./primitives";

const ZERO = BigInt(0);

function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setM(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return m;
}

/**
 * The capital stack: Senior (paid first) and Fender (loses first) as one bar,
 * with the Fender minimum marked. The page's one orchestrated moment: the
 * stack draws in on first load.
 */
export function CapitalStack({
  senior,
  fender,
  minFenderBps,
}: {
  senior: bigint;
  fender: bigint;
  minFenderBps: number;
}) {
  const mounted = useMounted();
  const total = senior + fender;
  const fenderFrac = total === ZERO ? 0 : usdcFloat(fender) / usdcFloat(total);
  const seniorFrac = total === ZERO ? 0 : 1 - fenderFrac;
  const markAt = 1 - minFenderBps / 10_000;
  // Exact, like the program: fender * 10_000 < value * min_fender_bps.
  const below = total > ZERO && fender * BigInt(10_000) < total * BigInt(minFenderBps);

  return (
    <div className="w-full">
      <div className="relative pt-6">
        <span
          className="label absolute top-0 -translate-x-full pr-1.5 whitespace-nowrap"
          style={{ left: `${markAt * 100}%` }}
        >
          Fender minimum {fmtBps(minFenderBps, 0)}
        </span>
        <div
          className="relative flex h-11 w-full overflow-hidden border border-seam bg-concrete"
          role="img"
          aria-label={`Senior ${fmtUsdc(senior, 0)} USDC, Fender ${fmtUsdc(fender, 0)} USDC; Fender is ${fmtRatioBps(ratioBpsOf(fender, total))} of pool value against a ${fmtBps(minFenderBps, 0)} minimum`}
        >
          {total === ZERO ? (
            <span className="label m-auto">Empty pool</span>
          ) : (
            <>
              <span
                className="h-full bg-ink transition-[width] duration-[1100ms] ease-[cubic-bezier(.2,.7,.1,1)]"
                style={{ width: mounted ? `${seniorFrac * 100}%` : "0%" }}
              />
              <span
                className={cx("h-full transition-[width] delay-150 duration-[1100ms] ease-[cubic-bezier(.2,.7,.1,1)]", below ? "bg-warn" : "bg-rope")}
                style={{ width: mounted ? `${fenderFrac * 100}%` : "0%" }}
              />
            </>
          )}
        </div>
        <span aria-hidden className="absolute top-5 bottom-[-6px] w-[2px] bg-breach" style={{ left: `calc(${markAt * 100}% - 1px)` }} />
      </div>
    </div>
  );
}

export function TrancheLegend({
  senior,
  fender,
  seniorNav,
  fenderNav,
  fenderShareBps,
  seniorTargetBps,
  seniorSymbol = "blUSDC",
  fenderSymbol = "bfUSDC",
}: {
  senior: bigint;
  fender: bigint;
  seniorNav: number;
  fenderNav: number;
  fenderShareBps: number | null;
  seniorTargetBps: number;
  seniorSymbol?: string;
  fenderSymbol?: string;
}) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-1 pt-4">
      <div className="flex min-w-0 flex-col gap-1">
        <dt className="flex items-center gap-2">
          <i className="h-2.5 w-2.5 bg-ink" aria-hidden />
          <span className="text-[0.9rem] font-medium">Senior</span>
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-steel">{seniorSymbol}</span>
        </dt>
        <dd className="num text-[1.05rem]">{fmtUsdc(senior, 0)}</dd>
        <dd className="num text-[0.74rem] text-steel">
          NAV {fmtNav(seniorNav)}, target {fmtBps(seniorTargetBps, 2)} a year
        </dd>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <dt className="flex items-center gap-2">
          <i className="h-2.5 w-2.5 bg-rope" aria-hidden />
          <span className="text-[0.9rem] font-medium">Fender</span>
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-steel">{fenderSymbol}</span>
        </dt>
        <dd className="num text-[1.05rem]">{fmtUsdc(fender, 0)}</dd>
        <dd className="num text-[0.74rem] text-steel">
          NAV {fmtNav(fenderNav)}, {fmtRatioBps(fenderShareBps)} of pool
        </dd>
      </div>
    </dl>
  );
}

/** A plain load bar on the TensionBar geometry, with one optional mark. */
export function LoadBar({
  value,
  max,
  mark,
  tone = "rope",
  label,
}: {
  value: number;
  max: number;
  mark?: { at: number; label: string };
  tone?: "rope" | "ok" | "warn" | "breach" | "ink";
  label: string;
}) {
  const pct = max <= 0 ? 0 : Math.max(0, Math.min(1, value / max)) * 100;
  const fill = { rope: "bg-rope", ok: "bg-ok", warn: "bg-warn", breach: "bg-breach", ink: "bg-ink" }[tone];
  const markPct = mark && max > 0 ? Math.min(100, (mark.at / max) * 100) : null;
  return (
    <div className="w-full">
      <div className="relative h-2 w-full bg-seam" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
        <div className={cx("absolute inset-y-0 left-0 transition-[width] duration-700 ease-out", fill)} style={{ width: `${pct}%` }} />
        {markPct !== null ? <div className="absolute -top-1 h-4 w-px bg-ink" style={{ left: `${markPct}%` }} /> : null}
      </div>
      {mark && markPct !== null ? (
        <div className="relative mt-1 h-4">
          <span
            className={cx("label absolute whitespace-nowrap", markPct > 60 ? "-translate-x-full pr-1" : "pl-1")}
            style={{ left: `${markPct}%` }}
          >
            {mark.label}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Collateral ratio gauge with the call and minimum marks. Labels sit on either
 * side of their marks so they never collide, however close the two ratios are.
 */
export function CollateralGauge({
  ratioBps,
  minBps,
  callBps,
  compact,
}: {
  ratioBps: number | null;
  minBps: number;
  callBps: number;
  compact?: boolean;
}) {
  const max = Math.max(minBps * 2, 1);
  const shown = ratioBps === null ? 0 : Math.min(ratioBps, max);
  const over = ratioBps !== null && ratioBps > max;
  const tone = ratioBps === null ? "none" : ratioBps < callBps ? "breach" : ratioBps < minBps ? "warn" : "ok";
  const fill = { none: "bg-seam", ok: "bg-rope", warn: "bg-warn", breach: "bg-breach" }[tone];
  const at = (bps: number) => `${(bps / max) * 100}%`;
  return (
    <div className="w-full min-w-0">
      {!compact ? (
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className={cx("num text-[1.45rem] font-medium leading-none tracking-[-0.03em]", tone === "breach" ? "text-breach" : tone === "warn" ? "text-warn" : "text-ink")}>
            {ratioBps === null ? "No debt" : fmtRatioBps(ratioBps)}
          </span>
          <span className="label">collateral / debt</span>
        </div>
      ) : null}
      <div
        className={cx("relative w-full bg-seam", compact ? "h-1.5" : "h-2.5")}
        role="meter"
        aria-label={`Collateral ratio ${ratioBps === null ? "no debt" : fmtRatioBps(ratioBps)}; call at ${fmtRatioBps(callBps)}, minimum ${fmtRatioBps(minBps)}`}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={shown}
      >
        <div className={cx("absolute inset-y-0 left-0 transition-[width] duration-700 ease-out", fill)} style={{ width: at(shown) }} />
        {over ? <span aria-hidden className="absolute top-1/2 right-0.5 -translate-y-1/2 font-mono text-[0.55rem] leading-none text-white">+</span> : null}
        <div className={cx("absolute w-px bg-breach", compact ? "-top-1 h-3.5" : "-top-1 h-[18px]")} style={{ left: at(callBps) }} />
        <div className={cx("absolute w-px bg-ink", compact ? "-top-1 h-3.5" : "-top-1 h-[18px]")} style={{ left: at(minBps) }} />
      </div>
      {!compact ? (
        <div className="relative mt-1.5 h-4">
          <span className="label absolute -translate-x-full pr-1.5 whitespace-nowrap text-breach" style={{ left: at(callBps) }}>
            Call {fmtBps(callBps, 0)}
          </span>
          <span className="label absolute pl-1.5 whitespace-nowrap" style={{ left: at(minBps) }}>
            Min {fmtBps(minBps, 0)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Loss order from live values: borrower collateral first, then Fender, then
 * Senior. The marker shows where a total loss of every line's debt would reach
 * if only collateral were recovered.
 */
export function LiveWaterfall({ figures, fender, senior }: { figures: LineFigures[]; fender: bigint; senior: bigint }) {
  let collateralAtWork = ZERO;
  let unsecured = ZERO;
  let debt = ZERO;
  for (const f of figures) {
    const c = f.line.collateral < f.debt ? f.line.collateral : f.debt;
    collateralAtWork += c;
    unsecured += f.unsecured;
    debt += f.debt;
  }
  const axis = collateralAtWork + fender + senior;
  const w = (v: bigint) => (axis === ZERO ? 0 : (usdcFloat(v) / usdcFloat(axis)) * 100);
  const seniorHit = unsecured > fender ? unsecured - fender : ZERO;
  const fenderLeft = fender > unsecured ? fender - unsecured : ZERO;

  const steps = [
    { name: "Borrower collateral", value: collateralAtWork, swatch: "bg-steel", note: "Held in program vaults. Seized at default, up to each line's debt." },
    { name: "Fender", value: fender, swatch: "bg-rope", note: "Absorbs whatever collateral does not cover, until it reaches zero." },
    { name: "Senior", value: senior, swatch: "bg-ink", note: "Loses only the part of a loss larger than Fender's whole value." },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="relative pt-7">
        {axis > ZERO && debt > ZERO ? (
          <>
            <span
              className={cx("label absolute top-0 whitespace-nowrap", w(debt) > 55 ? "-translate-x-full pr-1.5" : "pl-1.5")}
              style={{ left: `${Math.min(100, w(debt))}%` }}
            >
              All lines lost: {fmtUsdcCompact(debt)}
            </span>
            <span aria-hidden className="absolute top-5 bottom-[-6px] w-[2px] bg-breach" style={{ left: `calc(${Math.min(100, w(debt))}% - 1px)` }} />
          </>
        ) : null}
        <div className="flex h-9 w-full overflow-hidden border border-seam bg-concrete" role="img" aria-label="Loss order: collateral, then Fender, then Senior">
          {axis === ZERO ? <span className="label m-auto">No value yet</span> : null}
          <span className="h-full bg-steel/70" style={{ width: `${w(collateralAtWork)}%` }} />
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
          "No line has drawn, so there is nothing at risk yet."
        ) : seniorHit === ZERO ? (
          <>
            If every line failed today and only collateral came back, the loss would be{" "}
            <span className="num text-ink">{fmtUsdc(unsecured, 0)}</span> USDC. Fender covers it with{" "}
            <span className="num text-ink">{fmtUsdc(fenderLeft, 0)}</span> to spare; Senior loses nothing.
          </>
        ) : (
          <>
            If every line failed today and only collateral came back, the loss would be{" "}
            <span className="num text-ink">{fmtUsdc(unsecured, 0)}</span> USDC: Fender goes to zero and Senior loses{" "}
            <span className="num text-breach">{fmtUsdc(seniorHit, 0)}</span>.
          </>
        )}{" "}
        The per-line draw check never adds lines together; this does.
      </p>
    </div>
  );
}
