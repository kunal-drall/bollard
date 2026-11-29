//! Bollard v2: stablecoin credit lines for vetted trading firms, funded by one
//! pool with two tranches (Senior and Fender), part-secured by multi-asset
//! collateral priced from Pyth. Harbormaster can only tighten; every loosening
//! waits on a public timelock. Senior exits through redemption epochs, Fender
//! through lockups and windows.

pub mod constants;
pub mod credential;
pub mod error;
pub mod events;
pub mod guard;
pub mod instructions;
pub mod math;
pub mod oracle;
pub mod state;
pub mod token;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("ARYXsv8s5kXTSdjxUYBaB1RPHDNwhmbR6AAiUbrVcmv1");

#[program]
pub mod bollard_v2 {
    use super::*;

    // ---- pool and lenders ----

    pub fn initialize_pool(ctx: Context<InitializePool>, params: InitPoolParams) -> Result<()> {
        handle_initialize_pool(ctx, params)
    }

    pub fn deposit(
        ctx: Context<Deposit>,
        tranche: u8,
        amount: u64,
        min_shares: u64,
    ) -> Result<()> {
        handle_deposit(ctx, tranche, amount, min_shares)
    }

    pub fn redeem(ctx: Context<Redeem>, tranche: u8, shares: u64, min_payout: u64) -> Result<()> {
        handle_redeem(ctx, tranche, shares, min_payout)
    }

    pub fn unlock_fender(ctx: Context<UnlockFender>) -> Result<()> {
        handle_unlock_fender(ctx)
    }

    pub fn request_redeem(ctx: Context<RequestRedeem>, shares: u64) -> Result<()> {
        handle_request_redeem(ctx, shares)
    }

    pub fn cancel_redeem(ctx: Context<CancelRedeem>, shares: u64) -> Result<()> {
        handle_cancel_redeem(ctx, shares)
    }

    pub fn process_epoch(ctx: Context<ProcessEpoch>) -> Result<()> {
        handle_process_epoch(ctx)
    }

    pub fn claim_redeem(ctx: Context<ClaimRedeem>, min_payout: u64) -> Result<()> {
        handle_claim_redeem(ctx, min_payout)
    }

    pub fn gate_fender<'info>(ctx: Context<'info, GateFender<'info>>) -> Result<()> {
        handle_gate_fender(ctx)
    }

    // ---- line lifecycle ----

    pub fn request_line(ctx: Context<RequestLine>, terms: LineTerms) -> Result<()> {
        handle_request_line(ctx, terms)
    }

    pub fn approve_line(ctx: Context<ApproveLine>) -> Result<()> {
        handle_approve_line(ctx)
    }

    pub fn reject_line(ctx: Context<RejectLine>) -> Result<()> {
        handle_reject_line(ctx)
    }

    pub fn open_line(ctx: Context<OpenLine>, borrower: Pubkey, terms: LineTerms) -> Result<()> {
        handle_open_line(ctx, borrower, terms)
    }

    pub fn activate_line(ctx: Context<ActivateLine>) -> Result<()> {
        handle_activate_line(ctx)
    }

    pub fn close_line(ctx: Context<CloseLine>) -> Result<()> {
        handle_close_line(ctx)
    }

    // ---- collateral ----

    pub fn add_collateral_asset(
        ctx: Context<AddCollateralAsset>,
        feed_id: [u8; 32],
        haircut_bps: u16,
        max_share_bps: u16,
    ) -> Result<()> {
        handle_add_collateral_asset(ctx, feed_id, haircut_bps, max_share_bps)
    }

    pub fn tighten_asset(ctx: Context<TightenAsset>, action: u8, value: u16) -> Result<()> {
        handle_tighten_asset(ctx, action, value)
    }

    pub fn post_collateral(ctx: Context<PostCollateral>, amount: u64) -> Result<()> {
        handle_post_collateral(ctx, amount)
    }

    pub fn withdraw_collateral(ctx: Context<WithdrawCollateral>, amount: u64) -> Result<()> {
        handle_withdraw_collateral(ctx, amount)
    }

    // ---- credit ----

    pub fn draw(ctx: Context<Draw>, amount: u64) -> Result<()> {
        handle_draw(ctx, amount)
    }

    pub fn repay(ctx: Context<Repay>, amount: u64) -> Result<()> {
        handle_repay(ctx, amount)
    }

    // ---- risk ----

    pub fn post_attestation(
        ctx: Context<PostAttestation>,
        equity: u64,
        report_hash: [u8; 32],
    ) -> Result<()> {
        handle_post_attestation(ctx, equity, report_hash)
    }

    pub fn tighten(ctx: Context<Tighten>, action: u8, value: u16) -> Result<()> {
        handle_tighten(ctx, action, value)
    }

    pub fn council_restore(ctx: Context<CouncilRestore>) -> Result<()> {
        handle_council_restore(ctx)
    }

    pub fn crank(ctx: Context<Crank>) -> Result<()> {
        handle_crank(ctx)
    }

    pub fn declare_default<'info>(ctx: Context<'info, DeclareDefault<'info>>) -> Result<()> {
        handle_declare_default(ctx)
    }

    pub fn record_recovery(ctx: Context<RecordRecovery>, amount: u64, proceeds: u64) -> Result<()> {
        handle_record_recovery(ctx, amount, proceeds)
    }

    pub fn mark_recovery(ctx: Context<MarkRecovery>) -> Result<()> {
        handle_mark_recovery(ctx)
    }

    // ---- governance ----

    pub fn queue_change(ctx: Context<QueueChange>, kind: ChangeKind, value: u64) -> Result<()> {
        handle_queue_change(ctx, kind, value)
    }

    pub fn execute_change(ctx: Context<ExecuteChange>) -> Result<()> {
        handle_execute_change(ctx)
    }

    pub fn cancel_change(ctx: Context<CancelChange>) -> Result<()> {
        handle_cancel_change(ctx)
    }

    pub fn remove_role(ctx: Context<RemoveRole>, role: u8) -> Result<()> {
        handle_remove_role(ctx, role)
    }

    pub fn set_paused(ctx: Context<SetPaused>, deposits: bool, draws: bool) -> Result<()> {
        handle_set_paused(ctx, deposits, draws)
    }

    pub fn withdraw_fees(ctx: Context<WithdrawFees>, amount: u64) -> Result<()> {
        handle_withdraw_fees(ctx, amount)
    }

    pub fn set_share_metadata(
        ctx: Context<SetShareMetadata>,
        tranche: u8,
        name: String,
        symbol: String,
        uri: String,
    ) -> Result<()> {
        handle_set_share_metadata(ctx, tranche, name, symbol, uri)
    }
}
