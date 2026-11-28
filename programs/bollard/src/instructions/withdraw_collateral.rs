use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::CollateralWithdrawn;
use crate::instructions::{token_amount, transfer_from_pool};
use crate::math;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct WithdrawCollateral<'info> {
    pub borrower: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's cash vault, address checked against the pool.
    #[account(address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool, has_one = borrower @ BollardError::Unauthorized)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: PDA verified by seeds; created by open_line as a pool-owned USDC account.
    #[account(mut, seeds = [COLLATERAL_SEED, line.key().as_ref()], bump = line.vault_bump)]
    pub collateral_vault: UncheckedAccount<'info>,
    /// CHECK: USDC destination chosen by the borrower; the token program rejects a mint mismatch.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_withdraw_collateral(ctx: Context<WithdrawCollateral>, amount: u64) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let cash = token_amount(&ctx.accounts.cash_vault)?;
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    // Active lines, or leftover collateral after a default (debt is zero by then).
    ensure(
        line.state == LineState::Active || line.state == LineState::Defaulted,
        BollardError::LineNotActive,
    )?;
    line.collateral = line
        .collateral
        .checked_sub(amount)
        .ok_or(BollardError::InsufficientCollateral)?;
    ensure(
        math::ratio_at_least(line.collateral, line.debt(), line.min_collateral_bps),
        BollardError::InsufficientCollateral,
    )?;
    let (_, fender_value) = math::split(pool.value(cash), pool.senior_claim);
    ensure(
        line.unsecured() <= fender_value,
        BollardError::ExceedsFenderCover,
    )?;
    let collateral = line.collateral;

    transfer_from_pool(
        &ctx.accounts.pool,
        ctx.accounts.collateral_vault.to_account_info(),
        ctx.accounts.destination.to_account_info(),
        amount,
    )?;
    emit!(CollateralWithdrawn {
        line: key,
        amount,
        collateral,
    });
    Ok(())
}
