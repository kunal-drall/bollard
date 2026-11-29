"use client";

import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { useMarket, usePositions, useRoles } from "@/lib/app/hooks";
import { ROLE_LABEL } from "@/lib/app/models";
import { useWalletModal } from "@/lib/app/wallet-modal";
import { fmtUsdc, shortAddr } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { ExplorerLink, cx } from "./primitives";
import Link from "next/link";

export function WalletButton() {
  const { publicKey, wallet, connected, connecting, disconnect } = useWallet();
  const { setOpen } = useWalletModal();
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const market = useMarket();
  const roles = useRoles(market.pool);
  const positions = usePositions(market.pool);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  if (!connected || !publicKey) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={connecting}
        className="inline-flex h-9 items-center gap-2 rounded-[2px] border border-ink px-3 text-[0.84rem] font-medium hover:bg-ink hover:text-concrete disabled:opacity-60"
      >
        {connecting ? "Connecting…" : "Connect wallet"}
      </button>
    );
  }

  const addr = publicKey.toBase58();
  const pos = positions.data;
  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setMenu((m) => !m)}
        aria-expanded={menu}
        aria-haspopup="true"
        className="inline-flex h-9 items-center gap-2 rounded-[2px] border border-seam bg-slab px-2.5 hover:border-ink"
      >
        {wallet ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={wallet.adapter.icon} alt="" width={16} height={16} className="h-4 w-4" />
        ) : null}
        <span className="num text-[0.76rem]">{shortAddr(addr)}</span>
        {roles.length ? <span className="h-1.5 w-1.5 rounded-full bg-rope" aria-label={roles.map((r) => ROLE_LABEL[r]).join(", ")} /> : null}
      </button>
      {menu ? (
        <div className="absolute right-0 z-40 mt-1.5 w-[min(19rem,calc(100vw-2rem))] border border-seam bg-slab" role="menu">
          <div className="border-b border-seam px-4 py-3">
            <p className="label">Connected{wallet ? ` with ${wallet.adapter.name}` : ""}</p>
            <p className="num mt-1.5 break-all text-[0.72rem] leading-relaxed">{addr}</p>
            <div className="mt-2 flex gap-3 text-[0.8rem]">
              <button
                type="button"
                className="text-rope-ink underline underline-offset-[3px]"
                onClick={() => {
                  void navigator.clipboard?.writeText(addr).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? "Copied" : "Copy address"}
              </button>
              <ExplorerLink address={addr} className="font-sans text-[0.8rem]">
                Explorer
              </ExplorerLink>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-px bg-seam">
            <div className="bg-slab px-4 py-2.5">
              <dt className="label">Devnet SOL</dt>
              <dd className="num mt-1 text-[0.85rem]">{pos ? (pos.lamports / LAMPORTS_PER_SOL).toFixed(3) : "–"}</dd>
            </div>
            <div className="bg-slab px-4 py-2.5">
              <dt className="label">Test USDC</dt>
              <dd className="num mt-1 text-[0.85rem]">{pos ? fmtUsdc(pos.usdc) : "–"}</dd>
            </div>
          </dl>
          {roles.length ? (
            <p className="border-t border-seam px-4 py-2.5 text-[0.8rem] text-steel">
              This key is the pool&apos;s <span className="text-ink">{roles.map((r) => ROLE_LABEL[r]).join(" and ")}</span>.
            </p>
          ) : null}
          <div className="flex border-t border-seam">
            <Link href={appPath("/faucet")} onClick={() => setMenu(false)} className={cx("flex-1 px-4 py-2.5 text-[0.84rem] hover:bg-concrete")}>
              Get test USDC
            </Link>
            <button
              type="button"
              onClick={() => {
                setMenu(false);
                setOpen(true);
              }}
              className="border-l border-seam px-4 py-2.5 text-[0.84rem] hover:bg-concrete"
            >
              Switch
            </button>
            <button
              type="button"
              onClick={() => {
                setMenu(false);
                void disconnect();
              }}
              className="border-l border-seam px-4 py-2.5 text-[0.84rem] text-breach hover:bg-concrete"
            >
              Disconnect
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
