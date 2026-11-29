/**
 * Paths, keys and token reads for the v2 scripts. The v1 helpers in ../../lib stay
 * as they are; v2 adds its own config file, a keys/v2 subdirectory and reads that
 * work under both token programs.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { v2 } from "@bollard/sdk";
import { KEYS_DIR, REPO_ROOT, loadKeypairFile } from "../../lib/env";

/** The v2 config the setup writes and the keeper and web app read. Override with BOLLARD_V2_CONFIG. */
export const CONFIG_V2_PATH =
  process.env.BOLLARD_V2_CONFIG?.trim() || path.join(REPO_ROOT, "packages/sdk/src/config/devnet-v2.json");

/** v2 demo keys (gitignored, mode 600): `<KEYS_DIR>/v2/<name>.json`. */
export const KEYS_V2_DIR = path.join(KEYS_DIR, "v2");

export function readConfigV2(): v2.DevnetV2ConfigJson {
  return JSON.parse(readFileSync(CONFIG_V2_PATH, "utf8")) as v2.DevnetV2ConfigJson;
}

export function writeConfigV2(cfg: v2.DevnetV2ConfigJson): void {
  writeFileSync(CONFIG_V2_PATH, `${JSON.stringify(cfg, null, 2)}\n`);
}

/** Load `<dir>/<name>.json`, creating it (mode 600) if missing. Never prints the secret. */
export function loadOrCreateKey(dir: string, name: string): { keypair: Keypair; created: boolean } {
  const file = path.join(dir, `${name}.json`);
  if (existsSync(file)) return { keypair: loadKeypairFile(file), created: false };
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keypair = Keypair.generate();
  writeFileSync(file, JSON.stringify(Array.from(keypair.secretKey)), { mode: 0o600 });
  chmodSync(file, 0o600);
  return { keypair, created: true };
}

/** A key that must already exist (e.g. the v1 faucet that owns the test USDC mint). */
export function loadExistingKey(dir: string, name: string): Keypair {
  const file = path.join(dir, `${name}.json`);
  if (!existsSync(file)) throw new Error(`${file} not found`);
  return loadKeypairFile(file);
}

const isTokenProgram = (p: PublicKey) => p.equals(TOKEN_PROGRAM_ID) || p.equals(TOKEN_2022_PROGRAM_ID);

/** Token amount of a token account under either program, or 0 if it does not exist. */
export async function tokenAmount(connection: Connection, account: PublicKey): Promise<bigint> {
  const info = await connection.getAccountInfo(account, "confirmed");
  if (!info || !isTokenProgram(info.owner) || info.data.length < 72) return BigInt(0);
  return info.data.readBigUInt64LE(64);
}

/** Mint supply under either program, or 0 if the mint does not exist. */
export async function supplyOf(connection: Connection, mint: PublicKey): Promise<bigint> {
  const info = await connection.getAccountInfo(mint, "confirmed");
  if (!info || !isTokenProgram(info.owner) || info.data.length < 44) return BigInt(0);
  return info.data.readBigUInt64LE(36);
}

/** Associated token account (owner may be a PDA). */
export function ataOf(mint: PublicKey, owner: PublicKey, tokenProgram: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(mint, owner, true, tokenProgram);
}

export function fmtSol(lamports: number): string {
  return `${(lamports / 1e9).toFixed(4)} SOL`;
}

/** Whole stable units to base units. */
export const units = (whole: number) => BigInt(Math.round(whole * 1_000_000));
