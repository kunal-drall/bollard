import * as anchorNs from "@anchor-lang/core";
import { Program, type IdlAccounts, type IdlTypes, type Provider } from "@anchor-lang/core";
import type { Connection } from "@solana/web3.js";
import idl from "./idl/bollard.json";
import type { Bollard } from "./idl/bollard";

export type { Bollard } from "./idl/bollard";

/**
 * The program IDL (`src/idl/bollard.json`, copied from `target/idl`). Typed as
 * the camelCase `Bollard` helper type the way Anchor clients expect; the JSON
 * itself keeps snake_case names and `Program` converts them.
 */
export const IDL = idl as unknown as Bollard;

/**
 * Anchor's BN class. Node ESM cannot see `BN` as a named export of the CommonJS
 * build (bundlers can), so read it from whichever shape the import has.
 */
export const BN: typeof anchorNs.BN =
  anchorNs.BN ?? (anchorNs as unknown as { default: typeof anchorNs }).default.BN;
export type BN = anchorNs.BN;

/** u64 / i64 instruction argument from a bigint, number or decimal string. */
export function toBN(v: bigint | number | string): anchorNs.BN {
  return new BN(v.toString());
}

/** Decoded account types (camelCase fields; u64/i64 are BN, enums are `{ variant: {} }`). */
export type PoolAccount = IdlAccounts<Bollard>["pool"];
export type LineAccount = IdlAccounts<Bollard>["line"];
export type PendingChangeAccount = IdlAccounts<Bollard>["pendingChange"];
export type InitPoolParams = IdlTypes<Bollard>["initPoolParams"];
export type OpenLineParams = IdlTypes<Bollard>["openLineParams"];

/** Program client that signs and sends through `provider` (e.g. an AnchorProvider with a wallet). */
export function getProgram(provider: Provider): Program<Bollard> {
  return new Program<Bollard>(IDL, provider);
}

/** Read-only client: fetch and decode accounts, build instructions. Cannot send. */
export function getReadonlyProgram(connection: Connection): Program<Bollard> {
  return new Program<Bollard>(IDL, { connection });
}
