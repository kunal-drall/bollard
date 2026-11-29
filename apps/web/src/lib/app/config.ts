import { PublicKey } from "@solana/web3.js";
import { DEVNET, explorerUrl } from "@bollard/sdk";

/**
 * RPC for every read, simulation and broadcast. Public devnet unless overridden.
 * Transactions are signed in the wallet and sent through this endpoint. Wallets
 * without signTransaction send themselves and infer the cluster from this URL,
 * so a custom endpoint should contain "devnet" in its URL.
 */
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";

/** Solana devnet genesis hash: anything else means the RPC points at another cluster. */
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export const SOL_FAUCET_URL = "https://faucet.solana.com";

function key(v: string | undefined | null): PublicKey | null {
  if (!v) return null;
  try {
    return new PublicKey(v);
  } catch {
    return null;
  }
}

/**
 * The pool the app reads. An explicit env override wins, then the address the
 * seed script wrote into the SDK config. Null means "discover it on-chain".
 */
export const CONFIGURED_POOL: PublicKey | null = key(process.env.NEXT_PUBLIC_POOL) ?? DEVNET.pool;

export const txUrl = (sig: string) => explorerUrl("tx", sig);
export const addressUrl = (addr: string | PublicKey) =>
  explorerUrl("address", typeof addr === "string" ? addr : addr.toBase58());

/** Polling intervals (ms). Public devnet RPC is rate-limited; keep these calm. */
export const POLL = {
  pool: 20_000,
  lines: 30_000,
  changes: 30_000,
  positions: 20_000,
  activity: 60_000,
  program: 60_000,
} as const;
