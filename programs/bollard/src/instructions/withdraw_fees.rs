use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::FeesWithdrawn;
use crate::guard::forbid_durable_nonce;
use crate::instructions::{token_owner, transfer_from_pool};
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct WithdrawFees<'info> {
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: PDA verified by seeds; created by initialize_pool as the pool's USDC account.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: a USDC token account owned by the authority (checked in the handler);
    /// the token program rejects a mint mismatch with the cash vault.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_withdraw_fees(ctx: Context<WithdrawFees>, amount: u64) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    ensure(amount > 0, BollardError::ZeroAmount)?;
    ensure(
        token_owner(&ctx.accounts.destination)? == ctx.accounts.authority.key(),
        BollardError::Unauthorized,
    )?;
    let pool = &mut ctx.accounts.pool;
    pool.accrue(now()?)?;
    pool.fees_owed = pool
        .fees_owed
        .checked_sub(amount)
        .ok_or(BollardError::InsufficientFees)?;
    let fees_owed = pool.fees_owed;

    transfer_from_pool(
        &ctx.accounts.pool,
        ctx.accounts.cash_vault.to_account_info(),
        ctx.accounts.destination.to_account_info(),
        amount,
    )?;
    emit!(FeesWithdrawn {
        pool: ctx.accounts.pool.key(),
        amount,
        fees_owed,
    });
    Ok(())
}
