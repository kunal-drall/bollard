use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::FactorChanged;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct CouncilRestore<'info> {
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// Frozen -> Active for any freeze reason, and the available factor back to 100%.
pub fn handle_council_restore(ctx: Context<CouncilRestore>) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    ensure(line.state == LineState::Frozen, BollardError::InvalidState)?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    if line.avail_factor_bps != 10_000 {
        emit!(FactorChanged {
            line: key,
            from: line.avail_factor_bps,
            to: 10_000,
        });
        line.avail_factor_bps = 10_000;
    }
    line.transition(key, LineState::Active, now);
    Ok(())
}
