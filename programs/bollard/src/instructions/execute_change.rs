use crate::error::{ensure, BollardError};
use crate::events::{ChangeExecuted, FactorChanged};
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct ExecuteChange<'info> {
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    #[account(mut, dup, has_one = pool, has_one = line)]
    pub change: Box<Account<'info, PendingChange>>,
}

/// Permissionless once `now >= eta`.
pub fn handle_execute_change(ctx: Context<ExecuteChange>) -> Result<()> {
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    let change = &mut ctx.accounts.change;
    ensure(!change.executed, BollardError::ChangeAlreadyExecuted)?;
    ensure(now >= change.eta, BollardError::TimelockNotElapsed)?;
    ensure(!line.is_closed_out(), BollardError::InvalidState)?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    match change.kind {
        ChangeKind::RaiseLimit => line.limit = change.value,
        ChangeKind::RestoreFactor => {
            ensure(change.value <= 10_000, BollardError::InvalidParams)?;
            let to = change.value as u16;
            emit!(FactorChanged {
                line: key,
                from: line.avail_factor_bps,
                to,
            });
            line.avail_factor_bps = to;
        }
    }
    change.executed = true;
    emit!(ChangeExecuted {
        change: change.key(),
        line: key,
        kind: change.kind,
        value: change.value,
    });
    Ok(())
}
