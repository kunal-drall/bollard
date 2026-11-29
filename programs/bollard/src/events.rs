use crate::state::{ChangeKind, FreezeReason, LineState};
use anchor_lang::prelude::*;

#[event]
pub struct PoolInitialized {
    pub pool: Pubkey,
    pub authority: Pubkey,
    pub usdc_mint: Pubkey,
}

#[event]
pub struct Deposited {
    pub pool: Pubkey,
    pub lender: Pubkey,
    pub tranche: u8,
    pub amount: u64,
    pub shares: u64,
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
pub struct CollateralPosted {
    pub line: Pubkey,
    pub amount: u64,
    pub collateral: u64,
}

#[event]
pub struct CollateralWithdrawn {
    pub line: Pubkey,
    pub amount: u64,
    pub collateral: u64,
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
    pub collateral_seized: u64,
    pub principal_written_off: u64,
    pub interest_written_off: u64,
    pub booked_loss_released: u64,
}

#[event]
pub struct ChangeQueued {
    pub change: Pubkey,
    pub line: Pubkey,
    pub kind: ChangeKind,
    pub value: u64,
    pub eta: i64,
}

#[event]
pub struct ChangeExecuted {
    pub change: Pubkey,
    pub line: Pubkey,
    pub kind: ChangeKind,
    pub value: u64,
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
