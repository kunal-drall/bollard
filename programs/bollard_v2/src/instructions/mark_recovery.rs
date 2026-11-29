use crate::error::BollardError;
use crate::events::RecoveryMarked;
use crate::oracle::{price_for, value_at, Price};
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct MarkRecovery<'info> {
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub asset: Box<Account<'info, CollateralAsset>>,
}

/// Mark seized collateral down to its value now: `recovery_value` becomes
/// `min(book, value of the held tokens at the current price and the haircut in
/// force at seizure)`, and the pool's `recovery_value` drops by the same amount.
/// It never marks up (a recovery above book shows up as a gain when sold).
pub fn mark_down(
    pool: &mut Pool,
    asset: &mut CollateralAsset,
    key: Pubkey,
    price: Option<Price>,
) -> Result<()> {
    let now_value = value_at(
        asset,
        asset.recovery_amount,
        price,
        pool.stable_decimals,
        asset.recovery_haircut_bps,
    )?;
    if now_value < asset.recovery_value {
        let cut = asset.recovery_value - now_value;
        asset.recovery_value = now_value;
        pool.recovery_value = pool.recovery_value.saturating_sub(cut);
        emit!(RecoveryMarked {
            pool: asset.pool,
            asset: key,
            recovery_value: now_value,
            pool_recovery_value: pool.recovery_value,
        });
    }
    Ok(())
}

/// Price of an asset's seized tokens: the first remaining account, a Pyth
/// `PriceUpdateV2`, when the asset is oracle-priced and tokens are held.
pub fn recovery_price(
    pool: &Pool,
    asset: &CollateralAsset,
    accs: &[AccountInfo],
    now: i64,
) -> Result<Option<Price>> {
    let info = if asset.needs_price() {
        Some(accs.first().ok_or(BollardError::ValuationIncomplete)?)
    } else {
        None
    };
    price_for(asset, asset.recovery_amount, info, pool, now)
}

/// Permissionless. Remaining accounts: the asset's Pyth `PriceUpdateV2` when the
/// asset is oracle-priced. Keepers run it so seized collateral that lost value
/// stops inflating NAV before anyone can redeem or deposit against it.
pub fn handle_mark_recovery(ctx: Context<MarkRecovery>) -> Result<()> {
    let now = now()?;
    let key = ctx.accounts.asset.key();
    let price = recovery_price(
        &ctx.accounts.pool,
        &ctx.accounts.asset,
        ctx.remaining_accounts,
        now,
    )?;
    let pool = &mut ctx.accounts.pool;
    pool.accrue(now)?;
    mark_down(pool, &mut ctx.accounts.asset, key, price)
}
