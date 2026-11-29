"use client";

import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { DEVNET } from "@bollard/sdk";
import { useMarket } from "@/lib/app/hooks";
import { ata, tokenAmount } from "@/lib/app/models";
import { invalidate, useQuery } from "@/lib/app/store";
import { useToast } from "@/lib/app/toast";
import { useWalletModal } from "@/lib/app/wallet-modal";
import { SOL_FAUCET_URL } from "@/lib/app/config";
import { fmtUsdc } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { Page, PageHeader } from "../page-frame";
import { Btn, ExplorerLink, Notice, Skel, TextLink, cx } from "../primitives";
import { USDG, UsdgFaucetBody } from "../v2/faucet-usdg";

interface FaucetStatus {
  ok: boolean;
  ready?: boolean | null;
  amount?: number;
  cooldownSeconds?: number;
  balanceCap?: number;
  error?: string;
}

interface Balances {
  lamports: number;
  usdc: bigint | null;
}

export function FaucetView() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { setOpen } = useWalletModal();
  const { show, update } = useToast();
  const market = useMarket();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ signature: string; amount: number } | null>(null);

  const mint: PublicKey | null = market.pool?.account.usdcMint ?? DEVNET.usdcMint;
  const status = useQuery<FaucetStatus>(
    "faucet:status",
    async () => {
      const r = await fetch("/api/faucet", { cache: "no-store" });
      if (r.status === 404) return { ok: false, error: "The faucet endpoint is not deployed on this site yet." };
      return (await r.json()) as FaucetStatus;
    },
    { interval: 120_000 },
  );
  const balances = useQuery<Balances>(
    publicKey ? `positions:faucet:${publicKey.toBase58()}:${mint?.toBase58() ?? "none"}` : null,
    async () => {
      const keys = mint ? [publicKey!, ata(mint, publicKey!)] : [publicKey!];
      const [w, u] = await connection.getMultipleAccountsInfo(keys, "confirmed");
      return { lamports: w?.lamports ?? 0, usdc: mint ? tokenAmount(u ?? null) : null };
    },
    { interval: 20_000 },
  );

  const amount = status.data?.amount ?? null;
  const bal = balances.data;
  const noSol = bal ? bal.lamports === 0 : false;

  const request = async () => {
    if (!publicKey) {
      setOpen(true);
      return;
    }
    setBusy(true);
    const id = show({ tone: "pending", title: "Requesting test USDC", body: "The faucet mints it to your wallet on devnet." });
    try {
      const r = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: publicKey.toBase58() }),
      });
      const body = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; signature?: string; amount?: number };
      if (!r.ok || !body.ok) {
        update(id, {
          tone: "error",
          title: r.status === 429 ? "Faucet limit reached" : "Faucet request failed",
          body: body.error ?? (r.status === 404 ? "The faucet endpoint is not deployed on this site yet." : `The faucet answered ${r.status}.`),
          signature: body.signature,
        });
        return;
      }
      const got = body.amount ?? amount ?? 0;
      update(id, { tone: "ok", title: `Minted ${got.toLocaleString("en-US")} test USDC to your wallet`, body: undefined, signature: body.signature });
      if (body.signature) setLast({ signature: body.signature, amount: got });
      invalidate("positions:");
    } catch {
      update(id, { tone: "error", title: "Can't reach the faucet", body: "Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <PageHeader title="Test USDC">
        Bollard&apos;s devnet test token, minted by the faucet. It is not Circle&apos;s USDC and has no value on any network.
      </PageHeader>

      <ol className="grid max-w-[56rem] gap-px border border-seam bg-seam">
        <Step n={1} title="Devnet SOL for fees" done={!!bal && bal.lamports > 0}>
          <p>Every transaction pays a small fee in SOL. Request devnet SOL from the Solana faucet for the wallet you will use.</p>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <a
              href={SOL_FAUCET_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center rounded-[2px] border border-ink px-4 text-[0.875rem] font-medium hover:bg-ink hover:text-concrete"
            >
              Open faucet.solana.com
            </a>
            {publicKey ? (
              <span className="num text-[0.84rem]">
                {bal ? `${(bal.lamports / LAMPORTS_PER_SOL).toFixed(4)} SOL in this wallet` : <Skel w={160} h={14} />}
              </span>
            ) : null}
          </div>
        </Step>

        <Step n={2} title="Test USDC" done={!!bal && !!bal.usdc && bal.usdc > BigInt(0)}>
          <p>
            The faucet mints {amount ? `${amount.toLocaleString("en-US")} test USDC` : "test USDC"} straight to your wallet
            {status.data?.cooldownSeconds ? `, once an hour per wallet` : ""}. It pays the fee and creates the token account.
          </p>
          {status.data && !status.data.ok ? (
            <div className="mt-4">
              <Notice tone="warn" title="Faucet unavailable">
                {status.data.error ?? "The faucet is not configured on this deployment."}
              </Notice>
            </div>
          ) : null}
          {noSol ? <p className="mt-3 text-[0.84rem] text-warn">You can still request test USDC; you will need SOL before depositing.</p> : null}
          <div className="mt-4 flex flex-wrap items-center gap-4">
            {publicKey ? (
              <Btn onClick={request} busy={busy} disabled={busy || (status.data ? !status.data.ok : false)}>
                {amount ? `Get ${amount.toLocaleString("en-US")} test USDC` : "Get test USDC"}
              </Btn>
            ) : (
              <Btn onClick={() => setOpen(true)}>Connect wallet</Btn>
            )}
            {publicKey && bal && bal.usdc !== null ? <span className="num text-[0.84rem]">{fmtUsdc(bal.usdc)} test USDC in this wallet</span> : null}
          </div>
          {last ? (
            <p className="mt-3 text-[0.82rem] text-steel">
              Last mint: {last.amount.toLocaleString("en-US")} test USDC, <ExplorerLink sig={last.signature} />
            </p>
          ) : null}
          {mint ? (
            <p className="mt-3 text-[0.78rem] text-steel">
              Mint <ExplorerLink address={mint} />
            </p>
          ) : null}
        </Step>

        {USDG ? (
          <Step n={3} title={`Test ${USDG.stable.symbol} (v2 pool)`}>
            <UsdgFaucetBody />
          </Step>
        ) : null}

        <Step n={USDG ? 4 : 3} title="Use it">
          <p>
            Deposit into Senior or Fender on <TextLink href={appPath("/lend")}>Lend</TextLink>, or repay and post collateral
            for a demo desk on <TextLink href={appPath("/borrow")}>Borrow</TextLink>. Every line&apos;s risk is on{" "}
            <TextLink href={appPath("/lookthrough")}>Lookthrough</TextLink>.
          </p>
        </Step>
      </ol>
    </Page>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4 bg-slab p-5 sm:p-6">
      <span
        aria-hidden
        className={cx(
          "num flex h-8 w-8 items-center justify-center border text-[0.8rem]",
          done ? "border-ok bg-ok text-white" : "border-ink text-ink",
        )}
      >
        {done ? (
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5"><path d="M3.5 8.4 L6.6 11.3 L12.5 4.8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg>
        ) : (
          n
        )}
      </span>
      <div className="min-w-0 text-[0.92rem] leading-relaxed text-steel">
        <h2 className="display mb-2 text-[1.35rem] font-semibold text-ink">
          {title}
          {done ? <span className="sr-only"> (done)</span> : null}
        </h2>
        {children}
      </div>
    </li>
  );
}
