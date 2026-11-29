use crate::error::{ensure, BollardError};
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct CloseLine<'info> {
    /// The borrower or the Risk Council.
    pub signer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
}

/// Any state -> Closed once the line owes nothing and holds no collateral
/// (an Approved line never drawn, a repaid line, or a Defaulted line emptied).
pub fn handle_close_line(ctx: Context<CloseLine>) -> Result<()> {
    let now = now()?;
    let signer = ctx.accounts.signer.key();
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    ensure(
        signer == line.borrower || signer == pool.authority,
        BollardError::Unauthorized,
    )?;
    ensure(line.state != LineState::Closed, BollardError::InvalidState)?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;
    ensure(
        line.debt() == 0 && line.booked_loss == 0 && !line.has_collateral(),
        BollardError::LineNotEmpty,
    )?;
    line.call_deadline = 0;
    line.set_value(0, now);
    line.transition(key, LineState::Closed, now);
    Ok(())
}
