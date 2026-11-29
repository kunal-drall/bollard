"use client";

import { useEffect, useRef, useState } from "react";
import { useNow } from "@/lib/app/store";
import { fmtDuration, unsignZero } from "@/lib/app/format";
import { cx } from "./primitives";

/** Live countdown to a cluster-time deadline. Shows `done` once it passes. */
export function Countdown({ to, done = "Ready", className }: { to: number; done?: string; className?: string }) {
  const now = useNow();
  if (!now) return <span className={cx("num", className)}>–</span>;
  const left = to - now;
  return (
    <span className={cx("num tabular-nums", left <= 0 && "text-ok", className)} aria-live="off">
      {left > 0 ? fmtDuration(left) : done}
    </span>
  );
}

/**
 * Attestation freshness: the age of the last attestation against the pool's
 * maximum, as text plus a depleting bar. Turns warn at 75% and breach once stale.
 */
export function Freshness({
  last,
  maxAge,
  compact,
}: {
  /** Cluster unix time of the last attestation; 0 if never attested. */
  last: number;
  maxAge: number;
  compact?: boolean;
}) {
  const now = useNow();
  if (!last) return <span className="num text-[0.8rem] text-breach">Never attested</span>;
  if (!now) return <span className="num text-[0.8rem] text-steel">–</span>;
  const age = Math.max(0, now - last);
  const frac = Math.min(1, age / Math.max(1, maxAge));
  const tone = age > maxAge ? "breach" : frac >= 0.75 ? "warn" : "ok";
  const color = { ok: "text-ok", warn: "text-warn", breach: "text-breach" }[tone];
  const fill = { ok: "bg-ok", warn: "bg-warn", breach: "bg-breach" }[tone];
  const text = age > maxAge ? `Stale for ${fmtDuration(age - maxAge)}` : `${fmtDuration(age)} old`;
  if (compact) {
    return (
      <span className="inline-flex min-w-0 flex-col gap-1">
        <span className={cx("num text-[0.78rem]", color)}>{text}</span>
        <span className="relative block h-1 w-20 bg-seam" aria-hidden>
          <span className={cx("absolute inset-y-0 left-0", fill)} style={{ width: `${(1 - frac) * 100}%` }} />
        </span>
      </span>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className={cx("num text-[0.95rem] font-medium", color)}>{text}</span>
        <span className="num text-[0.72rem] text-steel">
          {age > maxAge ? "draws blocked" : `stale in ${fmtDuration(maxAge - age)}`}
        </span>
      </div>
      <div
        className="relative h-1.5 w-full bg-seam"
        role="meter"
        aria-label="Attestation freshness remaining"
        aria-valuemin={0}
        aria-valuemax={maxAge}
        aria-valuenow={Math.max(0, maxAge - age)}
      >
        <div className={cx("absolute inset-y-0 left-0 transition-[width] duration-1000 ease-linear", fill)} style={{ width: `${(1 - frac) * 100}%` }} />
      </div>
    </div>
  );
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A number that ticks to its new value when it changes (never on first paint).
 * `exact` is the precisely formatted final value; `format` renders in-between frames.
 */
export function Tick({ value, exact, format }: { value: number; exact: string; format: (n: number) => string }) {
  const [frame, setFrame] = useState<number | null>(null);
  const prev = useRef(value);
  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (from === value || reducedMotion()) return;
    let raf = 0;
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - k, 3);
      if (k < 1) {
        setFrame(from + (value - from) * e);
        raf = requestAnimationFrame(step);
      } else setFrame(null);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{frame === null ? exact : format(frame)}</>;
}

const usd2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtFloat2 = (n: number) => unsignZero(usd2.format(n));
