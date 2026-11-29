use crate::error::BollardError;
use crate::events::LossRebooked;
use crate::math;
use crate::oracle::value_line;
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
/// 2. Called and back at or above the minimum ratio -> cured (Active, or Frozen if a freeze stands)
/// 3. Active/Frozen below the call collateral ratio -> Called (deadline = now + cure window)
/// 4. Called past its deadline -> Delinquent
/// 5. Delinquent -> booked loss set to `debt - collateral value` (re-booked on every valued crank)
///
/// Remaining accounts: the line's valuation accounts. Without them only step 1
/// runs (unless the line has no debt), so a stale oracle never blocks the stale-data freeze.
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

    let valued = value_line(pool, line, ctx.remaining_accounts, now)?;
    if let Some(v) = valued {
        line.set_value(v, now);
    }
    let debt = line.debt();
    let value = match valued {
        Some(v) => v,
        None if debt == 0 => 0,
        None => return Ok(()),
    };

    if line.state == LineState::Called {
        line.after_payment(key, pool, now, Some(value))?;
    }

    if (line.state == LineState::Active || line.state == LineState::Frozen)
        && !math::ratio_at_least(value, debt, line.call_collateral_bps)
    {
        line.call_deadline = now
            .checked_add(pool.cure_window)
            .ok_or(BollardError::MathOverflow)?;
        line.transition(key, LineState::Called, now);
    }

    if line.state == LineState::Called && now > line.call_deadline {
        line.delinquent_since = now;
        line.transition(key, LineState::Delinquent, now);
    }

    // A delinquent line's booked loss follows the latest valuation, up or down.
    if line.state == LineState::Delinquent {
        let loss = debt.saturating_sub(value);
        if loss != line.booked_loss {
            pool.expected_loss = pool
                .expected_loss
                .checked_sub(line.booked_loss)
                .and_then(|v| v.checked_add(loss))
                .ok_or(BollardError::MathOverflow)?;
            line.booked_loss = loss;
            emit!(LossRebooked {
                line: key,
                booked_loss: loss,
                pool_expected_loss: pool.expected_loss,
            });
        }
    }
    Ok(())
}
