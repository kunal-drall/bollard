"use client";

import { useEffect, useMemo, useRef } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWalletModal } from "@/lib/app/wallet-modal";

const GET_A_WALLET = [
  { name: "Phantom", href: "https://phantom.com" },
  { name: "Backpack", href: "https://backpack.app" },
  { name: "Solflare", href: "https://solflare.com" },
];

/** The wallet picker. Lists every Wallet Standard wallet the browser exposes. */
export function WalletDialog() {
  const { open, setOpen } = useWalletModal();
  const { wallets, select, wallet, connecting } = useWallet();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const usable = useMemo(
    () =>
      wallets
        .filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable)
        .sort((a, b) => a.adapter.name.localeCompare(b.adapter.name)),
    [wallets],
  );

  return (
    <dialog
      ref={ref}
      onClose={() => setOpen(false)}
      onClick={(e) => {
        if (e.target === ref.current) setOpen(false);
      }}
      aria-labelledby="wallet-dialog-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] overscroll-contain border border-seam bg-slab p-0 text-ink backdrop:bg-ink/40"
    >
      {/* The body renders only while open. Wallet extensions register before hydration, so
          a wallet list rendered up front differs from the server HTML (React error 418). */}
      {open ? (
        <>
          <div className="flex items-center justify-between border-b border-seam px-5 py-3.5">
            <h2 id="wallet-dialog-title" className="display text-[1.3rem] font-semibold">
              Connect a wallet
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="-mr-2 inline-flex h-8 w-8 items-center justify-center text-steel hover:text-ink"
              aria-label="Close"
            >
              <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden>
                <path d="M3 3 L13 13 M13 3 L3 13" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
          </div>

          {usable.length ? (
            <ul className="divide-y divide-seam">
              {usable.map((w) => {
                const active = wallet?.adapter.name === w.adapter.name;
                return (
                  <li key={w.adapter.name}>
                    <button
                      type="button"
                      onClick={() => {
                        select(w.adapter.name);
                        setOpen(false);
                      }}
                      className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-concrete focus-visible:bg-concrete"
                    >
                      {/* Wallet icons are data URIs provided by the wallet itself. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={w.adapter.icon} alt="" width={28} height={28} className="h-7 w-7 shrink-0" />
                      <span className="flex-1 text-[0.95rem] font-medium">{w.adapter.name}</span>
                      <span className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-steel">
                        {active && connecting ? "Connecting…" : w.readyState === WalletReadyState.Installed ? "Detected" : "Available"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-5 py-5">
              <p className="text-[0.92rem] font-medium">No Solana wallet found in this browser</p>
              <p className="mt-1.5 text-[0.86rem] leading-relaxed text-steel">
                Install a wallet that supports Wallet Standard, set it to Devnet, and reload this page.
              </p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {GET_A_WALLET.map((w) => (
                  <li key={w.name}>
                    <a
                      href={w.href}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center border border-seam px-3 text-[0.85rem] hover:border-ink"
                    >
                      {w.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="border-t border-seam px-5 py-3 text-[0.78rem] leading-relaxed text-steel">
            Bollard runs on Solana devnet. Switch your wallet to Devnet before signing; test USDC has no value.
          </p>
        </>
      ) : null}
    </dialog>
  );
}
