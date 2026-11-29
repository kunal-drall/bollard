"use client";

import { useId } from "react";
import { usePathname, useRouter } from "next/navigation";
import { POOL_CHOICES, V2_POOLS, withPool } from "@/lib/app/v2/pools";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { cx } from "../primitives";

/**
 * The pool plate in the header: v1 demo pool, or a bollard_v2 pool from the SDK
 * config. A native select underneath keeps it keyboard and touch friendly.
 * Switching keeps the page, except a line page (line ids are per pool).
 */
export function PoolSwitcher({ fallback }: { fallback?: boolean }) {
  return fallback ? <Plate label="v1 · USDC" /> : <Live />;
}

function Plate({ label, note }: { label: string; note?: string }) {
  return (
    <span className="inline-flex h-8 items-center gap-2 rounded-[2px] border border-seam px-2.5">
      <span className="hidden font-mono text-[0.58rem] uppercase tracking-[0.1em] text-steel sm:inline">Pool</span>
      <span className="num text-[0.74rem] whitespace-nowrap text-ink">{label}</span>
      {note ? <span className="hidden text-[0.7rem] text-steel lg:inline">{note}</span> : null}
    </span>
  );
}

function Live() {
  const id = useId();
  const router = useRouter();
  const pathname = usePathname();
  const { choice, requested } = usePoolChoice();

  if (!V2_POOLS.length && (!requested || requested === "v1")) {
    return <Plate label="v1 · USDC" note="v2 pools appear after the v2 deploy" />;
  }

  const current = choice?.key ?? requested ?? "";
  const onChange = (key: string) => {
    const base = /\/lines\//.test(pathname) ? pathname.replace(/\/lines\/[^/]*$/, "/lookthrough") : pathname;
    router.push(withPool(base, key), { scroll: false });
  };

  return (
    <label
      htmlFor={id}
      className={cx(
        "relative inline-flex h-8 cursor-pointer items-center gap-2 rounded-[2px] border px-2 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-rope",
        choice?.version === 2 ? "border-rope/60 hover:border-rope" : "border-seam hover:border-ink",
      )}
    >
      <span className="hidden font-mono text-[0.58rem] uppercase tracking-[0.1em] text-steel sm:inline">Pool</span>
      <span className="num text-[0.74rem] whitespace-nowrap text-ink">{choice?.short ?? `Unknown: ${requested}`}</span>
      <svg viewBox="0 0 10 6" className="h-1.5 w-2.5 text-steel" aria-hidden>
        <path d="M1 1 L5 5 L9 1" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
      <select
        id={id}
        value={current}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Pool"
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-slab text-ink opacity-0"
      >
        {!choice ? <option value={current}>Unknown pool: {requested}</option> : null}
        {POOL_CHOICES.map((c) => (
          <option key={c.key} value={c.key}>
            {c.version === 1 ? "v1 demo pool (test USDC)" : `v2 ${c.config?.label ?? c.key}${c.config?.fenderGated ? ", gated Fender" : ""}`}
          </option>
        ))}
      </select>
    </label>
  );
}
