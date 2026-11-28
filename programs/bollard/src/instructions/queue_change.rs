use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::ChangeQueued;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct QueueChange<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    #[account(
        init,
        payer = authority,
        space = 8 + PendingChange::INIT_SPACE,
        seeds = [CHANGE_SEED, pool.key().as_ref(), &pool.change_count.to_le_bytes()],
        bump
    )]
    pub change: Box<Account<'info, PendingChange>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Loosening changes wait on the public timelock: `eta = now + loosen_timelock`.
pub fn handle_queue_change(ctx: Context<QueueChange>, kind: ChangeKind, value: u64) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let line = &ctx.accounts.line;
    ensure(!line.is_closed_out(), BollardError::InvalidState)?;
    match kind {
        ChangeKind::RaiseLimit => ensure(value > line.limit, BollardError::InvalidParams)?,
        ChangeKind::RestoreFactor => ensure(
            value <= 10_000 && value >= MIN_AVAIL_FACTOR_BPS as u64,
            BollardError::InvalidParams,
        )?,
    }
    let pool = &mut ctx.accounts.pool;
    pool.change_count = pool
        .change_count
        .checked_add(1)
        .ok_or(BollardError::MathOverflow)?;
    let eta = now
        .checked_add(pool.loosen_timelock)
        .ok_or(BollardError::MathOverflow)?;
    let line_key = line.key();
    ctx.accounts.change.set_inner(PendingChange {
        pool: pool.key(),
        line: line_key,
        kind,
        value,
        proposer: ctx.accounts.authority.key(),
        eta,
        executed: false,
        bump: ctx.bumps.change,
    });
    emit!(ChangeQueued {
        change: ctx.accounts.change.key(),
        line: line_key,
        kind,
        value,
        eta,
    });
    Ok(())
}
