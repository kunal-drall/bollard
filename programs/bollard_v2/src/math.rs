//! Checked u128 math shared by every instruction. The TypeScript SDK mirrors
//! these formulas exactly (`poolMath`), so keep the rounding identical:
//! every division floors unless the name says `ceil`.

use crate::constants::{BPS, MIN_ASSET_WEIGHT_BPS, SECONDS_PER_YEAR};
use crate::error::{ensure, BollardError};
use anchor_lang::prelude::*;

fn to_u64(v: u128) -> Result<u64> {
    u64::try_from(v).map_err(|_| BollardError::MathOverflow.into())
}

/// `a * b / c`, floored, in u128. Fails on c == 0 or a u64 overflow.
pub fn mul_div(a: u64, b: u64, c: u64) -> Result<u64> {
    ensure(c != 0, BollardError::MathOverflow)?;
    to_u64((a as u128) * (b as u128) / (c as u128))
}

/// `a * b / c`, rounded up.
pub fn mul_div_ceil(a: u64, b: u64, c: u64) -> Result<u64> {
    ensure(c != 0, BollardError::MathOverflow)?;
    to_u64(((a as u128) * (b as u128)).div_ceil(c as u128))
}

/// `x * bps / 10_000`, floored.
pub fn bps_of(x: u64, bps: u16) -> Result<u64> {
    mul_div(x, bps as u64, BPS)
}

/// `x * bps >= y * 10_000` without division.
pub fn ratio_at_least(x: u64, y: u64, bps: u16) -> bool {
    (x as u128) * (BPS as u128) >= (y as u128) * (bps as u128)
}

/// Simple interest: `principal * rate_bps * dt / (10_000 * 31_536_000)`, floored.
pub fn accrued(principal: u64, rate_bps: u16, dt: i64) -> Result<u64> {
    if principal == 0 || rate_bps == 0 || dt <= 0 {
        return Ok(0);
    }
    let num = (principal as u128)
        .checked_mul(rate_bps as u128)
        .and_then(|v| v.checked_mul(dt as u128))
        .ok_or(BollardError::MathOverflow)?;
    to_u64(num / ((BPS as u128) * (SECONDS_PER_YEAR as u128)))
}

/// Inputs to pool value, all in stable-mint base units.
#[derive(Clone, Copy, Default)]
pub struct PoolBook {
    pub cash: u64,
    pub fees_owed: u64,
    pub pending_payouts: u64,
    pub total_principal_out: u64,
    pub interest_receivable: u64,
    pub recovery_value: u64,
    pub expected_loss: u64,
}

/// `pool_value = cash - fees_owed - pending_payouts + principal_out + interest_receivable
///  + recovery_value - expected_loss`, saturating at zero.
pub fn pool_value(b: &PoolBook) -> u64 {
    let gross = b.cash as u128
        + b.total_principal_out as u128
        + b.interest_receivable as u128
        + b.recovery_value as u128;
    let less = b.fees_owed as u128 + b.pending_payouts as u128 + b.expected_loss as u128;
    let v = gross.saturating_sub(less);
    if v > u64::MAX as u128 {
        u64::MAX
    } else {
        v as u64
    }
}

/// Returns `(senior_value, fender_value)`: Senior is paid first up to its claim.
pub fn split(pool_value: u64, senior_claim: u64) -> (u64, u64) {
    let senior = senior_claim.min(pool_value);
    (senior, pool_value - senior)
}

/// Shares minted for a deposit at NAV. NAV is 1.0 when supply is zero.
///
/// With no shares outstanding, any value left in the tranche (dust, or value
/// that accrued after the last holder left) is minted to the depositor as extra
/// shares, so the tranche restarts at NAV 1.0 and a 1-unit first deposit can
/// never price later deposits off an inflated NAV.
pub fn shares_for_deposit(amount: u64, supply: u64, value: u64) -> Result<u64> {
    if supply == 0 {
        return amount.checked_add(value).ok_or(BollardError::MathOverflow.into());
    }
    ensure(value != 0, BollardError::TrancheWipedOut)?;
    mul_div(amount, supply, value)
}

/// Stable paid for redeeming `shares` at NAV.
pub fn payout_for_redeem(shares: u64, supply: u64, value: u64) -> Result<u64> {
    ensure(shares <= supply, BollardError::InvalidParams)?;
    mul_div(shares, value, supply)
}

/// Fender share check: `fender_value * 10_000 >= pool_value * min_fender_bps`.
pub fn fender_ok(pool_value: u64, senior_claim: u64, min_fender_bps: u16) -> bool {
    let (_, fender) = split(pool_value, senior_claim);
    ratio_at_least(fender, pool_value, min_fender_bps)
}

/// Largest payout `x` that keeps `free - x >= (pool_value - x) * buffer_bps / 10_000`,
/// i.e. `(free * 10_000 - buffer_bps * pool_value) / (10_000 - buffer_bps)`, floored at 0.
/// With nothing lent out the buffer does not apply and all free cash is available.
pub fn liquidity_above_buffer(free: u64, pool_value: u64, buffer_bps: u16, lent: bool) -> u64 {
    if !lent {
        return free;
    }
    let b = buffer_bps as u128;
    if b >= BPS as u128 {
        return 0;
    }
    let num = (free as u128 * BPS as u128).saturating_sub(b * pool_value as u128);
    (num / (BPS as u128 - b)) as u64
}

/// `10^n` in u128 (n <= 38).
fn pow10(n: u32) -> Result<u128> {
    10u128
        .checked_pow(n)
        .ok_or_else(|| BollardError::MathOverflow.into())
}

/// `v * 10^exp`, flooring when `exp < 0`. Underflow beyond 10^-38 is 0.
pub fn scale(v: u128, exp: i32) -> Result<u128> {
    if exp >= 0 {
        v.checked_mul(pow10(exp as u32)?)
            .ok_or_else(|| BollardError::MathOverflow.into())
    } else if exp < -38 {
        Ok(0)
    } else {
        Ok(v / pow10((-exp) as u32)?)
    }
}

/// Market value in stable base units of `amount` (asset base units) at
/// `price * 10^expo` stable per whole asset token.
pub fn market_value(
    amount: u64,
    asset_decimals: u8,
    price: u64,
    expo: i32,
    stable_decimals: u8,
) -> Result<u64> {
    let k = expo + stable_decimals as i32 - asset_decimals as i32;
    to_u64(scale(amount as u128 * price as u128, k)?)
}

/// Par value (1 asset token = 1 stable token) of `amount`, adjusting decimals.
pub fn par_value(amount: u64, asset_decimals: u8, stable_decimals: u8) -> Result<u64> {
    to_u64(scale(
        amount as u128,
        stable_decimals as i32 - asset_decimals as i32,
    )?)
}

/// Haircut value: `value * (10_000 - haircut_bps) / 10_000`.
pub fn after_haircut(value: u64, haircut_bps: u16) -> Result<u64> {
    mul_div(value, BPS - haircut_bps.min(10_000) as u64, BPS)
}

/// True when an asset's weight `(10_000 - haircut_bps) x max_share_bps / 10_000`
/// is at least `MIN_ASSET_WEIGHT_BPS` (compared without division).
pub fn weight_ok(haircut_bps: u16, max_share_bps: u16) -> bool {
    (BPS.saturating_sub(haircut_bps as u64)) * max_share_bps as u64
        >= MIN_ASSET_WEIGHT_BPS as u64 * BPS
}

/// Collateral value of a line: the sum of each asset's haircut value, each one
/// capped at `max_share_bps` of the uncapped total (concentration limit).
pub fn counted_value(values: &[(u64, u16)]) -> Result<u64> {
    let raw: u128 = values.iter().map(|(v, _)| *v as u128).sum();
    let mut total: u128 = 0;
    for (v, max_share) in values {
        let cap = raw * (*max_share as u128) / (BPS as u128);
        total += (*v as u128).min(cap);
    }
    to_u64(total)
}

/// Fender redemption windows: open when `period == 0`, otherwise during the first
/// `length` seconds of every `period` counted from `anchor`.
pub fn window_open(now: i64, anchor: i64, period: i64, length: i64) -> bool {
    if period <= 0 {
        return true;
    }
    (now - anchor).rem_euclid(period) < length
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book(cash: u64, fees: u64, out: u64, recv: u64, loss: u64) -> PoolBook {
        PoolBook {
            cash,
            fees_owed: fees,
            total_principal_out: out,
            interest_receivable: recv,
            expected_loss: loss,
            ..Default::default()
        }
    }

    #[test]
    fn value_and_split() {
        assert_eq!(pool_value(&book(1_000, 10, 500, 20, 100)), 1_410);
        assert_eq!(pool_value(&book(0, 10, 0, 0, 0)), 0);
        let mut b = book(1_000, 10, 500, 20, 100);
        b.pending_payouts = 200;
        b.recovery_value = 50;
        assert_eq!(pool_value(&b), 1_260);
        assert_eq!(split(1_000, 700), (700, 300));
        assert_eq!(split(500, 700), (500, 0));
    }

    #[test]
    fn nav() {
        assert_eq!(shares_for_deposit(100, 0, 0).unwrap(), 100);
        // Residual value with no shares: restart at NAV 1.0.
        assert_eq!(shares_for_deposit(1, 0, 10_000).unwrap(), 10_001);
        assert_eq!(shares_for_deposit(100, 1_000, 2_000).unwrap(), 50);
        assert!(shares_for_deposit(100, 1_000, 0).is_err());
        assert_eq!(payout_for_redeem(50, 1_000, 2_000).unwrap(), 100);
    }

    #[test]
    fn interest() {
        // 1,000,000 USDC at 11% for one year.
        assert_eq!(
            accrued(1_000_000_000_000, 1_100, SECONDS_PER_YEAR as i64).unwrap(),
            110_000_000_000
        );
        assert_eq!(accrued(1_000, 700, 1).unwrap(), 0);
        assert_eq!(accrued(1_000, 700, -5).unwrap(), 0);
    }

    #[test]
    fn subordination() {
        // pool 1000, senior claim 800 -> fender 200 = 20%.
        assert!(fender_ok(1_000, 800, 2_000));
        assert!(!fender_ok(1_000, 801, 2_000));
        assert!(ratio_at_least(350, 1_000, 3_500));
        assert!(!ratio_at_least(349, 1_000, 3_500));
    }

    #[test]
    fn buffer_liquidity() {
        // free 5,000, pool 10,000, buffer 15%: x <= (50,000,000 - 15,000,000) / 8,500 = 4,117.
        let x = liquidity_above_buffer(5_000, 10_000, 1_500, true);
        assert_eq!(x, 4_117);
        assert!(5_000 - x >= bps_of(10_000 - x, 1_500).unwrap());
        assert!(5_000 - (x + 2) < bps_of(10_000 - (x + 2), 1_500).unwrap());
        assert_eq!(liquidity_above_buffer(5_000, 10_000, 1_500, false), 5_000);
        assert_eq!(liquidity_above_buffer(1_000, 10_000, 1_500, true), 0);
    }

    #[test]
    fn prices() {
        // 1 SOL (9 dp) at 150.00000000 (expo -8) into 6 dp USDC.
        assert_eq!(
            market_value(1_000_000_000, 9, 15_000_000_000, -8, 6).unwrap(),
            150_000_000
        );
        assert_eq!(par_value(5_000_000, 6, 6).unwrap(), 5_000_000);
        assert_eq!(par_value(5_000_000_000, 9, 6).unwrap(), 5_000_000);
        assert_eq!(par_value(5, 6, 9).unwrap(), 5_000);
        assert_eq!(after_haircut(1_000, 2_000).unwrap(), 800);
        assert_eq!(after_haircut(1_000, 0).unwrap(), 1_000);
        // SOL 800 (max 60%) + USDC 200 (max 100%): SOL capped at 600.
        assert_eq!(counted_value(&[(800, 6_000), (200, 10_000)]).unwrap(), 800);
        assert_eq!(
            counted_value(&[(800, 10_000), (200, 10_000)]).unwrap(),
            1_000
        );
        assert_eq!(counted_value(&[]).unwrap(), 0);
    }

    #[test]
    fn asset_weight_floor() {
        // 90% haircut at 100% max share: exactly the 10% floor.
        assert!(weight_ok(9_000, 10_000));
        assert!(!weight_ok(9_001, 10_000));
        // 20% haircut: the max share can go down to 1,250 bps (80% x 12.5% = 10%).
        assert!(weight_ok(2_000, 1_250));
        assert!(!weight_ok(2_000, 1_249));
        assert!(!weight_ok(0, 999));
        assert!(!weight_ok(0, 0));
        assert!(weight_ok(0, 10_000));
    }

    #[test]
    fn windows() {
        assert!(window_open(5, 0, 0, 0));
        assert!(window_open(100, 100, 600, 120));
        assert!(window_open(219, 100, 600, 120));
        assert!(!window_open(220, 100, 600, 120));
        assert!(window_open(700, 100, 600, 120));
    }
}
