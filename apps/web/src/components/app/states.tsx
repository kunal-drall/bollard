"use client";

import type { ReactNode } from "react";
import { PROGRAM_ID_STR } from "@bollard/sdk";
import type { Market } from "@/lib/app/hooks";
import { RPC_URL, SOL_FAUCET_URL } from "@/lib/app/config";
import { explainReadError } from "@/lib/app/errors";
import { useWalletModal } from "@/lib/app/wallet-modal";
import { appPath } from "@/components/brand/links";
import { Btn, ExplorerLink, TextLink, cx } from "./primitives";

/** A designed empty or blocked state: what is going on, and what to do next. */
export function StatePlate({
  title,
  children,
  action,
  tone = "neutral",
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "warn" | "breach";
  className?: string;
}) {
  const edge = { neutral: "border-seam", warn: "border-warn/60", breach: "border-breach/60" }[tone];
  return (
    <div className={cx("border border-dashed bg-slab/60 px-5 py-8 sm:px-8", edge, className)}>
      <div className="max-w-[60ch]">
        <p className="display text-[1.45rem] font-semibold text-balance text-ink">{title}</p>
        {children ? <div className="mt-3 space-y-2 text-[0.92rem] leading-relaxed text-steel">{children}</div> : null}
        {action ? <div className="mt-5 flex flex-wrap items-center gap-3">{action}</div> : null}
      </div>
    </div>
  );
}

export function ConnectPrompt({ title = "Connect a wallet", children }: { title?: ReactNode; children?: ReactNode }) {
  const { setOpen } = useWalletModal();
  return (
    <StatePlate
      title={title}
      action={
        <>
          <Btn onClick={() => setOpen(true)}>Connect wallet</Btn>
          <span className="text-[0.82rem] text-steel">Phantom, Backpack, Solflare or any Wallet Standard wallet, set to Devnet.</span>
        </>
      }
    >
      {children}
    </StatePlate>
  );
}

/**
 * Renders `children` once the market is readable; otherwise the designed state
 * for the phase (loading skeleton, wrong network, not deployed, no pool, RPC error).
 */
export function MarketGate({ market, skeleton, children }: { market: Market; skeleton: ReactNode; children: () => ReactNode }) {
  switch (market.phase) {
    case "ready":
      return <>{children()}</>;
    case "loading":
      return <div aria-busy="true" aria-label="Loading pool data">{skeleton}</div>;
    case "wrong-network":
      return (
        <StatePlate tone="warn" title="This RPC is not Solana devnet">
          <p>
            Bollard v0 runs on devnet only. The configured endpoint reports a different genesis hash, so nothing here
            would match the program.
          </p>
          <p className="num break-all text-[0.78rem]">RPC {RPC_URL}</p>
          <p>Set NEXT_PUBLIC_RPC_URL to a devnet endpoint and reload.</p>
        </StatePlate>
      );
    case "not-deployed":
      return (
        <StatePlate
          title="The Bollard program is not on devnet yet"
          action={<TextLink href={appPath("/faucet")}>Get test USDC meanwhile</TextLink>}
        >
          <p>
            This page reads program <ExplorerLink address={PROGRAM_ID_STR} /> on Solana devnet, and there is no
            executable account at that address right now. Nothing is simulated in its place: the figures appear as soon
            as the program is deployed and the pool is seeded.
          </p>
          <p>The app checks again every minute.</p>
        </StatePlate>
      );
    case "no-pool":
      return (
        <StatePlate title="No pool on devnet yet">
          <p>
            The program <ExplorerLink address={PROGRAM_ID_STR} /> is deployed, but no pool has been initialized. The
            seed script creates the test USDC mint, the pool, the first deposits and the demo desks.
          </p>
          <p>The app checks again every minute.</p>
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

/** Shown when the wallet has no SOL on devnet (often a sign it is set to mainnet). */
export function NoSolNotice() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border border-l-[3px] border-seam border-l-warn bg-slab px-4 py-3" role="status">
      <div className="min-w-0">
        <p className="text-[0.9rem] font-medium">This wallet has no devnet SOL</p>
        <p className="mt-0.5 text-[0.84rem] text-steel">
          Transactions need a little SOL for fees. Check the wallet is set to Devnet, then request SOL from the faucet.
        </p>
      </div>
      <a href={SOL_FAUCET_URL} target="_blank" rel="noreferrer" className="text-[0.85rem] text-rope-ink underline underline-offset-[3px]">
        Open the Solana faucet
      </a>
    </div>
  );
}
