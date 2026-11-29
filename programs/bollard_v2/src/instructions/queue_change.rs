use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::ChangeQueued;
use crate::guard::forbid_durable_nonce;
use crate::instructions::load;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct QueueChange<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the Line (kinds 0-6) or CollateralAsset (kinds 7-9) of this pool,
    /// deserialized and checked in the handler.
    pub target: UncheckedAccount<'info>,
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

/// Check that `value` is a valid argument for `kind` on a line.
pub fn check_line_change(line: &Line, kind: ChangeKind, value: u64, now: i64) -> Result<()> {
    let bps = value <= u16::MAX as u64;
    let ok = match kind {
        ChangeKind::RaiseLimit => value > line.limit,
        ChangeKind::RestoreFactor => (MIN_AVAIL_FACTOR_BPS as u64..=10_000).contains(&value),
        ChangeKind::SetMinCollateral => bps && value >= line.call_collateral_bps as u64,
        ChangeKind::SetCallCollateral => value <= line.min_collateral_bps as u64,
        ChangeKind::SetMinEquity => true,
        ChangeKind::SetMaturity => value <= i64::MAX as u64 && value as i64 > now,
        ChangeKind::SetRate => value <= 10_000,
        _ => return Err(BollardError::WrongChangeTarget.into()),
    };
    ensure(ok, BollardError::InvalidParams)
}

/// Check that `value` is a valid argument for `kind` on a collateral asset.
pub fn check_asset_change(asset: &CollateralAsset, kind: ChangeKind, value: u64) -> Result<()> {
    let ok = match kind {
        ChangeKind::LowerHaircut => value < asset.haircut_bps as u64,
        ChangeKind::RaiseMaxShare => value > asset.max_share_bps as u64 && value <= 10_000,
        ChangeKind::EnableAsset => !asset.enabled,
        _ => return Err(BollardError::WrongChangeTarget.into()),
    };
    ensure(ok, BollardError::InvalidParams)
}

/// Every loosening and every covenant edit waits on the public timelock:
/// `eta = now + loosen_timelock`.
pub fn handle_queue_change(ctx: Context<QueueChange>, kind: ChangeKind, value: u64) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let pool_key = ctx.accounts.pool.key();
    let target = ctx.accounts.target.to_account_info();
    if kind.targets_asset() {
        let asset = load::<CollateralAsset>(&target, BollardError::WrongChangeTarget)?;
        ensure(asset.pool == pool_key, BollardError::WrongChangeTarget)?;
        check_asset_change(&asset, kind, value)?;
    } else {
        let line = load::<Line>(&target, BollardError::WrongChangeTarget)?;
        ensure(line.pool == pool_key, BollardError::WrongChangeTarget)?;
        ensure(!line.is_closed_out(), BollardError::InvalidState)?;
        check_line_change(&line, kind, value, now)?;
    }
    let pool = &mut ctx.accounts.pool;
    pool.change_count = pool
        .change_count
        .checked_add(1)
        .ok_or(BollardError::MathOverflow)?;
    let eta = now
        .checked_add(pool.loosen_timelock)
        .ok_or(BollardError::MathOverflow)?;
    ctx.accounts.change.set_inner(PendingChange {
        pool: pool_key,
        target: target.key(),
        kind,
        value,
        proposer: ctx.accounts.authority.key(),
        eta,
        executed: false,
        cancelled: false,
        bump: ctx.bumps.change,
    });
    emit!(ChangeQueued {
        change: ctx.accounts.change.key(),
        target: target.key(),
        kind,
        value,
        eta,
    });
    Ok(())
}
