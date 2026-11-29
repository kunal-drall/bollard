use crate::error::{ensure, BollardError};
use crate::events::{ChangeExecuted, FactorChanged};
use crate::instructions::{emit_asset, load, store};
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct ExecuteChange<'info> {
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: must be `change.target`; deserialized as a Line or CollateralAsset by kind.
    #[account(mut)]
    pub target: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool, has_one = target @ BollardError::WrongChangeTarget)]
    pub change: Box<Account<'info, PendingChange>>,
}

/// Permissionless once `now >= eta`.
pub fn handle_execute_change(ctx: Context<ExecuteChange>) -> Result<()> {
    let now = now()?;
    let target = ctx.accounts.target.to_account_info();
    let key = target.key();
    let change = &ctx.accounts.change;
    ensure(!change.executed, BollardError::ChangeAlreadyExecuted)?;
    ensure(!change.cancelled, BollardError::ChangeCancelled)?;
    ensure(now >= change.eta, BollardError::TimelockNotElapsed)?;
    let (kind, value) = (change.kind, change.value);

    if kind.targets_asset() {
        let mut asset = load::<CollateralAsset>(&target, BollardError::WrongChangeTarget)?;
        match kind {
            ChangeKind::LowerHaircut => asset.haircut_bps = value as u16,
            ChangeKind::RaiseMaxShare => asset.max_share_bps = value as u16,
            _ => asset.enabled = true,
        }
        store(&target, &asset)?;
        emit_asset(&asset, key);
    } else {
        let mut line = load::<Line>(&target, BollardError::WrongChangeTarget)?;
        ensure(!line.is_closed_out(), BollardError::InvalidState)?;
        let pool = &mut ctx.accounts.pool;
        pool.accrue(now)?;
        line.accrue(pool, now)?;
        match kind {
            ChangeKind::RaiseLimit => line.limit = value,
            ChangeKind::RestoreFactor => {
                ensure(value <= 10_000, BollardError::InvalidParams)?;
                let to = value as u16;
                emit!(FactorChanged {
                    line: key,
                    from: line.avail_factor_bps,
                    to,
                });
                line.avail_factor_bps = to;
            }
            // The ratio pair is re-checked here: the other side may have moved since queueing.
            ChangeKind::SetMinCollateral => {
                ensure(
                    value as u16 >= line.call_collateral_bps,
                    BollardError::InvalidParams,
                )?;
                line.min_collateral_bps = value as u16;
            }
            ChangeKind::SetCallCollateral => {
                ensure(
                    value as u16 <= line.min_collateral_bps,
                    BollardError::InvalidParams,
                )?;
                line.call_collateral_bps = value as u16;
            }
            ChangeKind::SetMinEquity => line.min_equity = value,
            ChangeKind::SetMaturity => line.maturity = value as i64,
            _ => line.rate_bps = value as u16,
        }
        store(&target, &line)?;
    }
    let change = &mut ctx.accounts.change;
    change.executed = true;
    emit!(ChangeExecuted {
        change: change.key(),
        target: key,
        kind,
        value,
        executed: true,
    });
    Ok(())
}
