use crate::constants::*;
use crate::error::BollardError;
use crate::events::PauseSet;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct SetPaused<'info> {
    /// Guardian or Risk Council (pool authority).
    pub signer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// The authority sets both flags exactly. The guardian can only pause:
/// passing `true` pauses, passing `false` leaves that flag as it is.
pub fn handle_set_paused(ctx: Context<SetPaused>, deposits: bool, draws: bool) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let signer = ctx.accounts.signer.key();
    let pool = &mut ctx.accounts.pool;
    pool.accrue(now()?)?;
    if signer == pool.authority {
        pool.paused_deposits = deposits;
        pool.paused_draws = draws;
    } else if signer == pool.guardian {
        pool.paused_deposits |= deposits;
        pool.paused_draws |= draws;
    } else {
        return Err(BollardError::Unauthorized.into());
    }
    emit!(PauseSet {
        pool: pool.key(),
        deposits: pool.paused_deposits,
        draws: pool.paused_draws,
    });
    Ok(())
}
