//! Bollard: USDC credit lines for vetted trading firms, funded by one pool
//! with two tranches (Senior and Fender), part-secured by collateral held in
//! program-owned vaults. Harbormaster can only tighten; every loosening waits
//! on a public timelock.

pub mod constants;
pub mod error;
pub mod events;
pub mod guard;
pub mod instructions;
pub mod math;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi");

#[program]
pub mod bollard {
    use super::*;

    pub fn initialize_pool(ctx: Context<InitializePool>, params: InitPoolParams) -> Result<()> {
        handle_initialize_pool(ctx, params)
    }

    pub fn deposit(ctx: Context<Deposit>, tranche: u8, amount: u64) -> Result<()> {
        handle_deposit(ctx, tranche, amount)
    }

    pub fn redeem(ctx: Context<Redeem>, tranche: u8, shares: u64) -> Result<()> {
        handle_redeem(ctx, tranche, shares)
    }

    pub fn open_line(ctx: Context<OpenLine>, params: OpenLineParams) -> Result<()> {
        handle_open_line(ctx, params)
    }

    pub fn activate_line(ctx: Context<ActivateLine>) -> Result<()> {
        handle_activate_line(ctx)
    }

    pub fn post_collateral(ctx: Context<PostCollateral>, amount: u64) -> Result<()> {
        handle_post_collateral(ctx, amount)
    }

    pub fn withdraw_collateral(ctx: Context<WithdrawCollateral>, amount: u64) -> Result<()> {
        handle_withdraw_collateral(ctx, amount)
    }

    pub fn draw(ctx: Context<Draw>, amount: u64) -> Result<()> {
        handle_draw(ctx, amount)
    }

    pub fn repay(ctx: Context<Repay>, amount: u64) -> Result<()> {
        handle_repay(ctx, amount)
    }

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

    pub fn declare_default(ctx: Context<DeclareDefault>) -> Result<()> {
        handle_declare_default(ctx)
    }

    pub fn queue_change(ctx: Context<QueueChange>, kind: ChangeKind, value: u64) -> Result<()> {
        handle_queue_change(ctx, kind, value)
    }

    pub fn execute_change(ctx: Context<ExecuteChange>) -> Result<()> {
        handle_execute_change(ctx)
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
