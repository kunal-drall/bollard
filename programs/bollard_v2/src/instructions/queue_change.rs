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
    /// CHECK: the Line (kinds 0-6) or CollateralAsset (kinds 7-10) of this pool,
    /// deserialized and checked in the handler; for the Pool kinds (11-16), the
    /// new key itself (any address; the system program id = none).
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

/// The line field a kind changes, as recorded in `PendingChange.from`.
pub fn line_field(line: &Line, kind: ChangeKind) -> u64 {
    match kind {
        ChangeKind::RaiseLimit => line.limit,
        ChangeKind::RestoreFactor => line.avail_factor_bps as u64,
        ChangeKind::SetMinCollateral => line.min_collateral_bps as u64,
        ChangeKind::SetCallCollateral => line.call_collateral_bps as u64,
        ChangeKind::SetMinEquity => line.min_equity,
        ChangeKind::SetMaturity => line.maturity as u64,
        _ => line.rate_bps as u64,
    }
}

/// The asset field a kind changes (flags as 0/1).
pub fn asset_field(asset: &CollateralAsset, kind: ChangeKind) -> u64 {
    match kind {
        ChangeKind::LowerHaircut => asset.haircut_bps as u64,
        ChangeKind::RaiseMaxShare => asset.max_share_bps as u64,
        ChangeKind::EnableAsset => asset.enabled as u64,
        _ => asset.par_allowed as u64,
    }
}

/// The pool key a Pool kind replaces.
pub fn pool_field(pool: &mut Pool, kind: ChangeKind) -> &mut Pubkey {
    match kind {
        ChangeKind::TransferAuthority => &mut pool.authority,
        ChangeKind::SetGuardian => &mut pool.guardian,
        ChangeKind::SetHarbormaster => &mut pool.harbormaster,
        ChangeKind::SetCredential => &mut pool.credential,
        ChangeKind::SetLenderSchema => &mut pool.lender_schema,
        _ => &mut pool.professional_schema,
    }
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

/// Check that `kind` (with `value`) can apply to a collateral asset now.
/// EnableAsset on a par-priced mint other than the stable needs `par_allowed`.
pub fn check_asset_change(asset: &CollateralAsset, kind: ChangeKind, value: u64) -> Result<()> {
    if kind == ChangeKind::EnableAsset {
        ensure(
            !asset.is_par() || asset.par_allowed,
            BollardError::ParNotAllowed,
        )?;
    }
    let ok = match kind {
        ChangeKind::LowerHaircut => value < asset.haircut_bps as u64,
        ChangeKind::RaiseMaxShare => value > asset.max_share_bps as u64 && value <= 10_000,
        ChangeKind::EnableAsset => !asset.enabled,
        ChangeKind::AllowPar => asset.is_par() && !asset.par_allowed,
        _ => return Err(BollardError::WrongChangeTarget.into()),
    };
    ensure(ok, BollardError::InvalidParams)
}

/// Every loosening, covenant edit, asset listing and role or credential change
/// waits on the public timelock: `eta = now + loosen_timelock`. The target's
/// current field value (`from`/`from_key`) and `version` are stored, so a
/// change whose target has moved since cannot execute (`ChangeStale`).
pub fn handle_queue_change(ctx: Context<QueueChange>, kind: ChangeKind, value: u64) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let pool_key = ctx.accounts.pool.key();
    let target = ctx.accounts.target.to_account_info();
    let mut from = 0;
    let mut from_key = Pubkey::default();
    let version;
    if kind.targets_pool() {
        version = ctx.accounts.pool.version;
        from_key = *pool_field(&mut ctx.accounts.pool, kind);
        // The new key must differ from the current one and can never be the
        // pool PDA; the authority can never be cleared.
        ensure(
            *target.key != from_key
                && *target.key != pool_key
                && (kind != ChangeKind::TransferAuthority || *target.key != Pubkey::default()),
            BollardError::InvalidParams,
        )?;
    } else if kind.targets_asset() {
        let asset = load::<CollateralAsset>(&target, BollardError::WrongChangeTarget)?;
        ensure(asset.pool == pool_key, BollardError::WrongChangeTarget)?;
        check_asset_change(&asset, kind, value)?;
        from = asset_field(&asset, kind);
        version = asset.version;
    } else {
        let line = load::<Line>(&target, BollardError::WrongChangeTarget)?;
        ensure(line.pool == pool_key, BollardError::WrongChangeTarget)?;
        ensure(!line.is_closed_out(), BollardError::InvalidState)?;
        check_line_change(&line, kind, value, now)?;
        from = line_field(&line, kind);
        version = line.version;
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
        from,
        from_key,
        version,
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
