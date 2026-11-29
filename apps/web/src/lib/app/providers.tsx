"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import type { WalletError } from "@solana/wallet-adapter-base";
import { RPC_URL } from "./config";
import { ToastProvider, useToast } from "./toast";
import { WalletModalContext } from "./wallet-modal";
import { WalletDialog } from "@/components/app/wallet-dialog";
import { Toaster } from "@/components/app/toaster";

export { useWalletModal } from "./wallet-modal";

/** Wallet Standard auto-detection: no wallet-specific adapters, so `wallets` is empty. */
const NO_ADAPTERS: never[] = [];

function WalletLayer({ children }: { children: ReactNode }) {
  const { show } = useToast();
  const onError = useCallback(
    (error: WalletError) => {
      const msg = `${error.name} ${error.message}`;
      if (/reject|cancel|denied|declined/i.test(msg)) {
        show({ tone: "info", title: "Connection cancelled", body: "The wallet did not connect." });
      } else if (/NotReady/i.test(error.name)) {
        show({ tone: "error", title: "Wallet not available", body: "Install or unlock the wallet, then try again." });
      } else if (!/SendTransaction|SignTransaction/i.test(error.name)) {
        // Send and sign failures are reported by the transaction toast itself.
        show({ tone: "error", title: "Wallet error", body: error.message || error.name });
      }
    },
    [show],
  );
  return (
    <WalletProvider wallets={NO_ADAPTERS} autoConnect onError={onError}>
      {children}
    </WalletProvider>
  );
}

/** Connection (devnet by default), Wallet Standard wallets, the wallet picker and toasts. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const modal = useMemo(() => ({ open, setOpen }), [open]);
  const config = useMemo(() => ({ commitment: "confirmed" as const }), []);
  return (
    <ToastProvider>
      <ConnectionProvider endpoint={RPC_URL} config={config}>
        <WalletLayer>
          <WalletModalContext.Provider value={modal}>
            {children}
            <WalletDialog />
            <Toaster />
          </WalletModalContext.Provider>
        </WalletLayer>
      </ConnectionProvider>
    </ToastProvider>
  );
}
