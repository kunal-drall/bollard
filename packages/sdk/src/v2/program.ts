import { Program, type IdlAccounts, type IdlTypes, type Provider } from "@anchor-lang/core";
import type { Connection } from "@solana/web3.js";
import idl from "../idl/bollard_v2.json";
import type { BollardV2 } from "../idl/bollard_v2";

export type { BollardV2 } from "../idl/bollard_v2";

/** The bollard_v2 IDL (`src/idl/bollard_v2.json`, copied from `target/idl`). */
export const IDL_V2 = idl as unknown as BollardV2;

/** Decoded v2 account types (camelCase fields; u64/i64 are BN, enums are `{ variant: {} }`). */
export type PoolAccountV2 = IdlAccounts<BollardV2>["pool"];
export type LineAccountV2 = IdlAccounts<BollardV2>["line"];
export type CollateralAssetAccount = IdlAccounts<BollardV2>["collateralAsset"];
export type PendingChangeAccountV2 = IdlAccounts<BollardV2>["pendingChange"];
export type LineApplicationAccount = IdlAccounts<BollardV2>["lineApplication"];
export type EpochAccount = IdlAccounts<BollardV2>["epoch"];
export type RedeemRequestAccount = IdlAccounts<BollardV2>["redeemRequest"];
export type FenderLockAccount = IdlAccounts<BollardV2>["fenderLock"];
export type InitPoolParamsV2 = IdlTypes<BollardV2>["initPoolParams"];
export type LineTerms = IdlTypes<BollardV2>["lineTerms"];

/** v2 program client that signs and sends through `provider`. */
export function getProgramV2(provider: Provider): Program<BollardV2> {
  return new Program<BollardV2>(IDL_V2, provider);
}

/** Read-only v2 client: fetch and decode accounts, build instructions. Cannot send. */
export function getReadonlyProgramV2(connection: Connection): Program<BollardV2> {
  return new Program<BollardV2>(IDL_V2, { connection });
}
