"use client";

import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { v2 } from "@bollard/sdk";
import { ataV2, tokenAmountV2 } from "@/lib/app/v2/models";
import { withPool } from "@/lib/app/v2/pools";
import { invalidate, useQuery } from "@/lib/app/store";
import { useToast } from "@/lib/app/toast";
import { useWalletModal } from "@/lib/app/wallet-modal";
import { fmtUsdc } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { Btn, ExplorerLink, TextLink } from "../primitives";

/** The v2 test USDG stable (Token-2022), when the v2 config lists the USDG pool. */
export const USDG = v2.DEVNET_V2.pools.find((p) => p.key === "usdg") ?? null;

/** Faucet step for test USDG: same faucet key, Token-2022 mint, used by the v2 USDG pool. */
export function UsdgFaucetBody() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { setOpen } = useWalletModal();
  const { show, update } = useToast();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const cfg = USDG!;
  const mint = new PublicKey(cfg.stable.mint);
  const program = new PublicKey(cfg.stable.tokenProgram);
  const sym = cfg.stable.symbol;
  const bal = useQuery<bigint>(
    publicKey ? `v2:positions:faucet:${publicKey.toBase58()}:${cfg.stable.mint}` : null,
    async () => tokenAmountV2(await connection.getAccountInfo(ataV2(mint, publicKey!, program), "confirmed")),
    { interval: 20_000 },
  );

  const request = async () => {
    if (!publicKey) {
      setOpen(true);
      return;
    }
    setBusy(true);
    const id = show({ tone: "pending", title: `Requesting test ${sym}`, body: "The faucet mints it to your wallet on devnet." });
    try {
      const r = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: publicKey.toBase58(), token: "usdg" }),
      });
      const body = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; signature?: string; amount?: number };
      if (!r.ok || !body.ok) {
        update(id, { tone: "error", title: r.status === 429 ? "Faucet limit reached" : "Faucet request failed", body: body.error ?? `The faucet answered ${r.status}.`, signature: body.signature });
        return;
      }
      update(id, { tone: "ok", title: `Minted ${(body.amount ?? 0).toLocaleString("en-US")} test ${sym} to your wallet`, body: undefined, signature: body.signature });
      if (body.signature) setLast(body.signature);
      invalidate("v2:positions:");
    } catch {
      update(id, { tone: "error", title: "Can't reach the faucet", body: "Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p>
        The bollard_v2 USDG pool runs on a Token-2022 test stable, {cfg.stable.name}. The same faucet mints 5,000 at a time, once an hour per wallet. It is a test
        token with no value on any network.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        {publicKey ? (
          <Btn variant="secondary" onClick={request} busy={busy} disabled={busy}>
            Get 5,000 test {sym}
          </Btn>
        ) : (
          <Btn variant="secondary" onClick={() => setOpen(true)}>
            Connect wallet
          </Btn>
        )}
        {publicKey && bal.data !== undefined ? <span className="num text-[0.84rem]">{fmtUsdc(bal.data)} test {sym} in this wallet</span> : null}
      </div>
      {last ? (
        <p className="mt-3 text-[0.82rem] text-steel">
          Last mint: <ExplorerLink sig={last} />
        </p>
      ) : null}
      <p className="mt-3 text-[0.78rem] text-steel">
        Mint <ExplorerLink address={mint} />. Lend it on the <TextLink href={withPool(appPath("/lend"), "usdg")}>USDG pool</TextLink>.
      </p>
    </>
  );
}
