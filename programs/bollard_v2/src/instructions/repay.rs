use crate::error::{ensure, BollardError};
use crate::events::Repaid;
use crate::math;
use crate::oracle::value_line;
use crate::state::*;
use crate::token::transfer_from_user;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenInterface;

#[derive(Accounts)]
pub struct Repay<'info> {
    pub payer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's stable mint (address checked); passed to `transfer_checked`.
    #[account(address = pool.stable_mint @ BollardError::WrongMint)]
    pub stable_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: the token program enforces the signer's authority and the mint.
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    #[account(address = pool.stable_token_program @ BollardError::WrongMint)]
    pub stable_token_program: Interface<'info, TokenInterface>,
}

/// Pays interest first, then principal. Any amount above the debt is not taken.
/// `amount = 0` is allowed so a cured margin call can be settled without a payment.
/// Remaining accounts (optional): the line's valuation accounts, so a partial
/// repayment can cure a margin call or shrink a booked loss.
pub fn handle_repay(ctx: Context<Repay>, amount: u64) -> Result<()> {
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    ensure(
        !line.is_closed_out() && line.state != LineState::Approved,
        BollardError::InvalidState,
    )?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    let interest_paid = amount.min(line.interest_owed);
    let principal_paid = (amount - interest_paid).min(line.principal);
    let fee = math::bps_of(interest_paid, pool.protocol_fee_bps)?;

    line.interest_owed -= interest_paid;
    line.principal -= principal_paid;
    pool.interest_receivable = pool.interest_receivable.saturating_sub(interest_paid);
    pool.total_principal_out = pool.total_principal_out.saturating_sub(principal_paid);
    pool.fees_owed = pool
        .fees_owed
        .checked_add(fee)
        .ok_or(BollardError::MathOverflow)?;
    pool.add_cash(interest_paid + principal_paid)?;
    let value = value_line(pool, line, ctx.remaining_accounts, now)?;
    if let Some(v) = value {
        line.set_value(v, now);
    }
    line.after_payment(key, pool, now, value)?;

    let a = &ctx.accounts;
    transfer_from_user(
        &a.stable_token_program,
        &a.source,
        &a.stable_mint,
        &a.cash_vault,
        &a.payer.to_account_info(),
        interest_paid + principal_paid,
        a.pool.stable_decimals,
    )?;
    emit!(Repaid {
        line: key,
        interest_paid,
        principal_paid,
        fee,
    });
    Ok(())
}
