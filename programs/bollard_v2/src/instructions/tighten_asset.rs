use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::CollateralAssetSet;
use crate::guard::forbid_durable_nonce;
use crate::math;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct TightenAsset<'info> {
    /// Harbormaster or Risk Council (pool authority).
    pub signer: Signer<'info>,
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub asset: Box<Account<'info, CollateralAsset>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

pub fn emit_asset(asset: &CollateralAsset, key: Pubkey) {
    emit!(CollateralAssetSet {
        pool: asset.pool,
        asset: key,
        mint: asset.mint,
        feed_id: asset.feed_id,
        haircut_bps: asset.haircut_bps,
        max_share_bps: asset.max_share_bps,
        enabled: asset.enabled,
    });
}

/// Immediate, tighten-only asset changes: action 0 raises the haircut to `value`
/// (at most `MAX_HAIRCUT_BPS`), 1 lowers the max share to `value`, 2 disables the
/// asset (`value` ignored; no new posts, existing positions keep their value).
/// After a haircut or max-share change the asset's weight
/// `(10_000 - haircut) x max_share / 10_000` must stay at or above
/// `MIN_ASSET_WEIGHT_BPS` (`AssetWeightBelowFloor`), so none of them can value
/// an asset below 10% of market, let alone at zero. Every action bumps the
/// asset's `version`, which makes every change queued on it before stale.
/// Loosening goes through `queue_change` (LowerHaircut, RaiseMaxShare, EnableAsset).
pub fn handle_tighten_asset(ctx: Context<TightenAsset>, action: u8, value: u16) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let signer = ctx.accounts.signer.key();
    let pool = &ctx.accounts.pool;
    ensure(
        signer == pool.authority || signer == pool.harbormaster,
        BollardError::Unauthorized,
    )?;
    let key = ctx.accounts.asset.key();
    let asset = &mut ctx.accounts.asset;
    match action {
        ASSET_RAISE_HAIRCUT => {
            ensure(value > asset.haircut_bps, BollardError::CannotLoosen)?;
            ensure(value <= MAX_HAIRCUT_BPS, BollardError::InvalidParams)?;
            asset.haircut_bps = value;
        }
        ASSET_LOWER_MAX_SHARE => {
            ensure(value < asset.max_share_bps, BollardError::CannotLoosen)?;
            asset.max_share_bps = value;
        }
        ASSET_DISABLE => {
            ensure(asset.enabled, BollardError::InvalidState)?;
            asset.enabled = false;
        }
        _ => return Err(BollardError::InvalidParams.into()),
    }
    ensure(
        math::weight_ok(asset.haircut_bps, asset.max_share_bps),
        BollardError::AssetWeightBelowFloor,
    )?;
    asset.version = asset.version.wrapping_add(1);
    emit_asset(asset, key);
    Ok(())
}
