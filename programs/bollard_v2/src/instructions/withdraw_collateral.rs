use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::CollateralWithdrawn;
use crate::math;
use crate::oracle::require_value;
use crate::state::*;
use crate::token::{token_amount, transfer_from_pool};
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenInterface};

#[derive(Accounts)]
pub struct WithdrawCollateral<'info> {
    pub borrower: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's cash vault (address checked); balance read by `token_amount`.
    #[account(address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool, has_one = borrower @ BollardError::Unauthorized)]
    pub line: Box<Account<'info, Line>>,
    #[account(has_one = pool, has_one = mint)]
    pub asset: Box<Account<'info, CollateralAsset>>,
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    /// CHECK: PDA verified by seeds; a pool-owned token account created by post_collateral.
    #[account(mut, seeds = [COLLATERAL_SEED, line.key().as_ref(), mint.key().as_ref()], bump)]
    pub collateral_vault: UncheckedAccount<'info>,
    /// CHECK: destination chosen by the borrower; the token program rejects a mint mismatch.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    #[account(address = asset.token_program @ BollardError::WrongMint)]
    pub token_program: Interface<'info, TokenInterface>,
}

/// Borrower takes collateral back from an Active line (or leftovers after a
/// default). Remaining accounts: the line's valuation accounts, required while
/// the line has debt (ignored when it has none); the ratio and Fender-cover
/// checks use the value after the withdrawal.
pub fn handle_withdraw_collateral(ctx: Context<WithdrawCollateral>, amount: u64) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let mint = ctx.accounts.mint.key();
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
    let slot = line
        .slot_of(&mint)
        .ok_or(BollardError::InsufficientCollateral)?;
    let pos = &mut line.positions[slot];
    pos.amount = pos
        .amount
        .checked_sub(amount)
        .ok_or(BollardError::InsufficientCollateral)?;
    let position = pos.amount;
    let debt = line.debt();
    if debt > 0 {
        let v = require_value(pool, line, ctx.remaining_accounts, now)?;
        ensure(
            math::ratio_at_least(v, debt, line.min_collateral_bps),
            BollardError::InsufficientCollateral,
        )?;
        let (_, fender_value) = math::split(pool.value(cash), pool.senior_claim);
        ensure(
            debt.saturating_sub(v) <= fender_value,
            BollardError::ExceedsFenderCover,
        )?;
        line.set_value(v, now);
    }

    let a = &ctx.accounts;
    transfer_from_pool(
        &a.pool,
        &a.token_program,
        &a.collateral_vault,
        &a.mint.to_account_info(),
        &a.destination,
        amount,
        a.mint.decimals,
    )?;
    emit!(CollateralWithdrawn {
        line: key,
        mint,
        amount,
        position,
    });
    Ok(())
}
