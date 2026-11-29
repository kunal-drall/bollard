use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::RecoveryRecorded;
use crate::guard::forbid_durable_nonce;
use crate::instructions::{mark, recovery_price};
use crate::math;
use crate::oracle::value_at;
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
/// move into the cash vault, the tokens leave the recovery vault, and their
/// pro-rata share of the mark (`released`) and of the book is released. Pool
/// value moves by `proceeds - released`, so a sale below the mark is a loss
/// through the waterfall and one above it a gain.
///
/// The asset is first marked to market (as `mark_recovery` does). Proceeds
/// must then be at least `max(released, value of the sold tokens at the current
/// price and the haircut in force at seizure)` (`ProceedsBelowFloor`), so
/// neither a later tightening nor a disabled asset can let the council sell for less.
///
/// Remaining accounts: the asset's Pyth `PriceUpdateV2` when the asset is
/// oracle-priced (enabled or not).
pub fn handle_record_recovery(
    ctx: Context<RecordRecovery>,
    amount: u64,
    proceeds: u64,
) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let now = now()?;
    let key = ctx.accounts.asset.key();
    ensure(
        amount <= ctx.accounts.asset.recovery_amount,
        BollardError::InsufficientRecovery,
    )?;
    let price = recovery_price(
        &ctx.accounts.pool,
        &ctx.accounts.asset,
        ctx.remaining_accounts,
        now,
    )?;
    let pool = &mut ctx.accounts.pool;
    let asset = &mut ctx.accounts.asset;
    pool.accrue(now)?;
    mark(pool, asset, key, price)?;
    let (released, book_released) = if amount == asset.recovery_amount {
        (asset.recovery_value, asset.recovery_book)
    } else {
        (
            math::mul_div(asset.recovery_value, amount, asset.recovery_amount)?,
            math::mul_div(asset.recovery_book, amount, asset.recovery_amount)?,
        )
    };
    let floor = value_at(
        asset,
        amount,
        price,
        pool.stable_decimals,
        asset.recovery_haircut_bps,
    )?
    .max(released);
    ensure(proceeds >= floor, BollardError::ProceedsBelowFloor)?;
    pool.recovery_value = pool.recovery_value.saturating_sub(released);
    pool.add_cash(proceeds)?;
    asset.recovery_amount -= amount;
    asset.recovery_value -= released;
    asset.recovery_book -= book_released;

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
