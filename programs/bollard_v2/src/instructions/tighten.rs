use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::FactorChanged;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct Tighten<'info> {
    /// Harbormaster or Risk Council (pool authority).
    pub signer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// action 0 Freeze, 1 CutFactor(value bps), 2 MarginCall. Never loosens anything.
/// A factor cut bumps the line's `version`, so a RestoreFactor (or any other
/// change) queued on the line before it fails with `ChangeStale`.
pub fn handle_tighten(ctx: Context<Tighten>, action: u8, value: u16) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let signer = ctx.accounts.signer.key();
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    let is_council = signer == pool.authority;
    ensure(
        is_council || signer == pool.harbormaster,
        BollardError::Unauthorized,
    )?;
    ensure(!line.is_closed_out(), BollardError::InvalidState)?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    match action {
        TIGHTEN_FREEZE => {
            ensure(line.state == LineState::Active, BollardError::InvalidState)?;
            line.frozen_by = if is_council {
                FreezeReason::Council
            } else {
                FreezeReason::Harbormaster
            };
            line.transition(key, LineState::Frozen, now);
        }
        TIGHTEN_CUT_FACTOR => {
            ensure(value < line.avail_factor_bps, BollardError::CannotLoosen)?;
            ensure(
                value >= MIN_AVAIL_FACTOR_BPS,
                BollardError::FactorBelowFloor,
            )?;
            emit!(FactorChanged {
                line: key,
                from: line.avail_factor_bps,
                to: value,
            });
            line.avail_factor_bps = value;
            line.version = line.version.wrapping_add(1);
        }
        TIGHTEN_MARGIN_CALL => {
            ensure(
                line.state == LineState::Active || line.state == LineState::Frozen,
                BollardError::InvalidState,
            )?;
            line.call_deadline = now
                .checked_add(pool.cure_window)
                .ok_or(BollardError::MathOverflow)?;
            line.transition(key, LineState::Called, now);
        }
        _ => return Err(BollardError::InvalidParams.into()),
    }
    Ok(())
}
