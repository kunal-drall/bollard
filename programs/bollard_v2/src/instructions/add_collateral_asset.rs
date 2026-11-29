use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::CollateralAssetSet;
use crate::guard::forbid_durable_nonce;
use crate::math;
use crate::state::*;
use crate::token::{check_mint_extensions, create_vault};
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenInterface};

#[derive(Accounts)]
pub struct AddCollateralAsset<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = authority,
        space = 8 + CollateralAsset::INIT_SPACE,
        seeds = [COLLATERAL_ASSET_SEED, pool.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub asset: Box<Account<'info, CollateralAsset>>,
    /// CHECK: PDA `["recovery", pool, mint]`, created here as a pool-owned token account
    /// (not created for the pool's own stable mint, whose seizures go to the cash vault).
    #[account(mut, seeds = [RECOVERY_SEED, pool.key().as_ref(), mint.key().as_ref()], bump)]
    pub recovery_vault: UncheckedAccount<'info>,
    /// Token program that owns `mint`.
    pub token_program: Interface<'info, TokenInterface>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Register a collateral asset (authority only). `feed_id` all zeros prices the
/// asset at par (stablecoins); otherwise it is the Pyth feed id.
///
/// `haircut_bps <= MAX_HAIRCUT_BPS`, `0 < max_share_bps <= 10_000`, and the weight
/// `(10_000 - haircut) x max_share / 10_000` at least `MIN_ASSET_WEIGHT_BPS`
/// (`AssetWeightBelowFloor`).
///
/// Only the pool's own stable (at par) is enabled at once. Every other asset is
/// created disabled, so it cannot be posted until a timelocked `EnableAsset`
/// change executes; a par-priced asset other than the stable also needs an
/// executed `AllowPar` change before `EnableAsset` can be queued.
pub fn handle_add_collateral_asset(
    ctx: Context<AddCollateralAsset>,
    feed_id: [u8; 32],
    haircut_bps: u16,
    max_share_bps: u16,
) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let a = &ctx.accounts;
    let mint_info = a.mint.to_account_info();
    let mint = a.mint.key();
    let is_stable = mint == a.pool.stable_mint;
    ensure(
        haircut_bps <= MAX_HAIRCUT_BPS
            && max_share_bps > 0
            && max_share_bps <= 10_000
            && (!is_stable || feed_id == [0u8; 32]),
        BollardError::InvalidParams,
    )?;
    ensure(
        math::weight_ok(haircut_bps, max_share_bps),
        BollardError::AssetWeightBelowFloor,
    )?;
    ensure(
        *mint_info.owner == a.token_program.key(),
        BollardError::WrongMint,
    )?;
    check_mint_extensions(&mint_info)?;

    let pool_key = a.pool.key();
    let recovery_vault = if is_stable {
        a.pool.cash_vault
    } else {
        create_vault(
            &a.authority.to_account_info(),
            &a.recovery_vault,
            &mint_info,
            &a.pool.to_account_info(),
            &a.token_program.to_account_info(),
            &[
                RECOVERY_SEED,
                pool_key.as_ref(),
                mint.as_ref(),
                &[ctx.bumps.recovery_vault],
            ],
        )?;
        a.recovery_vault.key()
    };
    let decimals = a.mint.decimals;
    let token_program = a.token_program.key();
    let asset_key = a.asset.key();
    ctx.accounts.asset.set_inner(CollateralAsset {
        pool: pool_key,
        mint,
        token_program,
        feed_id,
        decimals,
        haircut_bps,
        max_share_bps,
        enabled: is_stable,
        recovery_vault,
        recovery_amount: 0,
        recovery_value: 0,
        recovery_book: 0,
        recovery_haircut_bps: 0,
        par_allowed: is_stable,
        version: 0,
        bump: ctx.bumps.asset,
        recovery_bump: ctx.bumps.recovery_vault,
    });
    let pool = &mut ctx.accounts.pool;
    pool.asset_count = pool
        .asset_count
        .checked_add(1)
        .ok_or(BollardError::MathOverflow)?;
    emit!(CollateralAssetSet {
        pool: pool_key,
        asset: asset_key,
        mint,
        feed_id,
        haircut_bps,
        max_share_bps,
        enabled: is_stable,
    });
    Ok(())
}
