import { Connection, Keypair } from "@solana/web3.js";
import { utils } from "@anchor-lang/core";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DevnetConfigJson } from "@bollard/sdk";

/** Repository root (this file is packages/scripts/src/lib/env.ts). */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

/** Demo keypairs live here (gitignored). Override with BOLLARD_KEYS_DIR for local dry runs. */
export const KEYS_DIR = process.env.BOLLARD_KEYS_DIR?.trim() || path.join(REPO_ROOT, "keys");

/** Config the seed writes and the keeper and web app read. Override with BOLLARD_CONFIG. */
export const CONFIG_PATH =
  process.env.BOLLARD_CONFIG?.trim() || path.join(REPO_ROOT, "packages/sdk/src/config/devnet.json");

export const DEFAULT_RPC = "https://api.devnet.solana.com";

export function rpcUrl(): string {
  return process.env.RPC_URL?.trim() || DEFAULT_RPC;
}

/**
 * `fetch` that retries network failures (not HTTP errors) up to 3 times with backoff.
 * Safe for sendTransaction too: resending the same signed transaction is idempotent.
 */
const retryingFetch: typeof fetch = async (input, init) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(input, init);
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
    }
  }
};

export function connect(): Connection {
  return new Connection(rpcUrl(), { commitment: "confirmed", fetch: retryingFetch });
}

/** Explorer cluster query for the current RPC (devnet, or a custom localhost URL). */
export function explorerTx(sig: string): string {
  const url = rpcUrl();
  const cluster = url.includes("devnet")
    ? "cluster=devnet"
    : url.includes("mainnet")
      ? ""
      : `cluster=custom&customUrl=${encodeURIComponent(url)}`;
  return `https://explorer.solana.com/tx/${sig}${cluster ? `?${cluster}` : ""}`;
}

/** Shorten an address or signature for logs. */
export function short(s: string): string {
  return s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s;
}

export function loadKeypairFile(file: string): Keypair {
  const bytes = JSON.parse(readFileSync(file, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

/** Load `<KEYS_DIR>/<name>.json`, creating it (mode 600) if missing. Never prints the secret. */
export function loadOrCreateKeypair(name: string): { keypair: Keypair; created: boolean } {
  const file = path.join(KEYS_DIR, `${name}.json`);
  if (existsSync(file)) return { keypair: loadKeypairFile(file), created: false };
  mkdirSync(KEYS_DIR, { recursive: true, mode: 0o700 });
  const keypair = Keypair.generate();
  writeFileSync(file, JSON.stringify(Array.from(keypair.secretKey)), { mode: 0o600 });
  chmodSync(file, 0o600);
  return { keypair, created: true };
}

/** A secret key given as base58 (64 bytes, as Phantom/solana-keygen export) or a JSON byte array. */
export function keypairFromSecret(secret: string): Keypair {
  const s = secret.trim();
  const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s) as number[]) : utils.bytes.bs58.decode(s);
  if (bytes.length !== 64) throw new Error(`Secret key must be 64 bytes, got ${bytes.length}`);
  return Keypair.fromSecretKey(bytes);
}

/**
 * The deployer / pool authority. Always ~/.config/solana/id.json unless DEPLOYER_KEYPAIR
 * points elsewhere. Deliberately never falls back to the Solana CLI's configured default.
 */
export function loadDeployer(): { keypair: Keypair; file: string } {
  const file = process.env.DEPLOYER_KEYPAIR?.trim() || path.join(homedir(), ".config/solana/id.json");
  if (!existsSync(file)) throw new Error(`Deployer keypair not found at ${file}`);
  return { keypair: loadKeypairFile(file), file };
}

export function readConfig(): DevnetConfigJson {
  return JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as DevnetConfigJson;
}

export function writeConfig(cfg: DevnetConfigJson): void {
  writeFileSync(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
