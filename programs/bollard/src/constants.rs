use anchor_lang::prelude::*;

#[constant]
pub const POOL_SEED: &[u8] = b"pool";
#[constant]
pub const CASH_SEED: &[u8] = b"cash";
#[constant]
pub const SENIOR_SEED: &[u8] = b"senior";
#[constant]
pub const FENDER_SEED: &[u8] = b"fender";
#[constant]
pub const LINE_SEED: &[u8] = b"line";
#[constant]
pub const COLLATERAL_SEED: &[u8] = b"collateral";
#[constant]
pub const CHANGE_SEED: &[u8] = b"change";

/// Basis-point denominator.
pub const BPS: u64 = 10_000;
/// Seconds in a 365-day year, used for simple-interest accrual.
pub const SECONDS_PER_YEAR: u64 = 31_536_000;
/// Harbormaster may cut the available factor, but never below this floor.
#[constant]
pub const MIN_AVAIL_FACTOR_BPS: u16 = 2_000;

pub const TRANCHE_SENIOR: u8 = 0;
pub const TRANCHE_FENDER: u8 = 1;

pub const TIGHTEN_FREEZE: u8 = 0;
pub const TIGHTEN_CUT_FACTOR: u8 = 1;
pub const TIGHTEN_MARGIN_CALL: u8 = 2;

/// Instructions sysvar (read by the durable-nonce guard).
pub const IX_SYSVAR: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");
/// System Program `AdvanceNonceAccount` discriminator (u32 LE).
pub const ADVANCE_NONCE_IX: u32 = 4;

/// SPL Memo v2 and the legacy v1 program. `post_attestation` requires a Memo in
/// the same transaction whose data hashes to `report_hash`.
pub const MEMO_PROGRAM_ID: Pubkey = pubkey!("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
pub const MEMO_V1_PROGRAM_ID: Pubkey = pubkey!("Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo");

/// Metaplex Token Metadata program (share-token name, symbol and URI).
pub const TOKEN_METADATA_ID: Pubkey = pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
/// Metadata PDA prefix: `["metadata", TOKEN_METADATA_ID, mint]` under TOKEN_METADATA_ID.
#[constant]
pub const METADATA_SEED: &[u8] = b"metadata";
/// Token Metadata limits on the strings it stores.
pub const MAX_NAME_LEN: usize = 32;
pub const MAX_SYMBOL_LEN: usize = 10;
pub const MAX_URI_LEN: usize = 200;
