use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::CollateralPosted;
use crate::instructions::transfer_from_user;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct PostCollateral<'info> {
    pub payer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: PDA verified by seeds; created by open_line as a pool-owned USDC account.
    #[account(mut, seeds = [COLLATERAL_SEED, line.key().as_ref()], bump = line.vault_bump)]
    pub collateral_vault: UncheckedAccount<'info>,
    /// CHECK: the token program enforces the signer's authority and that the mint matches the pool vault.
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_post_collateral(ctx: Context<PostCollateral>, amount: u64) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    ensure(!line.is_closed_out(), BollardError::InvalidState)?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;
    line.collateral = line
        .collateral
        .checked_add(amount)
        .ok_or(BollardError::MathOverflow)?;
    line.after_payment(key, pool, now)?;
    let collateral = line.collateral;

    transfer_from_user(
        ctx.accounts.source.to_account_info(),
        ctx.accounts.collateral_vault.to_account_info(),
        ctx.accounts.payer.to_account_info(),
        amount,
    )?;
    emit!(CollateralPosted {
        line: key,
        amount,
        collateral,
    });
    Ok(())
}
