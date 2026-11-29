import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID, SEEDS, TOKEN_METADATA_PROGRAM_ID } from "./constants";

const utf8 = (s: string) => new TextEncoder().encode(s);

/** u32 little-endian, as the program uses for line and change indexes. */
export function u32le(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) {
    throw new RangeError(`u32 out of range: ${n}`);
  }
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, true);
  return out;
}

function pda(seeds: Uint8Array[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

/** Pool: `["pool", usdc_mint]`. */
export function poolPda(usdcMint: PublicKey, programId: PublicKey = PROGRAM_ID): PublicKey {
  return pda([utf8(SEEDS.pool), usdcMint.toBytes()], programId);
}

/** Pool cash vault (USDC token account, authority = pool): `["cash", pool]`. */
export function cashVaultPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID): PublicKey {
  return pda([utf8(SEEDS.cash), pool.toBytes()], programId);
}

/** Senior share mint (blUSDC): `["senior", pool]`. */
export function seniorMintPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID): PublicKey {
  return pda([utf8(SEEDS.senior), pool.toBytes()], programId);
}

/** Fender share mint (bfUSDC): `["fender", pool]`. */
export function fenderMintPda(pool: PublicKey, programId: PublicKey = PROGRAM_ID): PublicKey {
  return pda([utf8(SEEDS.fender), pool.toBytes()], programId);
}

/** Line: `["line", pool, id u32 LE]`. */
export function linePda(pool: PublicKey, id: number, programId: PublicKey = PROGRAM_ID): PublicKey {
  return pda([utf8(SEEDS.line), pool.toBytes(), u32le(id)], programId);
}

/** Line collateral vault (USDC token account, authority = pool): `["collateral", line]`. */
export function collateralVaultPda(line: PublicKey, programId: PublicKey = PROGRAM_ID): PublicKey {
  return pda([utf8(SEEDS.collateral), line.toBytes()], programId);
}

/** PendingChange: `["change", pool, id u32 LE]`. */
export function changePda(pool: PublicKey, id: number, programId: PublicKey = PROGRAM_ID): PublicKey {
  return pda([utf8(SEEDS.change), pool.toBytes(), u32le(id)], programId);
}

/**
 * Metaplex metadata of a share mint (written by `set_share_metadata`):
 * `["metadata", token_metadata_program, mint]` under the Token Metadata program.
 */
export function shareMetadataPda(mint: PublicKey): PublicKey {
  return pda(
    [utf8(SEEDS.metadata), TOKEN_METADATA_PROGRAM_ID.toBytes(), mint.toBytes()],
    TOKEN_METADATA_PROGRAM_ID,
  );
}

/** Every address that hangs off one pool. */
export function poolAddresses(usdcMint: PublicKey, programId: PublicKey = PROGRAM_ID) {
  const pool = poolPda(usdcMint, programId);
  return {
    pool,
    cashVault: cashVaultPda(pool, programId),
    seniorMint: seniorMintPda(pool, programId),
    fenderMint: fenderMintPda(pool, programId),
  };
}
