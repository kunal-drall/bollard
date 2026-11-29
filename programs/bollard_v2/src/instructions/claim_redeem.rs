use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::RedeemClaimed;
use crate::instructions::load;
use crate::math;
use crate::state::*;
use crate::token::transfer_from_pool;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenInterface;

#[derive(Accounts)]
pub struct ClaimRedeem<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's stable mint (address checked); passed to `transfer_checked`.
    #[account(address = pool.stable_mint @ BollardError::WrongMint)]
    pub stable_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: stable destination; the token program rejects a mint mismatch.
    #[account(mut)]
    pub owner_stable: UncheckedAccount<'info>,
    #[account(
        mut, dup,
        has_one = pool,
        has_one = owner @ BollardError::Unauthorized,
        seeds = [REDEEM_SEED, pool.key().as_ref(), owner.key().as_ref()],
        bump = request.bump
    )]
    pub request: Box<Account<'info, RedeemRequest>>,
    /// The epoch `request.epoch` when it has been processed (optional: pass none to
    /// only pay out what is already settled). Later epochs go in remaining accounts.
    pub epoch: Option<Box<Account<'info, Epoch>>>,
    #[account(address = pool.stable_token_program @ BollardError::WrongMint)]
    pub stable_token_program: Interface<'info, TokenInterface>,
}

/// Apply one processed epoch to a request: `shares * filled / requested` is
/// filled (paid pro rata from the epoch's payout), the rest rolls on.
fn settle(req: &mut RedeemRequest, e: &Epoch, pool: &Pubkey) -> Result<u64> {
    ensure(
        e.pool == *pool && e.id == req.epoch,
        BollardError::InvalidEpoch,
    )?;
    let r = req.shares;
    let filled = math::mul_div(r, e.filled_shares, e.requested_shares)?;
    let left = math::mul_div(r, e.requested_shares - e.filled_shares, e.requested_shares)?;
    if filled > 0 {
        let pay = math::mul_div(filled, e.payout, e.filled_shares)?;
        req.claimable = req
            .claimable
            .checked_add(pay)
            .ok_or(BollardError::MathOverflow)?;
    }
    req.shares = left;
    req.cancellable = 0;
    req.epoch += 1;
    Ok(filled)
}

/// Settle the request against processed epochs and pay what was filled.
/// `min_payout`: the least stable the owner accepts (`SlippageExceeded`).
///
/// Epochs: `epoch` (optional) is `["epoch", pool, request.epoch]`; remaining
/// accounts continue with `request.epoch + 1, + 2, ...` in order, as many as
/// have been processed (a long backlog can be settled over several calls).
/// Each epoch fills `shares * filled / requested` of the request (floored) and
/// the rest rolls into the next epoch. When nothing is left the request account is closed.
pub fn handle_claim_redeem(ctx: Context<ClaimRedeem>, min_payout: u64) -> Result<()> {
    let epoch_id = ctx.accounts.pool.epoch_id;
    let pool_key = ctx.accounts.pool.key();
    let first = ctx.accounts.epoch.as_ref().map(|e| (***e).clone());
    let req = &mut ctx.accounts.request;
    let mut filled_total = 0u64;
    let mut settled = false;
    let mut rest = ctx.remaining_accounts.iter();
    let mut next = first;
    loop {
        if req.shares == 0 || req.epoch >= epoch_id {
            break;
        }
        let e = match next.take() {
            Some(e) => e,
            None => match rest.next() {
                Some(info) => load::<Epoch>(info, BollardError::InvalidEpoch)?,
                None => break,
            },
        };
        filled_total += settle(req, &e, &pool_key)?;
        settled = true;
    }
    if req.shares == 0 {
        req.epoch = epoch_id;
    }
    let amount = req.claimable;
    ensure(
        settled || amount > 0 || req.shares == 0,
        BollardError::NothingToClaim,
    )?;
    ensure(amount >= min_payout, BollardError::SlippageExceeded)?;
    req.claimable = 0;
    let done = req.shares == 0;
    let pool = &mut ctx.accounts.pool;
    pool.pending_payouts = pool
        .pending_payouts
        .checked_sub(amount)
        .ok_or(BollardError::MathOverflow)?;
    pool.sub_cash(amount)?;

    let a = &ctx.accounts;
    transfer_from_pool(
        &a.pool,
        &a.stable_token_program,
        &a.cash_vault,
        &a.stable_mint,
        &a.owner_stable,
        amount,
        a.pool.stable_decimals,
    )?;
    emit!(RedeemClaimed {
        pool: pool_key,
        owner: a.owner.key(),
        epoch: a.request.epoch,
        filled_shares: filled_total,
        amount,
    });
    if done {
        a.request.close(a.owner.to_account_info())?;
    }
    Ok(())
}
