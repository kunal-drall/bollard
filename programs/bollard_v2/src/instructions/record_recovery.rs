use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::RecoveryRecorded;
use crate::guard::forbid_durable_nonce;
use crate::math;
use crate::oracle::{asset_value, price_for};
use crate::state::*;
use crate::token::{transfer_from_pool, transfer_from_user};
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenInterface};

#[derive(Accounts)]
pub struct RecordRecovery<'info> {
    /// Risk Council: pays the proceeds in and releases the seized tokens.
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool, has_one = mint, has_one = recovery_vault)]
    pub asset: Box<Account<'info, CollateralAsset>>,
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    /// CHECK: the asset's recovery vault (checked by `has_one`).
    #[account(mut)]
    pub recovery_vault: UncheckedAccount<'info>,
    /// CHECK: where the sold tokens go (the buyer's account of `mint`); the token program checks the mint.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    /// CHECK: the pool's stable mint (address checked); passed to `transfer_checked`.
    #[account(address = pool.stable_mint @ BollardError::WrongMint)]
    pub stable_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: the authority's stable account paying the proceeds; the token program checks it.
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    #[account(address = asset.token_program @ BollardError::WrongMint)]
    pub token_program: Interface<'info, TokenInterface>,
    #[account(address = pool.stable_token_program @ BollardError::WrongMint)]
    pub stable_token_program: Interface<'info, TokenInterface>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// Record the sale of `amount` seized tokens for `proceeds` stable: the proceeds
/// move into the cash vault, the tokens leave the recovery vault, and the
/// booked recovery value for them (pro rata) is released. Pool value moves by
/// `proceeds - released`, so a sale below the booked value is a loss through
/// the waterfall and one above it a gain. Proceeds must be at least the
/// tokens' haircut value at the current price (`ProceedsBelowFloor`).
///
/// Remaining accounts: the asset's Pyth `PriceUpdateV2` when the asset is
/// enabled and oracle-priced.
pub fn handle_record_recovery(
    ctx: Context<RecordRecovery>,
    amount: u64,
    proceeds: u64,
) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let now = now()?;
    let a = &ctx.accounts;
    let asset = &a.asset;
    ensure(
        amount <= asset.recovery_amount,
        BollardError::InsufficientRecovery,
    )?;
    let price_info = if asset.needs_price() {
        Some(
            ctx.remaining_accounts
                .first()
                .ok_or(BollardError::ValuationIncomplete)?,
        )
    } else {
        None
    };
    let price = price_for(asset, amount, price_info, &a.pool, now)?;
    let floor = asset_value(asset, amount, price, a.pool.stable_decimals)?;
    ensure(proceeds >= floor, BollardError::ProceedsBelowFloor)?;
    let released = if amount == asset.recovery_amount {
        asset.recovery_value
    } else {
        math::mul_div(asset.recovery_value, amount, asset.recovery_amount)?
    };

    let pool = &mut ctx.accounts.pool;
    pool.accrue(now)?;
    pool.recovery_value = pool.recovery_value.saturating_sub(released);
    let asset = &mut ctx.accounts.asset;
    asset.recovery_amount -= amount;
    asset.recovery_value -= released;

    let a = &ctx.accounts;
    transfer_from_user(
        &a.stable_token_program,
        &a.source,
        &a.stable_mint,
        &a.cash_vault,
        &a.authority.to_account_info(),
        proceeds,
        a.pool.stable_decimals,
    )?;
    transfer_from_pool(
        &a.pool,
        &a.token_program,
        &a.recovery_vault,
        &a.mint.to_account_info(),
        &a.destination,
        amount,
        a.mint.decimals,
    )?;
    emit!(RecoveryRecorded {
        pool: a.pool.key(),
        mint: a.asset.mint,
        amount,
        proceeds,
        released,
    });
    Ok(())
}
