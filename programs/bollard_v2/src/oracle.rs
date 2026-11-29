//! Collateral valuation: Pyth `PriceUpdateV2` parsing (by hand, no Pyth crate)
//! and the per-line valuation every draw, withdrawal and crank runs.
//!
//! `PriceUpdateV2` layout (Anchor account owned by the Pyth receiver
//! `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), with `verification_level = Full`:
//! `[0..8]` discriminator, `[8..40]` write authority, `[40]` verification level
//! (Borsh enum: 0 = Partial{u8}, 1 = Full), then the price message:
//! `[41..73]` feed id, `[73..81]` price i64, `[81..89]` conf u64,
//! `[89..93]` exponent i32, `[93..101]` publish_time i64, then
//! prev_publish_time, ema_price, ema_conf and posted_slot.

use crate::constants::{PRICE_UPDATE_V2_DISC, PYTH_RECEIVER_ID};
use crate::error::{ensure, BollardError};
use crate::math;
use crate::state::{CollateralAsset, Line, Pool};
use anchor_lang::prelude::*;

#[derive(Clone, Copy, Debug)]
pub struct Price {
    pub price: u64,
    pub expo: i32,
}

fn le_i64(d: &[u8], at: usize) -> i64 {
    i64::from_le_bytes(d[at..at + 8].try_into().unwrap())
}

/// Read and check a Pyth price: owner, discriminator, Full verification, feed id,
/// positive price, age within `pool.max_price_age`, confidence within `pool.max_conf_bps`.
/// Any write authority is accepted (the sponsored push feed or a user-posted update).
pub fn read_price(info: &AccountInfo, feed_id: &[u8; 32], pool: &Pool, now: i64) -> Result<Price> {
    ensure(
        *info.owner == PYTH_RECEIVER_ID,
        BollardError::InvalidPriceAccount,
    )?;
    let d = info.try_borrow_data()?;
    ensure(
        d.len() >= 133 && d[..8] == PRICE_UPDATE_V2_DISC && d[40] == 1,
        BollardError::InvalidPriceAccount,
    )?;
    ensure(d[41..73] == feed_id[..], BollardError::WrongPriceFeed)?;
    let price = le_i64(&d, 73);
    let conf = u64::from_le_bytes(d[81..89].try_into().unwrap());
    let expo = i32::from_le_bytes(d[89..93].try_into().unwrap());
    let publish_time = le_i64(&d, 93);
    ensure(price > 0, BollardError::InvalidPriceAccount)?;
    ensure(
        now.saturating_sub(publish_time) <= pool.max_price_age,
        BollardError::StalePrice,
    )?;
    ensure(
        (conf as u128) * 10_000 <= (price as u128) * (pool.max_conf_bps as u128),
        BollardError::PriceConfidenceTooWide,
    )?;
    Ok(Price {
        price: price as u64,
        expo,
    })
}

/// Value of `amount` of `asset` in stable base units after `haircut_bps`.
/// `price` must be `Some` for an oracle-priced asset with a non-zero amount.
pub fn value_at(
    asset: &CollateralAsset,
    amount: u64,
    price: Option<Price>,
    stable_decimals: u8,
    haircut_bps: u16,
) -> Result<u64> {
    if amount == 0 {
        return Ok(0);
    }
    let raw = match price {
        Some(p) => math::market_value(amount, asset.decimals, p.price, p.expo, stable_decimals)?,
        None => {
            ensure(asset.is_par(), BollardError::ValuationIncomplete)?;
            math::par_value(amount, asset.decimals, stable_decimals)?
        }
    };
    math::after_haircut(raw, haircut_bps)
}

/// Haircut value of `amount` of `asset` at its current haircut. A disabled
/// asset keeps its value: disabling only stops new posts, so it cannot be used
/// to push lines into default or to seize collateral at zero.
pub fn asset_value(
    asset: &CollateralAsset,
    amount: u64,
    price: Option<Price>,
    stable_decimals: u8,
) -> Result<u64> {
    value_at(asset, amount, price, stable_decimals, asset.haircut_bps)
}

/// Deserialize a CollateralAsset passed as a raw account and check it belongs to `pool`.
pub fn load_asset(info: &AccountInfo, pool: &Pubkey) -> Result<CollateralAsset> {
    ensure(*info.owner == crate::ID, BollardError::ValuationIncomplete)?;
    let data = info.try_borrow_data()?;
    let asset = CollateralAsset::try_deserialize(&mut &data[..])?;
    ensure(asset.pool == *pool, BollardError::ValuationIncomplete)?;
    Ok(asset)
}

/// Price for an asset when its value needs one (`price_info` present and a non-zero amount).
pub fn price_for(
    asset: &CollateralAsset,
    amount: u64,
    price_info: Option<&AccountInfo>,
    pool: &Pool,
    now: i64,
) -> Result<Option<Price>> {
    match price_info {
        Some(info) if amount > 0 => Ok(Some(read_price(info, &asset.feed_id, pool, now)?)),
        _ => Ok(None),
    }
}

/// Collateral value of `line` from the valuation accounts.
///
/// Valuation accounts, in any order: for each slot of the line, its
/// CollateralAsset, followed by a Pyth `PriceUpdateV2` account when that asset
/// is oracle-priced (enabled or not). Every slot holding collateral must appear
/// exactly once; empty slots may be included or left out.
///
/// Returns `None` when no accounts were passed and the line holds collateral
/// (the caller decides whether that is allowed), `Some(0)` when it holds none.
pub fn value_line(pool: &Pool, line: &Line, accs: &[AccountInfo], now: i64) -> Result<Option<u64>> {
    if accs.is_empty() {
        return Ok(if line.has_collateral() { None } else { Some(0) });
    }
    let mut seen = [false; 4];
    let mut values = [(0u64, 0u16); 4];
    let mut i = 0;
    while i < accs.len() {
        let asset = load_asset(&accs[i], &line.pool)?;
        i += 1;
        let price_info = if asset.needs_price() {
            i += 1;
            Some(accs.get(i - 1).ok_or(BollardError::ValuationIncomplete)?)
        } else {
            None
        };
        let slot = line
            .slot_of(&asset.mint)
            .ok_or(BollardError::ValuationIncomplete)?;
        ensure(!seen[slot], BollardError::ValuationIncomplete)?;
        seen[slot] = true;
        let amount = line.positions[slot].amount;
        let price = price_for(&asset, amount, price_info, pool, now)?;
        values[slot] = (
            asset_value(&asset, amount, price, pool.stable_decimals)?,
            asset.max_share_bps,
        );
    }
    for (s, p) in line.positions.iter().enumerate() {
        ensure(seen[s] || p.amount == 0, BollardError::ValuationIncomplete)?;
    }
    Ok(Some(math::counted_value(&values)?))
}

/// `value_line` that must succeed (draws, withdrawals with debt).
pub fn require_value(pool: &Pool, line: &Line, accs: &[AccountInfo], now: i64) -> Result<u64> {
    value_line(pool, line, accs, now)?.ok_or_else(|| BollardError::ValuationIncomplete.into())
}
