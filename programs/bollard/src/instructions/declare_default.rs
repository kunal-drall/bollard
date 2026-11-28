use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::LineDefaulted;
use crate::guard::forbid_durable_nonce;
use crate::instructions::transfer_from_pool;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct DeclareDefault<'info> {
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: PDA verified by seeds; created by initialize_pool as the pool's USDC account.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: PDA verified by seeds; created by open_line as a pool-owned USDC account.
    #[account(mut, seeds = [COLLATERAL_SEED, line.key().as_ref()], bump = line.vault_bump)]
    pub collateral_vault: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

/// Delinquent -> Defaulted. Collateral (up to the debt) moves to the cash vault,
/// principal and interest are written off and the booked loss is released.
/// Losses then fall on Fender first through the value formulas.
pub fn handle_declare_default(ctx: Context<DeclareDefault>) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    ensure(
        line.state == LineState::Delinquent,
        BollardError::InvalidState,
    )?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    let seized = line.collateral.min(line.debt());
    let principal = line.principal;
    let interest = line.interest_owed;
    let released = line.booked_loss;

    pool.total_principal_out = pool.total_principal_out.saturating_sub(principal);
    pool.interest_receivable = pool.interest_receivable.saturating_sub(interest);
    pool.expected_loss = pool.expected_loss.saturating_sub(released);
    line.principal = 0;
    line.interest_owed = 0;
    line.booked_loss = 0;
    // Collateral above the debt stays in the vault for the borrower to withdraw.
    line.collateral -= seized;
    line.transition(key, LineState::Defaulted, now);

    transfer_from_pool(
        &ctx.accounts.pool,
        ctx.accounts.collateral_vault.to_account_info(),
        ctx.accounts.cash_vault.to_account_info(),
        seized,
    )?;
    emit!(LineDefaulted {
        line: key,
        collateral_seized: seized,
        principal_written_off: principal,
        interest_written_off: interest,
        booked_loss_released: released,
    });
    Ok(())
}
