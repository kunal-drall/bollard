/**
 * PDAs of every bollard_v2 account (docs/dev/v2-program-notes.md "PDAs").
 * Every helper takes an optional program id so tests can point at a local build.
 */
import { PublicKey } from "@solana/web3.js";
import { TOKEN_METADATA_PROGRAM_ID } from "../constants";
import { u32le } from "../pda";
import { BPF_UPGRADEABLE_LOADER_ID, PROGRAM_ID_V2, SEEDS_V2 } from "./constants";

const utf8 = (s: string) => new TextEncoder().encode(s);

function pda(seeds: Uint8Array[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

/** Pool: `["pool", stable_mint]`. One pool per stable mint. */
export function poolPda(stableMint: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.pool), stableMint.toBytes()], programId);
}

/** Cash vault (stable token account, authority = pool): `["cash", pool]`. */
export function cashVaultPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.cash), pool.toBytes()], programId);
}

/** Senior share mint (classic SPL Token): `["senior", pool]`. */
export function seniorMintPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.senior), pool.toBytes()], programId);
}

/** Fender share mint (SPL Token, or Token-2022 in a gated pool): `["fender", pool]`. */
export function fenderMintPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.fender), pool.toBytes()], programId);
}

/** Senior shares waiting in the redemption queue: `["senior_escrow", pool]`. */
export function seniorEscrowPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.seniorEscrow), pool.toBytes()], programId);
}

/** Fender shares inside their lockup: `["fender_escrow", pool]`. */
export function fenderEscrowPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.fenderEscrow), pool.toBytes()], programId);
}

/** Collateral registry entry: `["collateral_asset", pool, mint]`. */
export function collateralAssetPda(pool: PublicKey, mint: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.collateralAsset), pool.toBytes(), mint.toBytes()], programId);
}

/**
 * Recovery vault for seized collateral: `["recovery", pool, mint]`. Not created for the
 * pool's own stable (its seizures go to the cash vault, which is then `asset.recovery_vault`).
 */
export function recoveryVaultPda(pool: PublicKey, mint: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.recovery), pool.toBytes(), mint.toBytes()], programId);
}

/** Line: `["line", pool, id u32 LE]` (id = `pool.line_count` before it is created). */
export function linePda(pool: PublicKey, id: number, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.line), pool.toBytes(), u32le(id)], programId);
}

/** A line's collateral vault for one mint: `["collateral", line, mint]`. */
export function collateralVaultPda(line: PublicKey, mint: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.collateral), line.toBytes(), mint.toBytes()], programId);
}

/** Borrower application: `["application", pool, id u32 LE]` (id = `pool.application_count`). */
export function applicationPda(pool: PublicKey, id: number, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.application), pool.toBytes(), u32le(id)], programId);
}

/** PendingChange: `["change", pool, id u32 LE]` (id = `pool.change_count`). */
export function changePda(pool: PublicKey, id: number, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.change), pool.toBytes(), u32le(id)], programId);
}

/** A lender's Senior redemption request: `["redeem", pool, owner]`. */
export function redeemRequestPda(pool: PublicKey, owner: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.redeem), pool.toBytes(), owner.toBytes()], programId);
}

/** A processed redemption epoch: `["epoch", pool, epoch_id u32 LE]`. */
export function epochPda(pool: PublicKey, epochId: number, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.epoch), pool.toBytes(), u32le(epochId)], programId);
}

/** A lender's locked Fender: `["fender_lock", pool, owner]`. Pass it on every `deposit`. */
export function fenderLockPda(pool: PublicKey, owner: PublicKey, programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([utf8(SEEDS_V2.fenderLock), pool.toBytes(), owner.toBytes()], programId);
}

/** The program's ProgramData (read by `initialize_pool` for the upgrade authority). */
export function programDataPda(programId: PublicKey = PROGRAM_ID_V2): PublicKey {
  return pda([programId.toBytes()], BPF_UPGRADEABLE_LOADER_ID);
}

/** Metaplex metadata of a share mint: `["metadata", token_metadata, mint]` under Token Metadata. */
export function shareMetadataPda(mint: PublicKey): PublicKey {
  return pda([utf8(SEEDS_V2.metadata), TOKEN_METADATA_PROGRAM_ID.toBytes(), mint.toBytes()], TOKEN_METADATA_PROGRAM_ID);
}

/** Every address derived from one stable mint. */
export function poolAddressesV2(stableMint: PublicKey, programId: PublicKey = PROGRAM_ID_V2) {
  const pool = poolPda(stableMint, programId);
  return {
    pool,
    cashVault: cashVaultPda(pool, programId),
    seniorMint: seniorMintPda(pool, programId),
    fenderMint: fenderMintPda(pool, programId),
    seniorEscrow: seniorEscrowPda(pool, programId),
    fenderEscrow: fenderEscrowPda(pool, programId),
    stableAsset: collateralAssetPda(pool, stableMint, programId),
  };
}
