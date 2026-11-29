use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::LineOpened;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct OpenLine<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(
        init,
        payer = authority,
        space = 8 + Line::INIT_SPACE,
        seeds = [LINE_SEED, pool.key().as_ref(), &pool.line_count.to_le_bytes()],
        bump
    )]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn validate_terms(t: &LineTerms, now: i64) -> Result<()> {
    ensure(
        t.limit > 0
            && t.rate_bps <= 10_000
            && t.call_collateral_bps <= t.min_collateral_bps
            && t.maturity > now,
        BollardError::InvalidParams,
    )
}

/// Write a new Approved line (activates after the loosen timelock) and bump `line_count`.
#[allow(clippy::too_many_arguments)]
pub fn create_line(
    pool: &mut Pool,
    pool_key: Pubkey,
    line: &mut Line,
    line_key: Pubkey,
    borrower: Pubkey,
    t: &LineTerms,
    application: Pubkey,
    bump: u8,
    now: i64,
) -> Result<()> {
    validate_terms(t, now)?;
    let id = pool.line_count;
    pool.line_count = id.checked_add(1).ok_or(BollardError::MathOverflow)?;
    let activates_at = now
        .checked_add(pool.loosen_timelock)
        .ok_or(BollardError::MathOverflow)?;
    *line = Line {
        pool: pool_key,
        borrower,
        draw_wallet: t.draw_wallet,
        id,
        label: t.label,
        limit: t.limit,
        avail_factor_bps: 10_000,
        rate_bps: t.rate_bps,
        min_collateral_bps: t.min_collateral_bps,
        call_collateral_bps: t.call_collateral_bps,
        min_equity: t.min_equity,
        principal: 0,
        interest_owed: 0,
        last_accrual: now,
        positions: [Position::default(); 4],
        collateral_value: 0,
        valued_at: 0,
        state: LineState::Approved,
        frozen_by: FreezeReason::None,
        activates_at,
        maturity: t.maturity,
        call_deadline: 0,
        delinquent_since: 0,
        last_attestation: 0,
        last_equity: 0,
        last_report_hash: [0; 32],
        booked_loss: 0,
        application,
        version: 0,
        bump,
    };
    emit!(LineOpened {
        pool: pool_key,
        line: line_key,
        id,
        borrower,
        limit: t.limit,
        activates_at,
    });
    Ok(())
}

/// Council opens a line directly. It is Approved until `now + loosen_timelock`.
pub fn handle_open_line(ctx: Context<OpenLine>, borrower: Pubkey, terms: LineTerms) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let pool_key = ctx.accounts.pool.key();
    let line_key = ctx.accounts.line.key();
    create_line(
        &mut ctx.accounts.pool,
        pool_key,
        &mut ctx.accounts.line,
        line_key,
        borrower,
        &terms,
        Pubkey::default(),
        ctx.bumps.line,
        now,
    )
}
