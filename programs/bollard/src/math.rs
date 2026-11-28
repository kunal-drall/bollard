//! Checked u128 math shared by every instruction. The TypeScript SDK mirrors
//! these formulas exactly (`poolMath`), so keep the rounding identical:
//! every division floors.

use crate::constants::{BPS, SECONDS_PER_YEAR};
use crate::error::{ensure, BollardError};
use anchor_lang::prelude::*;

/// `a * b / c`, floored, in u128. Fails on c == 0 or a u64 overflow.
pub fn mul_div(a: u64, b: u64, c: u64) -> Result<u64> {
    ensure(c != 0, BollardError::MathOverflow)?;
    let r = (a as u128)
        .checked_mul(b as u128)
        .ok_or(BollardError::MathOverflow)?
        / (c as u128);
    u64::try_from(r).map_err(|_| BollardError::MathOverflow.into())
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
    let r = num / ((BPS as u128) * (SECONDS_PER_YEAR as u128));
    u64::try_from(r).map_err(|_| BollardError::MathOverflow.into())
}

/// `pool_value = cash - fees_owed + principal_out + interest_receivable - expected_loss`,
/// saturating at zero.
pub fn pool_value(
    cash: u64,
    fees_owed: u64,
    total_principal_out: u64,
    interest_receivable: u64,
    expected_loss: u64,
) -> u64 {
    let gross = cash as u128 + total_principal_out as u128 + interest_receivable as u128;
    let less = fees_owed as u128 + expected_loss as u128;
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
pub fn shares_for_deposit(amount: u64, supply: u64, value: u64) -> Result<u64> {
    if supply == 0 {
        return Ok(amount);
    }
    ensure(value != 0, BollardError::TrancheWipedOut)?;
    mul_div(amount, supply, value)
}

/// USDC paid for redeeming `shares` at NAV.
pub fn payout_for_redeem(shares: u64, supply: u64, value: u64) -> Result<u64> {
    ensure(shares <= supply, BollardError::InvalidParams)?;
    mul_div(shares, value, supply)
}

/// Fender share check: `fender_value * 10_000 >= pool_value * min_fender_bps`.
pub fn fender_ok(pool_value: u64, senior_claim: u64, min_fender_bps: u16) -> bool {
    let (_, fender) = split(pool_value, senior_claim);
    ratio_at_least(fender, pool_value, min_fender_bps)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn value_and_split() {
        assert_eq!(pool_value(1_000, 10, 500, 20, 100), 1_410);
        assert_eq!(pool_value(0, 10, 0, 0, 0), 0);
        assert_eq!(split(1_000, 700), (700, 300));
        assert_eq!(split(500, 700), (500, 0));
    }

    #[test]
    fn nav() {
        assert_eq!(shares_for_deposit(100, 0, 0).unwrap(), 100);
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
}
