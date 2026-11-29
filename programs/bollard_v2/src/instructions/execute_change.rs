use crate::error::{ensure, BollardError};
use crate::events::{ChangeExecuted, FactorChanged};
use crate::instructions::{
    asset_field, check_asset_change, emit_asset, line_field, load, pool_field, store,
};
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct ExecuteChange<'info> {
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: `change.target` (the Line or CollateralAsset, writable) for kinds
    /// 0-10; the Pool itself for the Pool kinds 11-16. Checked in the handler.
    #[account(mut, dup)]
    pub target: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool)]
    pub change: Box<Account<'info, PendingChange>>,
}

/// Permissionless once `now >= eta`. Fails with `ChangeStale` if the target
/// field no longer holds the value recorded at queue time (for example a
/// queued LowerHaircut after an emergency tightening, or a role that has
/// already moved), so a stale loosening can never undo a later tightening.
pub fn handle_execute_change(ctx: Context<ExecuteChange>) -> Result<()> {
    let now = now()?;
    let target = ctx.accounts.target.to_account_info();
    let key = target.key();
    let change = &ctx.accounts.change;
    ensure(!change.executed, BollardError::ChangeAlreadyExecuted)?;
    ensure(!change.cancelled, BollardError::ChangeCancelled)?;
    ensure(now >= change.eta, BollardError::TimelockNotElapsed)?;
    let (kind, value, from, from_key, new_key) = (
        change.kind,
        change.value,
        change.from,
        change.from_key,
        change.target,
    );

    if kind.targets_pool() {
        ensure(key == ctx.accounts.pool.key(), BollardError::WrongChangeTarget)?;
        let field = pool_field(&mut ctx.accounts.pool, kind);
        ensure(*field == from_key, BollardError::ChangeStale)?;
        *field = new_key;
    } else {
        ensure(key == new_key, BollardError::WrongChangeTarget)?;
        if kind.targets_asset() {
            let mut asset = load::<CollateralAsset>(&target, BollardError::WrongChangeTarget)?;
            ensure(asset_field(&asset, kind) == from, BollardError::ChangeStale)?;
            check_asset_change(&asset, kind, value)?;
            match kind {
                ChangeKind::LowerHaircut => asset.haircut_bps = value as u16,
                ChangeKind::RaiseMaxShare => asset.max_share_bps = value as u16,
                ChangeKind::EnableAsset => asset.enabled = true,
                _ => asset.par_allowed = true,
            }
            store(&target, &asset)?;
            emit_asset(&asset, key);
        } else {
            let mut line = load::<Line>(&target, BollardError::WrongChangeTarget)?;
            ensure(!line.is_closed_out(), BollardError::InvalidState)?;
            ensure(line_field(&line, kind) == from, BollardError::ChangeStale)?;
            let pool = &mut ctx.accounts.pool;
            pool.accrue(now)?;
            line.accrue(pool, now)?;
            match kind {
                ChangeKind::RaiseLimit => line.limit = value,
                ChangeKind::RestoreFactor => {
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
    }
    let change = &mut ctx.accounts.change;
    change.executed = true;
    emit!(ChangeExecuted {
        change: change.key(),
        target: new_key,
        kind,
        value,
        executed: true,
    });
    Ok(())
}
