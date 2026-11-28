use crate::error::BollardError;
use crate::events::LossRebooked;
use crate::math;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct Crank<'info> {
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
}

/// Permissionless risk crank. Applies, in order:
/// 1. Active with a stale attestation -> Frozen(StaleData)
/// 2. Active/Frozen below the call collateral ratio -> Called (deadline = now + cure window)
/// 3. Called past its deadline -> Delinquent, booking `unsecured` as expected loss
pub fn handle_crank(ctx: Context<Crank>) -> Result<()> {
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    if line.state == LineState::Active && now - line.last_attestation > pool.max_attestation_age {
        line.frozen_by = FreezeReason::StaleData;
        line.transition(key, LineState::Frozen, now);
    }

    if (line.state == LineState::Active || line.state == LineState::Frozen)
        && !math::ratio_at_least(line.collateral, line.debt(), line.call_collateral_bps)
    {
        line.call_deadline = now
            .checked_add(pool.cure_window)
            .ok_or(BollardError::MathOverflow)?;
        line.transition(key, LineState::Called, now);
    }

    if line.state == LineState::Called && now > line.call_deadline {
        let loss = line.unsecured();
        line.booked_loss = loss;
        line.delinquent_since = now;
        pool.expected_loss = pool
            .expected_loss
            .checked_add(loss)
            .ok_or(BollardError::MathOverflow)?;
        line.transition(key, LineState::Delinquent, now);
        emit!(LossRebooked {
            line: key,
            booked_loss: loss,
            pool_expected_loss: pool.expected_loss,
        });
    }
    Ok(())
}
