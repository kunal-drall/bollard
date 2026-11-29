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
/// Line collateral vault: `["collateral", line, mint]`, a token account owned by the pool.
#[constant]
pub const COLLATERAL_SEED: &[u8] = b"collateral";
#[constant]
pub const CHANGE_SEED: &[u8] = b"change";
/// Collateral registry entry: `["collateral_asset", pool, mint]`.
#[constant]
pub const COLLATERAL_ASSET_SEED: &[u8] = b"collateral_asset";
/// Pool recovery vault for seized collateral: `["recovery", pool, mint]`.
#[constant]
pub const RECOVERY_SEED: &[u8] = b"recovery";
/// Senior shares waiting in the redemption queue: `["senior_escrow", pool]`.
#[constant]
pub const SENIOR_ESCROW_SEED: &[u8] = b"senior_escrow";
/// Fender shares still inside their lockup: `["fender_escrow", pool]`.
#[constant]
pub const FENDER_ESCROW_SEED: &[u8] = b"fender_escrow";
/// A lender's locked Fender shares: `["fender_lock", pool, owner]`.
#[constant]
pub const FENDER_LOCK_SEED: &[u8] = b"fender_lock";
/// A lender's Senior redemption request: `["redeem", pool, owner]`.
#[constant]
pub const REDEEM_SEED: &[u8] = b"redeem";
/// A processed redemption epoch: `["epoch", pool, epoch_id u32 LE]`.
#[constant]
pub const EPOCH_SEED: &[u8] = b"epoch";
/// A borrower's line application: `["application", pool, application_id u32 LE]`.
#[constant]
pub const APPLICATION_SEED: &[u8] = b"application";

/// Basis-point denominator.
pub const BPS: u64 = 10_000;
/// Seconds in a 365-day year, used for simple-interest accrual.
pub const SECONDS_PER_YEAR: u64 = 31_536_000;
/// Harbormaster may cut the available factor, but never below this floor.
#[constant]
pub const MIN_AVAIL_FACTOR_BPS: u16 = 2_000;
/// Distinct collateral assets one line can hold.
#[constant]
pub const MAX_POSITIONS: u8 = 4;

pub const TRANCHE_SENIOR: u8 = 0;
pub const TRANCHE_FENDER: u8 = 1;

pub const TIGHTEN_FREEZE: u8 = 0;
pub const TIGHTEN_CUT_FACTOR: u8 = 1;
pub const TIGHTEN_MARGIN_CALL: u8 = 2;

pub const ASSET_RAISE_HAIRCUT: u8 = 0;
pub const ASSET_LOWER_MAX_SHARE: u8 = 1;
pub const ASSET_DISABLE: u8 = 2;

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

/// Pyth Solana Receiver: owner of every `PriceUpdateV2` account (sponsored
/// push feeds and user-posted updates alike).
pub const PYTH_RECEIVER_ID: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/// Anchor discriminator of `PriceUpdateV2`: sha256("account:PriceUpdateV2")[..8].
pub const PRICE_UPDATE_V2_DISC: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];
