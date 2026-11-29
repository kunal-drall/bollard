use crate::state::{ChangeKind, FreezeReason, LineState};
use anchor_lang::prelude::*;

#[event]
pub struct PoolInitialized {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub stable_mint: Pubkey,
    pub stable_token_program: Pubkey,
    /// SPL Token, or Token-2022 for a gated (allowlisted) Fender.
    pub fender_token_program: Pubkey,
}

#[event]
pub struct Deposited {
    pub pool: Pubkey,
    pub lender: Pubkey,
    pub tranche: u8,
    pub amount: u64,
    pub shares: u64,
    /// Fender only: shares stay in escrow until this time (0 = minted to the lender).
    pub unlock_at: i64,
}

#[event]
pub struct Redeemed {
    pub pool: Pubkey,
    pub lender: Pubkey,
    pub tranche: u8,
    pub shares: u64,
    pub amount: u64,
}

#[event]
pub struct FenderUnlocked {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
}

#[event]
pub struct RedeemRequested {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub epoch: u32,
    /// Positive for a request, negative for a cancellation.
    pub shares: i64,
    pub queued: u64,
}

#[event]
pub struct EpochProcessed {
    pub pool: Pubkey,
    pub epoch: u32,
    pub requested_shares: u64,
    pub filled_shares: u64,
    pub payout: u64,
    pub senior_value: u64,
    pub senior_supply: u64,
}

#[event]
pub struct RedeemClaimed {
    pub pool: Pubkey,
    pub owner: Pubkey,
    /// Epochs settled by this call, up to (not including) `epoch`.
    pub epoch: u32,
    pub filled_shares: u64,
    pub amount: u64,
}

#[event]
pub struct LineRequested {
    pub pool: Pubkey,
    pub application: Pubkey,
    pub id: u32,
    pub borrower: Pubkey,
    pub limit: u64,
}

#[event]
pub struct LineDecided {
    pub application: Pubkey,
    pub approved: bool,
    /// The opened line (default on rejection).
    pub line: Pubkey,
}

#[event]
pub struct LineOpened {
    pub pool: Pubkey,
    pub line: Pubkey,
    pub id: u32,
    pub borrower: Pubkey,
    pub limit: u64,
    pub activates_at: i64,
}

#[event]
pub struct LineStateChanged {
    pub line: Pubkey,
    pub from: LineState,
    pub to: LineState,
    pub frozen_by: FreezeReason,
    pub at: i64,
}

#[event]
pub struct CollateralAssetSet {
    pub pool: Pubkey,
    pub asset: Pubkey,
    pub mint: Pubkey,
    pub feed_id: [u8; 32],
    pub haircut_bps: u16,
    pub max_share_bps: u16,
    pub enabled: bool,
}

#[event]
pub struct CollateralPosted {
    pub line: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    /// Position after the change, in the asset's base units.
    pub position: u64,
}

#[event]
pub struct CollateralWithdrawn {
    pub line: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub position: u64,
}

#[event]
pub struct CollateralSeized {
    pub line: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    /// Value booked for the seized tokens (stable base units).
    pub booked: u64,
}

#[event]
pub struct RecoveryRecorded {
    pub pool: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub proceeds: u64,
    /// Booked recovery value released for the sold tokens.
    pub released: u64,
}

#[event]
pub struct RecoveryMarked {
    pub pool: Pubkey,
    pub asset: Pubkey,
    /// The asset's recovery mark after the change (up or down, never above its book).
    pub recovery_value: u64,
    pub pool_recovery_value: u64,
}

#[event]
pub struct FenderGated {
    pub pool: Pubkey,
    pub mint: Pubkey,
    /// Number of gate lists the Fender thaw now checks.
    pub lists: u8,
}

#[event]
pub struct Drawn {
    pub line: Pubkey,
    pub amount: u64,
    pub principal: u64,
    pub destination: Pubkey,
}

#[event]
pub struct Repaid {
    pub line: Pubkey,
    pub interest_paid: u64,
    pub principal_paid: u64,
    pub fee: u64,
}

#[event]
pub struct AttestationPosted {
    pub line: Pubkey,
    pub equity: u64,
    pub report_hash: [u8; 32],
    pub at: i64,
}

#[event]
pub struct FactorChanged {
    pub line: Pubkey,
    pub from: u16,
    pub to: u16,
}

#[event]
pub struct LossRebooked {
    pub line: Pubkey,
    pub booked_loss: u64,
    pub pool_expected_loss: u64,
}

#[event]
pub struct LineDefaulted {
    pub line: Pubkey,
    /// Total value booked for seized collateral (cash plus recovery).
    pub collateral_seized: u64,
    pub principal_written_off: u64,
    pub interest_written_off: u64,
    pub booked_loss_released: u64,
}

#[event]
pub struct ChangeQueued {
    pub change: Pubkey,
    pub target: Pubkey,
    pub kind: ChangeKind,
    pub value: u64,
    pub eta: i64,
}

#[event]
pub struct ChangeExecuted {
    pub change: Pubkey,
    pub target: Pubkey,
    pub kind: ChangeKind,
    pub value: u64,
    /// False when the change was cancelled instead.
    pub executed: bool,
}

/// The council cleared the guardian (`role` 0) or the Harbormaster (1) at once.
#[event]
pub struct RoleRemoved {
    pub pool: Pubkey,
    pub role: u8,
    /// The key that held the role.
    pub removed: Pubkey,
}

#[event]
pub struct PauseSet {
    pub pool: Pubkey,
    pub deposits: bool,
    pub draws: bool,
}

#[event]
pub struct FeesWithdrawn {
    pub pool: Pubkey,
    pub amount: u64,
    pub fees_owed: u64,
}

#[event]
pub struct ShareMetadataSet {
    pub pool: Pubkey,
    pub mint: Pubkey,
    pub tranche: u8,
    /// True when the metadata account was created, false when it was updated.
    pub created: bool,
}
