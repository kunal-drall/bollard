use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::RedeemRequested;
use crate::instructions::{load, store};
use crate::state::*;
use crate::token::{create_pda_account, transfer_from_pool, transfer_from_user};
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct RequestRedeem<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: address checked against the pool.
    #[account(address = pool.senior_mint)]
    pub senior_mint: UncheckedAccount<'info>,
    /// CHECK: the owner's Senior account; the token program enforces the signature and mint.
    #[account(mut)]
    pub owner_shares: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.senior_escrow)]
    pub senior_escrow: UncheckedAccount<'info>,
    /// CHECK: PDA `["redeem", pool, owner]`, created on the first request.
    #[account(mut, seeds = [REDEEM_SEED, pool.key().as_ref(), owner.key().as_ref()], bump)]
    pub request: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Escrow `shares` Senior shares into the open epoch's queue. A request that
/// still holds shares from an earlier epoch must be settled with `claim_redeem` first.
/// Until the epoch is processed these shares can be cancelled, so they do not
/// count toward `SeniorQueueFirst`; whatever is left unfilled at processing
/// rolls over committed (no longer cancellable) and does count.
pub fn handle_request_redeem(ctx: Context<RequestRedeem>, shares: u64) -> Result<()> {
    ensure(shares > 0, BollardError::ZeroAmount)?;
    let a = &ctx.accounts;
    let info = a.request.to_account_info();
    let owner = a.owner.to_account_info();
    let pool_key = a.pool.key();
    let mut req = if info.data_is_empty() {
        create_pda_account(
            &owner,
            &info,
            8 + RedeemRequest::INIT_SPACE as u64,
            &crate::ID,
            &[
                REDEEM_SEED,
                pool_key.as_ref(),
                owner.key.as_ref(),
                &[ctx.bumps.request],
            ],
        )?;
        RedeemRequest {
            pool: pool_key,
            owner: *owner.key,
            epoch: a.pool.epoch_id,
            shares: 0,
            cancellable: 0,
            claimable: 0,
            bump: ctx.bumps.request,
        }
    } else {
        load::<RedeemRequest>(&info, BollardError::InvalidParams)?
    };
    ensure(
        req.shares == 0 || req.epoch == a.pool.epoch_id,
        BollardError::SettleRequestFirst,
    )?;
    if req.epoch != a.pool.epoch_id {
        req.cancellable = 0;
    }
    req.epoch = a.pool.epoch_id;
    req.shares = req
        .shares
        .checked_add(shares)
        .ok_or(BollardError::MathOverflow)?;
    req.cancellable += shares;
    store(&info, &req)?;

    transfer_from_user(
        &a.token_program,
        &a.owner_shares,
        &a.senior_mint,
        &a.senior_escrow,
        &owner,
        shares,
        a.pool.stable_decimals,
    )?;
    let pool = &mut ctx.accounts.pool;
    pool.queued_shares = pool
        .queued_shares
        .checked_add(shares)
        .ok_or(BollardError::MathOverflow)?;
    pool.cancellable_shares += shares;
    emit!(RedeemRequested {
        pool: pool_key,
        owner: *owner.key,
        epoch: pool.epoch_id,
        shares: shares as i64,
        queued: req.shares,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CancelRedeem<'info> {
    pub owner: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: address checked against the pool.
    #[account(address = pool.senior_mint)]
    pub senior_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.senior_escrow)]
    pub senior_escrow: UncheckedAccount<'info>,
    /// CHECK: Senior destination; the token program rejects a mint mismatch.
    #[account(mut)]
    pub owner_shares: UncheckedAccount<'info>,
    #[account(
        mut, dup,
        has_one = pool,
        has_one = owner @ BollardError::Unauthorized,
        seeds = [REDEEM_SEED, pool.key().as_ref(), owner.key().as_ref()],
        bump = request.bump
    )]
    pub request: Box<Account<'info, RedeemRequest>>,
    pub token_program: Program<'info, Token>,
}

/// Take back shares queued into the open epoch (only once the request is
/// settled). Shares rolled over from a processed epoch are committed and stay
/// queued (`RedeemCommitted`): they are the ones that hold Fender exits back,
/// so a holder cannot block Fender for free and then walk away.
pub fn handle_cancel_redeem(ctx: Context<CancelRedeem>, shares: u64) -> Result<()> {
    ensure(shares > 0, BollardError::ZeroAmount)?;
    let epoch_id = ctx.accounts.pool.epoch_id;
    let req = &mut ctx.accounts.request;
    ensure(req.epoch == epoch_id, BollardError::SettleRequestFirst)?;
    ensure(shares <= req.cancellable, BollardError::RedeemCommitted)?;
    req.cancellable -= shares;
    req.shares -= shares;
    let left = req.shares;
    let pool = &mut ctx.accounts.pool;
    pool.queued_shares = pool
        .queued_shares
        .checked_sub(shares)
        .ok_or(BollardError::MathOverflow)?;
    pool.cancellable_shares = pool
        .cancellable_shares
        .checked_sub(shares)
        .ok_or(BollardError::MathOverflow)?;

    let a = &ctx.accounts;
    transfer_from_pool(
        &a.pool,
        &a.token_program,
        &a.senior_escrow,
        &a.senior_mint,
        &a.owner_shares,
        shares,
        a.pool.stable_decimals,
    )?;
    emit!(RedeemRequested {
        pool: a.pool.key(),
        owner: a.owner.key(),
        epoch: epoch_id,
        shares: -(shares as i64),
        queued: left,
    });
    Ok(())
}
