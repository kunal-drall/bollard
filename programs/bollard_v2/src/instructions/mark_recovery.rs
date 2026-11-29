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

/// Mark seized collateral to market, both ways: `recovery_value` becomes
/// `min(recovery_book, value of the held tokens at the current price and the
/// haircut in force at seizure)`, and the pool's `recovery_value` moves by the
/// same amount. A dip lowers the mark and a recovery raises it again, up to
/// the book; value above the book shows up as a gain only when sold.
pub fn mark(
    pool: &mut Pool,
    asset: &mut CollateralAsset,
    key: Pubkey,
    price: Option<Price>,
) -> Result<()> {
    let marked = value_at(
        asset,
        asset.recovery_amount,
        price,
        pool.stable_decimals,
        asset.recovery_haircut_bps,
    )?
    .min(asset.recovery_book);
    if marked != asset.recovery_value {
        pool.recovery_value = pool
            .recovery_value
            .saturating_sub(asset.recovery_value)
            .checked_add(marked)
            .ok_or(BollardError::MathOverflow)?;
        asset.recovery_value = marked;
        emit!(RecoveryMarked {
            pool: asset.pool,
            asset: key,
            recovery_value: marked,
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
/// asset is oracle-priced. Keepers run it after every price move so seized
/// collateral that lost value stops inflating NAV, and collateral that
/// recovered stops depressing it, before anyone deposits or redeems against it.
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
    mark(pool, &mut ctx.accounts.asset, key, price)
}
