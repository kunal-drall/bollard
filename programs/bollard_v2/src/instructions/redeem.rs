use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::Redeemed;
use crate::math;
use crate::state::*;
use crate::token::{burn_from_user, mint_supply, transfer_from_pool};
use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenInterface;

#[derive(Accounts)]
pub struct Redeem<'info> {
    pub lender: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's stable mint (address checked); passed to `transfer_checked`.
    #[account(address = pool.stable_mint @ BollardError::WrongMint)]
    pub stable_mint: UncheckedAccount<'info>,
    /// CHECK: the pool's cash vault (address checked).
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(address = pool.senior_mint)]
    pub senior_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.fender_mint)]
    pub fender_mint: UncheckedAccount<'info>,
    /// CHECK: lender's Fender account; the token program burns only with the
    /// lender's signature and rejects a mint mismatch.
    #[account(mut)]
    pub lender_shares: UncheckedAccount<'info>,
    /// CHECK: stable destination; the token program rejects a mint mismatch.
    #[account(mut)]
    pub lender_stable: UncheckedAccount<'info>,
    #[account(address = pool.stable_token_program @ BollardError::WrongMint)]
    pub stable_token_program: Interface<'info, TokenInterface>,
    /// The Fender mint's token program (`pool.fender_token_program`).
    #[account(address = pool.fender_token_program @ BollardError::WrongMint)]
    pub fender_token_program: Interface<'info, TokenInterface>,
}

/// Instant redemption, Fender only, inside a redemption window. Senior uses
/// `request_redeem` and epochs (`UseRedemptionQueue`). `min_payout`: the least
/// stable the lender accepts (`SlippageExceeded`).
pub fn handle_redeem(
    ctx: Context<Redeem>,
    tranche: u8,
    shares: u64,
    min_payout: u64,
) -> Result<()> {
    ensure(shares > 0, BollardError::ZeroAmount)?;
    ensure(tranche != TRANCHE_SENIOR, BollardError::UseRedemptionQueue)?;
    ensure(tranche == TRANCHE_FENDER, BollardError::InvalidTranche)?;
    let now = now()?;
    let a = &ctx.accounts;
    let senior_supply = mint_supply(&a.senior_mint)?;
    let supply = mint_supply(&a.fender_mint)?;

    let pool = &mut ctx.accounts.pool;
    ensure(
        math::window_open(
            now,
            pool.window_anchor,
            pool.window_period,
            pool.window_length,
        ),
        BollardError::RedemptionWindowClosed,
    )?;
    pool.accrue(now)?;
    let pv = pool.value();
    let (senior_value, fender_value) = math::split(pv, pool.senior_claim);
    let payout = math::payout_for_redeem(shares, supply, fender_value)?;
    ensure(payout > 0, BollardError::ZeroAmount)?;
    ensure(payout >= min_payout, BollardError::SlippageExceeded)?;

    let free = pool.free_cash();
    ensure(payout <= free, BollardError::InsufficientLiquidity)?;
    let pv_after = pv - payout;
    if pool.total_principal_out > 0 {
        let buffer = math::bps_of(pv_after, pool.buffer_bps)?;
        ensure(free - payout >= buffer, BollardError::BelowCashBuffer)?;
    }
    if senior_supply > 0 {
        ensure(
            math::fender_ok(pv_after, pool.senior_claim, pool.min_fender_bps),
            BollardError::SubordinationBreached,
        )?;
    }
    // Senior is senior on liquidity too: committed Senior requests (rolled over
    // from a processed epoch, at today's NAV) must still fit in the cash above
    // the buffer after this payout. Shares queued into the open epoch can still
    // be cancelled, so they do not count: otherwise a holder could block every
    // Fender exit for free by queueing and cancelling before processing.
    let committed = pool.queued_shares.saturating_sub(pool.cancellable_shares);
    if committed > 0 {
        let queued_value = math::mul_div(committed, senior_value, senior_supply)?;
        let room = pool.liquidity();
        ensure(
            payout.saturating_add(queued_value) <= room,
            BollardError::SeniorQueueFirst,
        )?;
    }
    pool.sub_cash(payout)?;

    let a = &ctx.accounts;
    burn_from_user(
        a.fender_token_program.key,
        &a.fender_mint,
        &a.lender_shares,
        &a.lender.to_account_info(),
        shares,
    )?;
    transfer_from_pool(
        &a.pool,
        &a.stable_token_program,
        &a.cash_vault,
        &a.stable_mint,
        &a.lender_stable,
        payout,
        a.pool.stable_decimals,
    )?;

    emit!(Redeemed {
        pool: a.pool.key(),
        lender: a.lender.key(),
        tranche,
        shares,
        amount: payout,
    });
    Ok(())
}
