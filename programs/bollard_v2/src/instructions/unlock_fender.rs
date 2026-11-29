use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::FenderUnlocked;
use crate::instructions::create_ata_idempotent;
use crate::state::*;
use crate::token::{ensure_thawed, transfer_from_pool};
use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::TokenInterface;

#[derive(Accounts)]
pub struct UnlockFender<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: address checked against the pool.
    #[account(address = pool.fender_mint)]
    pub fender_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.fender_escrow)]
    pub fender_escrow: UncheckedAccount<'info>,
    #[account(
        mut, dup,
        close = owner,
        has_one = pool,
        has_one = owner @ BollardError::Unauthorized,
        seeds = [FENDER_LOCK_SEED, pool.key().as_ref(), owner.key().as_ref()],
        bump = fender_lock.bump
    )]
    pub fender_lock: Box<Account<'info, FenderLock>>,
    /// CHECK: the owner's Fender associated token account (under the Fender token
    /// program), created if needed. A gated Fender account must be thawed first.
    #[account(mut)]
    pub owner_shares: UncheckedAccount<'info>,
    /// The Fender mint's token program (`pool.fender_token_program`).
    #[account(address = pool.fender_token_program @ BollardError::WrongMint)]
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// After the lockup, move every locked Fender share to the owner's ATA and close the lock.
pub fn handle_unlock_fender(ctx: Context<UnlockFender>) -> Result<()> {
    let a = &ctx.accounts;
    ensure(
        now()? >= a.fender_lock.unlock_at,
        BollardError::FenderLocked,
    )?;
    let owner = a.owner.to_account_info();
    create_ata_idempotent(
        &owner,
        &a.owner_shares,
        &owner,
        &a.fender_mint,
        &a.system_program,
        &a.token_program,
    )?;
    ensure_thawed(&a.owner_shares)?;
    let shares = a.fender_lock.locked_shares;
    transfer_from_pool(
        &a.pool,
        &a.token_program,
        &a.fender_escrow,
        &a.fender_mint,
        &a.owner_shares,
        shares,
        a.pool.stable_decimals,
    )?;
    emit!(FenderUnlocked {
        pool: a.pool.key(),
        owner: owner.key(),
        shares,
    });
    Ok(())
}
