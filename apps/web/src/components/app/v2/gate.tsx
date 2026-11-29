"use client";

import type { ReactNode } from "react";
import { v2 } from "@bollard/sdk";
import type { MarketV2 } from "@/lib/app/v2/hooks";
import { RPC_URL } from "@/lib/app/config";
import { explainReadError } from "@/lib/app/errors";
import { appPath } from "@/components/brand/links";
import { withPool } from "@/lib/app/v2/pools";
import { StatePlate } from "../states";
import { Btn, ExplorerLink, TextLink, cx } from "../primitives";
import { ReadStamp } from "../page-frame";

/**
 * Renders `children` once the v2 pool is readable; otherwise the designed state
 * for the phase. Nothing is simulated in place of a missing program or pool.
 */
export function MarketGateV2({ market, skeleton, children }: { market: MarketV2; skeleton: ReactNode; children: () => ReactNode }) {
  switch (market.phase) {
    case "ready":
      return <>{children()}</>;
    case "loading":
      return (
        <div aria-busy="true" aria-label="Loading pool data">
          {skeleton}
        </div>
      );
    case "wrong-network":
      return (
        <StatePlate tone="warn" title="This RPC is not Solana devnet">
          <p>The bollard_v2 pools live on devnet. The configured endpoint reports a different genesis hash, so nothing here would match the program.</p>
          <p className="num break-all text-[0.78rem]">RPC {RPC_URL}</p>
        </StatePlate>
      );
    case "not-deployed":
      return (
        <StatePlate title="bollard_v2 is not on devnet yet" action={<TextLink href={withPool(appPath("/"), "v1")}>Use the v1 demo pool</TextLink>}>
          <p>
            This pool is read from program <ExplorerLink address={v2.PROGRAM_ID_V2_STR} />, and there is no executable account at that address
            on devnet right now. The v1 demo pool keeps working in the meantime.
          </p>
          <p>The app checks again every minute.</p>
        </StatePlate>
      );
    case "no-pool":
      return (
        <StatePlate title={`The v2 ${market.config.stable.symbol} pool is not on devnet`} action={<TextLink href={withPool(appPath("/"), "v1")}>Use the v1 demo pool</TextLink>}>
          <p>
            The config lists pool <ExplorerLink address={market.config.pool} />, but that account does not exist on this cluster. The v2 setup
            script creates it after bollard_v2 is deployed.
          </p>
        </StatePlate>
      );
    case "rpc-error":
    default:
      return (
        <StatePlate tone="breach" title="Can't read devnet right now" action={<Btn variant="secondary" onClick={market.refetch}>Retry now</Btn>}>
          <p>{explainReadError(market.error)}</p>
          <p className="num break-all text-[0.78rem]">RPC {RPC_URL}</p>
        </StatePlate>
      );
  }
}

/** The page header aside for v2 pages: which pool and program, and how fresh the read is. */
export function PoolStrip({ market }: { market: MarketV2 }) {
  const c = market.config;
  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <p className="flex flex-wrap items-center gap-2 text-[0.8rem] text-steel">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rope/60 px-2 py-px font-mono text-[0.6rem] uppercase tracking-[0.08em] text-rope-ink">
          bollard_v2
        </span>
        <span>
          {c.stable.name}
          {c.fenderGated ? ", gated Fender" : ""}
        </span>
        <ExplorerLink address={c.pool} />
      </p>
      <ReadStamp updatedAt={market.poolState.updatedAt} stale={!!market.poolState.error} fetching={market.poolState.fetching} />
    </div>
  );
}

/** A compact on/off mark used in v2 state rows. */
export function Dot({ tone, className }: { tone: "ok" | "warn" | "breach" | "steel" | "rope"; className?: string }) {
  const c = { ok: "bg-ok", warn: "bg-warn", breach: "bg-breach", steel: "bg-steel", rope: "bg-rope" }[tone];
  return <span aria-hidden className={cx("inline-block h-1.5 w-1.5 shrink-0 rounded-full", c, className)} />;
}
