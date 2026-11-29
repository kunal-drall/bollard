use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::FeesWithdrawn;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use crate::token::transfer_from_pool;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{TokenAccount, TokenInterface};

#[derive(Accounts)]
pub struct WithdrawFees<'info> {
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's stable mint (address checked); passed to `transfer_checked`.
    #[account(address = pool.stable_mint @ BollardError::WrongMint)]
    pub stable_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// A stable-mint token account owned by the authority.
    #[account(mut, dup, constraint = destination.owner == authority.key() @ BollardError::Unauthorized)]
    pub destination: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    #[account(address = pool.stable_token_program @ BollardError::WrongMint)]
    pub stable_token_program: Interface<'info, TokenInterface>,
}

pub fn handle_withdraw_fees(ctx: Context<WithdrawFees>, amount: u64) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let pool = &mut ctx.accounts.pool;
    pool.accrue(now()?)?;
    pool.fees_owed = pool
        .fees_owed
        .checked_sub(amount)
        .ok_or(BollardError::InsufficientFees)?;
    pool.sub_cash(amount)?;
    let fees_owed = pool.fees_owed;

    let a = &ctx.accounts;
    transfer_from_pool(
        &a.pool,
        &a.stable_token_program,
        &a.cash_vault,
        &a.stable_mint,
        &a.destination.to_account_info(),
        amount,
        a.pool.stable_decimals,
    )?;
    emit!(FeesWithdrawn {
        pool: a.pool.key(),
        amount,
        fees_owed,
    });
    Ok(())
}
