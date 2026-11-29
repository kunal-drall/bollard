use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::EpochProcessed;
use crate::instructions::store;
use crate::math;
use crate::state::*;
use crate::token::{burn_from_pool, create_pda_account, mint_supply, token_amount};
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct ProcessEpoch<'info> {
    /// Pays for the Epoch account (only created when shares were queued).
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's cash vault (address checked); balance read by `token_amount`.
    #[account(address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.senior_mint)]
    pub senior_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.senior_escrow)]
    pub senior_escrow: UncheckedAccount<'info>,
    /// CHECK: PDA `["epoch", pool, pool.epoch_id]`, created here when shares are queued.
    #[account(mut, seeds = [EPOCH_SEED, pool.key().as_ref(), &pool.epoch_id.to_le_bytes()], bump)]
    pub epoch: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Permissionless once the open epoch has ended. Fills every queued Senior
/// request pro rata from free cash above the buffer, at this epoch's NAV; the
/// unfilled part stays queued for the next epoch. Filled shares are burned and
/// their payout is set aside in the cash vault (`pending_payouts`) for `claim_redeem`.
pub fn handle_process_epoch(ctx: Context<ProcessEpoch>) -> Result<()> {
    let now = now()?;
    let a = &ctx.accounts;
    ensure(now >= a.pool.epoch_ends_at, BollardError::EpochNotEnded)?;
    let cash = token_amount(&a.cash_vault)?;
    let supply = mint_supply(&a.senior_mint)?;
    let id = a.pool.epoch_id;
    let pool_key = a.pool.key();

    let pool = &mut ctx.accounts.pool;
    pool.accrue(now)?;
    let requested = pool.queued_shares;
    if requested > 0 {
        let (senior_value, _) = math::split(pool.value(cash), pool.senior_claim);
        let room = pool.liquidity(cash);
        let filled = if senior_value == 0 {
            0
        } else {
            requested.min(math::mul_div(room, supply, senior_value)?)
        };
        let payout = math::mul_div(filled, senior_value, supply)?;
        let claim_cut = math::mul_div(pool.senior_claim, filled, supply)?;
        pool.senior_claim -= claim_cut;
        pool.queued_shares -= filled;
        pool.pending_payouts = pool
            .pending_payouts
            .checked_add(payout)
            .ok_or(BollardError::MathOverflow)?;

        let a = &ctx.accounts;
        burn_from_pool(&a.pool, &a.senior_mint, &a.senior_escrow, filled)?;
        let info = a.epoch.to_account_info();
        create_pda_account(
            &a.payer.to_account_info(),
            &info,
            8 + Epoch::INIT_SPACE as u64,
            &crate::ID,
            &[
                EPOCH_SEED,
                pool_key.as_ref(),
                &id.to_le_bytes(),
                &[ctx.bumps.epoch],
            ],
        )?;
        store(
            &info,
            &Epoch {
                pool: pool_key,
                id,
                requested_shares: requested,
                filled_shares: filled,
                payout,
                senior_value,
                senior_supply: supply,
                processed_at: now,
                bump: ctx.bumps.epoch,
            },
        )?;
        emit!(EpochProcessed {
            pool: pool_key,
            epoch: id,
            requested_shares: requested,
            filled_shares: filled,
            payout,
            senior_value,
            senior_supply: supply,
        });
    }
    let pool = &mut ctx.accounts.pool;
    pool.epoch_id = id.checked_add(1).ok_or(BollardError::MathOverflow)?;
    pool.epoch_ends_at = now
        .checked_add(pool.epoch_length)
        .ok_or(BollardError::MathOverflow)?;
    Ok(())
}
