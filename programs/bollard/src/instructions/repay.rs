use crate::error::{ensure, BollardError};
use crate::events::Repaid;
use crate::instructions::transfer_from_user;
use crate::math;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct Repay<'info> {
    pub payer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: PDA verified by seeds; created by initialize_pool as the pool's USDC account.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: the token program enforces the signer's authority and that the mint matches the pool vault.
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

/// Pays interest first, then principal. Any amount above the debt is not taken.
/// `amount = 0` is allowed so a cured margin call can be settled without a payment.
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
    line.after_payment(key, pool, now)?;

    transfer_from_user(
        ctx.accounts.source.to_account_info(),
        ctx.accounts.cash_vault.to_account_info(),
        ctx.accounts.payer.to_account_info(),
        interest_paid + principal_paid,
    )?;
    emit!(Repaid {
        line: key,
        interest_paid,
        principal_paid,
        fee,
    });
    Ok(())
}
