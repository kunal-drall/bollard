use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::ChangeExecuted;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct CancelChange<'info> {
    pub authority: Signer<'info>,
    #[account(has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub change: Box<Account<'info, PendingChange>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// The council withdraws a queued change before it executes.
pub fn handle_cancel_change(ctx: Context<CancelChange>) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let key = ctx.accounts.change.key();
    let change = &mut ctx.accounts.change;
    ensure(!change.executed, BollardError::ChangeAlreadyExecuted)?;
    ensure(!change.cancelled, BollardError::ChangeCancelled)?;
    change.cancelled = true;
    emit!(ChangeExecuted {
        change: key,
        target: change.target,
        kind: change.kind,
        value: change.value,
        executed: false,
    });
    Ok(())
}
