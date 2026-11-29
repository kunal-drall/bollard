/**
 * A Wallet Standard test wallet, injected into the page before any app script runs.
 *
 * The page side holds only the public key. Every `solana:signTransaction` call is
 * forwarded to Node through a function the test exposes on the browser context
 * (`bridge`), which signs with a demo key from keys/ and hands back the signed bytes.
 * The secret key never enters the page.
 *
 * `registerWallet` follows @wallet-standard/wallet: dispatch a register event (for apps
 * already listening) and answer the app's `wallet-standard:app-ready` event (for apps
 * that start listening later, which is the case for an init script).
 */
import type { PublicKey } from "@solana/web3.js";

export interface InjectedWallet {
  /** Shown in the app's wallet picker. */
  name: string;
  publicKey: PublicKey;
  /** Name of the function exposed on the browser context that signs in Node. */
  bridge: string;
}

// A plain square glyph; Wallet Standard requires a data URI icon.
const ICON =
  "data:image/svg+xml;base64," +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0d0e0f"/><rect x="8" y="8" width="16" height="16" fill="none" stroke="#5a71ff" stroke-width="3"/></svg>',
  ).toString("base64");

/** Source of the init script that registers the wallet in the page. */
export function walletInitScript(w: InjectedWallet): string {
  const cfg = JSON.stringify({
    name: w.name,
    address: w.publicKey.toBase58(),
    publicKey: Array.from(w.publicKey.toBytes()),
    bridge: w.bridge,
    icon: ICON,
  });
  return `(() => {
  const CFG = ${cfg};
  const CHAINS = ["solana:devnet"];
  const listeners = new Set();
  let accounts = [];
  const account = Object.freeze({
    address: CFG.address,
    publicKey: new Uint8Array(CFG.publicKey),
    chains: CHAINS,
    features: ["solana:signTransaction"],
    label: CFG.name,
  });
  const toB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); };
  const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const emit = () => { for (const l of listeners) l({ accounts: accounts.slice() }); };

  const features = {
    "standard:connect": {
      version: "1.0.0",
      connect: async () => {
        if (!accounts.length) { accounts = [account]; emit(); }
        return { accounts: accounts.slice() };
      },
    },
    "standard:disconnect": {
      version: "1.0.0",
      disconnect: async () => { accounts = []; emit(); },
    },
    "standard:events": {
      version: "1.0.0",
      on: (event, listener) => {
        if (event !== "change") return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    "solana:signTransaction": {
      version: "1.0.0",
      supportedTransactionVersions: ["legacy", 0],
      signTransaction: async (...inputs) => {
        const out = [];
        for (const input of inputs) {
          if (!input.account || input.account.address !== CFG.address) throw new Error("This wallet does not hold that account.");
          const signed = await window[CFG.bridge](toB64(input.transaction));
          out.push({ signedTransaction: fromB64(signed) });
        }
        return out;
      },
    },
  };

  const wallet = {
    get version() { return "1.0.0"; },
    get name() { return CFG.name; },
    get icon() { return CFG.icon; },
    get chains() { return CHAINS.slice(); },
    get features() { return features; },
    get accounts() { return accounts.slice(); },
  };

  class RegisterWalletEvent extends Event {
    #detail;
    get detail() { return this.#detail; }
    get type() { return "wallet-standard:register-wallet"; }
    constructor(callback) {
      super("wallet-standard:register-wallet", { bubbles: false, cancelable: false, composed: false });
      this.#detail = callback;
    }
    preventDefault() { throw new Error("preventDefault cannot be called"); }
    stopImmediatePropagation() { throw new Error("stopImmediatePropagation cannot be called"); }
    stopPropagation() { throw new Error("stopPropagation cannot be called"); }
  }
  const callback = ({ register }) => register(wallet);
  try { window.dispatchEvent(new RegisterWalletEvent(callback)); } catch (e) { console.error("register-wallet failed", e); }
  try { window.addEventListener("wallet-standard:app-ready", ({ detail: api }) => callback(api)); } catch (e) { console.error("app-ready listener failed", e); }
})();`;
}
