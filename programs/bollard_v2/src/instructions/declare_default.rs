use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::{CollateralSeized, LineDefaulted};
use crate::guard::forbid_durable_nonce;
use crate::instructions::{load, next_account, store};
use crate::math;
use crate::oracle::{asset_value, price_for};
use crate::state::*;
use crate::token::transfer_from_pool;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct DeclareDefault<'info> {
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// Delinquent -> Defaulted. Collateral is seized in slot order until its booked
/// value covers the debt; anything left stays in the line's vaults for the
/// borrower. Seized stable (the pool's own mint) goes straight to the cash vault
/// at face value; other assets go to the asset's recovery vault, booked at
/// haircut value in `pool.recovery_value` until `record_recovery` sells them.
/// Every asset is valued from its oracle (or par) at its current haircut, which
/// is never 100% and still applies to a disabled asset, so collateral is never
/// seized at a booked value of zero; only what covers the debt is taken.
/// Principal and interest are written off and the booked loss released, so the
/// net loss lands on Fender first through the value formulas.
///
/// Remaining accounts, one group per slot holding collateral, in slot order:
/// `[asset (w), price (only if the asset is oracle-priced), mint,
///   line vault ["collateral", line, mint] (w), asset.recovery_vault (w), token program]`.
pub fn handle_declare_default<'info>(ctx: Context<'info, DeclareDefault<'info>>) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool_key = ctx.accounts.pool.key();
    let accs = ctx.remaining_accounts;
    {
        let pool = &mut ctx.accounts.pool;
        let line = &mut ctx.accounts.line;
        ensure(
            line.state == LineState::Delinquent,
            BollardError::InvalidState,
        )?;
        pool.accrue(now)?;
        line.accrue(pool, now)?;
    }

    let mut owed = ctx.accounts.line.debt();
    let mut booked_total = 0u64;
    let mut i = 0usize;
    for s in 0..MAX_POSITIONS as usize {
        let pos = ctx.accounts.line.positions[s];
        if pos.amount == 0 {
            continue;
        }
        let asset_info = next_account(accs, &mut i)?;
        let mut asset = load::<CollateralAsset>(asset_info, BollardError::ValuationIncomplete)?;
        ensure(
            asset.pool == pool_key && asset.mint == pos.mint,
            BollardError::ValuationIncomplete,
        )?;
        let price_info = if asset.needs_price() {
            Some(next_account(accs, &mut i)?)
        } else {
            None
        };
        let mint = next_account(accs, &mut i)?;
        let vault = next_account(accs, &mut i)?;
        let dest = next_account(accs, &mut i)?;
        let token_program = next_account(accs, &mut i)?;
        let vault_key = Pubkey::create_program_address(
            &[
                COLLATERAL_SEED,
                key.as_ref(),
                pos.mint.as_ref(),
                &[pos.vault_bump],
            ],
            &crate::ID,
        )
        .map_err(|_| BollardError::ValuationIncomplete)?;
        ensure(
            *mint.key == asset.mint
                && *vault.key == vault_key
                && *dest.key == asset.recovery_vault
                && *token_program.key == asset.token_program,
            BollardError::ValuationIncomplete,
        )?;
        if owed == 0 {
            continue;
        }

        let pool = &ctx.accounts.pool;
        let is_cash = asset.mint == pool.stable_mint;
        let (seize, booked, haircut) = if is_cash {
            let face = pos.amount.min(owed);
            (face, face, 0)
        } else {
            let price = price_for(&asset, pos.amount, price_info, pool, now)?;
            let v = asset_value(&asset, pos.amount, price, pool.stable_decimals)?;
            if v <= owed {
                (pos.amount, v, asset.haircut_bps)
            } else {
                (
                    math::mul_div_ceil(pos.amount, owed, v)?.min(pos.amount),
                    owed,
                    asset.haircut_bps,
                )
            }
        };
        owed -= booked;
        booked_total += booked;

        transfer_from_pool(
            pool,
            token_program,
            vault,
            mint,
            dest,
            seize,
            asset.decimals,
        )?;
        if is_cash {
            ctx.accounts.pool.add_cash(seize)?;
        } else {
            // Sale floors and marks use the haircut in force at seizure (the
            // most lenient one when seizures are pooled), never a later one.
            asset.recovery_haircut_bps = if asset.recovery_amount == 0 {
                haircut
            } else {
                asset.recovery_haircut_bps.min(haircut)
            };
            asset.recovery_amount = asset
                .recovery_amount
                .checked_add(seize)
                .ok_or(BollardError::MathOverflow)?;
            asset.recovery_value = asset
                .recovery_value
                .checked_add(booked)
                .ok_or(BollardError::MathOverflow)?;
            asset.recovery_book = asset
                .recovery_book
                .checked_add(booked)
                .ok_or(BollardError::MathOverflow)?;
            store(asset_info, &asset)?;
            let pool = &mut ctx.accounts.pool;
            pool.recovery_value = pool
                .recovery_value
                .checked_add(booked)
                .ok_or(BollardError::MathOverflow)?;
        }
        ctx.accounts.line.positions[s].amount -= seize;
        emit!(CollateralSeized {
            line: key,
            mint: asset.mint,
            amount: seize,
            booked,
        });
    }

    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    let principal = line.principal;
    let interest = line.interest_owed;
    let released = line.booked_loss;
    pool.total_principal_out = pool.total_principal_out.saturating_sub(principal);
    pool.interest_receivable = pool.interest_receivable.saturating_sub(interest);
    pool.expected_loss = pool.expected_loss.saturating_sub(released);
    line.principal = 0;
    line.interest_owed = 0;
    line.booked_loss = 0;
    line.transition(key, LineState::Defaulted, now);
    emit!(LineDefaulted {
        line: key,
        collateral_seized: booked_total,
        principal_written_off: principal,
        interest_written_off: interest,
        booked_loss_released: released,
    });
    Ok(())
}
