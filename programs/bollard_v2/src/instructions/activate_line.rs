use crate::error::{ensure, BollardError};
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct ActivateLine<'info> {
    #[account(mut, dup)]
    pub line: Box<Account<'info, Line>>,
}

pub fn handle_activate_line(ctx: Context<ActivateLine>) -> Result<()> {
    let now = now()?;
    let key = ctx.accounts.line.key();
    let line = &mut ctx.accounts.line;
    ensure(
        line.state == LineState::Approved,
        BollardError::InvalidState,
    )?;
    ensure(now >= line.activates_at, BollardError::TimelockNotElapsed)?;
    line.last_accrual = now;
    line.transition(key, LineState::Active, now);
    Ok(())
}
