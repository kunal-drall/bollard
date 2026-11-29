"use client";

import { createContext, useContext } from "react";

export interface WalletModalApi {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const WalletModalContext = createContext<WalletModalApi>({ open: false, setOpen: () => {} });

/** Open or close the wallet picker from anywhere in the app. */
export function useWalletModal(): WalletModalApi {
  return useContext(WalletModalContext);
}
