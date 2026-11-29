use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::CollateralPosted;
use crate::oracle::value_line;
use crate::state::*;
use crate::token::{create_vault, transfer_from_user};
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenInterface};

#[derive(Accounts)]
pub struct PostCollateral<'info> {
    /// Pays for the vault the first time this asset is posted to the line.
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    #[account(has_one = pool, has_one = mint)]
    pub asset: Box<Account<'info, CollateralAsset>>,
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    /// CHECK: PDA `["collateral", line, mint]`; created here as a pool-owned token account
    /// the first time the asset is posted.
    #[account(mut, seeds = [COLLATERAL_SEED, line.key().as_ref(), mint.key().as_ref()], bump)]
    pub collateral_vault: UncheckedAccount<'info>,
    /// CHECK: the token program enforces the signer's authority and the mint.
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    #[account(address = asset.token_program @ BollardError::WrongMint)]
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

/// Anyone can top up an asset the line already holds; only the borrower can
/// add a new asset (a new slot), so strangers cannot fill the line's slots with
/// dust. Remaining accounts (optional): the line's
/// valuation accounts (see `oracle::value_line`, describing the slots after this
/// post). With them, a margin call is cured and a delinquent line's booked loss
/// shrinks right away; without them only a zero debt cures.
pub fn handle_post_collateral(ctx: Context<PostCollateral>, amount: u64) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    ensure(ctx.accounts.asset.enabled, BollardError::AssetDisabled)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let mint = ctx.accounts.mint.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    ensure(!line.is_closed_out(), BollardError::InvalidState)?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    let slot = match line.slot_of(&mint) {
        Some(s) => s,
        None => {
            ensure(
                ctx.accounts.payer.key() == line.borrower,
                BollardError::Unauthorized,
            )?;
            let s = line
                .slot_of(&Pubkey::default())
                .ok_or(BollardError::TooManyPositions)?;
            line.positions[s] = Position {
                mint,
                amount: 0,
                vault_bump: ctx.bumps.collateral_vault,
            };
            s
        }
    };
    let pos = &mut line.positions[slot];
    pos.amount = pos
        .amount
        .checked_add(amount)
        .ok_or(BollardError::MathOverflow)?;
    let position = pos.amount;
    let value = value_line(pool, line, ctx.remaining_accounts, now)?;
    if let Some(v) = value {
        line.set_value(v, now);
    }
    line.after_payment(key, pool, now, value)?;

    let a = &ctx.accounts;
    let mint_info = a.mint.to_account_info();
    if a.collateral_vault.data_is_empty() {
        create_vault(
            &a.payer.to_account_info(),
            &a.collateral_vault,
            &mint_info,
            &a.pool.to_account_info(),
            &a.token_program,
            &[
                COLLATERAL_SEED,
                key.as_ref(),
                mint.as_ref(),
                &[ctx.bumps.collateral_vault],
            ],
        )?;
    }
    transfer_from_user(
        &a.token_program,
        &a.source,
        &mint_info,
        &a.collateral_vault,
        &a.payer.to_account_info(),
        amount,
        a.mint.decimals,
    )?;
    emit!(CollateralPosted {
        line: key,
        mint,
        amount,
        position,
    });
    Ok(())
}
