/**
 * Remaining accounts a line's instructions need (docs/dev/v2-program-notes.md
 * "Valuation accounts"): for each slot of the line, its CollateralAsset, followed by
 * a Pyth `PriceUpdateV2` when the asset is oracle-priced (enabled or not).
 */
import { PublicKey, type AccountMeta } from "@solana/web3.js";
import { collateralVaultPda } from "./pda";
import { PROGRAM_ID_V2 } from "./constants";

/** A pool's collateral asset as clients address it. */
export interface PoolAssetRef {
  mint: PublicKey;
  /** CollateralAsset PDA `["collateral_asset", pool, mint]`. */
  asset: PublicKey;
  /** Hex feed id; all zeros for par. */
  feedId: string;
  /** The PriceUpdateV2 account to pass for an oracle-priced asset (null for par). */
  priceAccount: PublicKey | null;
  tokenProgram: PublicKey;
  /** `asset.recovery_vault` (the cash vault for the pool's own stable). */
  recoveryVault: PublicKey;
  decimals: number;
}

const isParHex = (hex: string) => /^0{64}$/.test(hex);
const ro = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: false });
const rw = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });

function refFor(assets: PoolAssetRef[], mint: PublicKey): PoolAssetRef {
  const a = assets.find((x) => x.mint.equals(mint));
  if (!a) throw new Error(`No collateral asset registered for mint ${mint.toBase58()}`);
  return a;
}

/**
 * Valuation accounts for a line. Includes every slot holding collateral, plus `extraMint`
 * (a mint a `post_collateral` is about to add). Each slot appears once, in slot order.
 */
export function valuationAccounts(
  line: { positions: Array<{ mint: PublicKey; amount: { toString(): string } | bigint }> },
  assets: PoolAssetRef[],
  opts: { extraMint?: PublicKey } = {},
): AccountMeta[] {
  const mints: PublicKey[] = [];
  for (const p of line.positions) {
    if (p.mint.equals(PublicKey.default) || BigInt(p.amount.toString()) === BigInt(0)) continue;
    if (!mints.some((m) => m.equals(p.mint))) mints.push(p.mint);
  }
  if (opts.extraMint && !mints.some((m) => m.equals(opts.extraMint!))) mints.push(opts.extraMint);
  const out: AccountMeta[] = [];
  for (const mint of mints) {
    const a = refFor(assets, mint);
    out.push(ro(a.asset));
    if (!isParHex(a.feedId)) {
      if (!a.priceAccount) throw new Error(`No price account for oracle-priced mint ${mint.toBase58()}`);
      out.push(ro(a.priceAccount));
    }
  }
  return out;
}

/** True when valuing the line needs at least one Pyth price. */
export function needsOracle(
  line: { positions: Array<{ mint: PublicKey; amount: { toString(): string } | bigint }> },
  assets: PoolAssetRef[],
): boolean {
  return line.positions.some(
    (p) =>
      !p.mint.equals(PublicKey.default) &&
      BigInt(p.amount.toString()) > BigInt(0) &&
      !isParHex(refFor(assets, p.mint).feedId),
  );
}

/**
 * `declare_default` remaining accounts: one group per slot holding collateral, in slot
 * order: `asset (w), price (if oracle-priced), mint, line vault (w), recovery vault (w), token program`.
 */
export function defaultAccounts(
  lineKey: PublicKey,
  line: { positions: Array<{ mint: PublicKey; amount: { toString(): string } | bigint }> },
  assets: PoolAssetRef[],
  programId: PublicKey = PROGRAM_ID_V2,
): AccountMeta[] {
  const out: AccountMeta[] = [];
  for (const p of line.positions) {
    if (BigInt(p.amount.toString()) === BigInt(0)) continue;
    const a = refFor(assets, p.mint);
    out.push(rw(a.asset));
    if (!isParHex(a.feedId)) {
      if (!a.priceAccount) throw new Error(`No price account for oracle-priced mint ${p.mint.toBase58()}`);
      out.push(ro(a.priceAccount));
    }
    out.push(ro(a.mint), rw(collateralVaultPda(lineKey, a.mint, programId)), rw(a.recoveryVault), ro(a.tokenProgram));
  }
  return out;
}

/** `mark_recovery` / `record_recovery` remaining accounts: the asset's price when oracle-priced. */
export function recoveryAccounts(asset: PoolAssetRef): AccountMeta[] {
  if (isParHex(asset.feedId)) return [];
  if (!asset.priceAccount) throw new Error(`No price account for oracle-priced mint ${asset.mint.toBase58()}`);
  return [ro(asset.priceAccount)];
}
