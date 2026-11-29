use crate::error::{ensure, BollardError};
use crate::events::Drawn;
use crate::math;
use crate::oracle::require_value;
use crate::state::*;
use crate::token::{token_amount, transfer_from_pool};
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{TokenAccount, TokenInterface};

#[derive(Accounts)]
pub struct Draw<'info> {
    pub borrower: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's stable mint (address checked); passed to `transfer_checked`.
    #[account(address = pool.stable_mint @ BollardError::WrongMint)]
    pub stable_mint: UncheckedAccount<'info>,
    /// CHECK: the pool's cash vault (address checked); balance read by `token_amount`.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool, has_one = borrower @ BollardError::Unauthorized)]
    pub line: Box<Account<'info, Line>>,
    /// Must be a stable-mint token account owned by the line's draw wallet.
    #[account(
        mut, dup,
        constraint = destination.owner == line.draw_wallet
            && destination.mint == pool.stable_mint @ BollardError::InvalidDrawDestination
    )]
    pub destination: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = pool.stable_token_program @ BollardError::WrongMint)]
    pub stable_token_program: Interface<'info, TokenInterface>,
}

/// Remaining accounts: the line's valuation accounts (see `oracle::value_line`).
pub fn handle_draw(ctx: Context<Draw>, amount: u64) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let now = now()?;
    let cash = token_amount(&ctx.accounts.cash_vault)?;
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    // 1. state
    ensure(line.state == LineState::Active, BollardError::LineNotActive)?;
    // 2. maturity
    ensure(now < line.maturity, BollardError::LineMatured)?;
    // 3. pause
    ensure(!pool.paused_draws, BollardError::DrawsPaused)?;
    // 4. limit x available factor
    let principal_after = line
        .principal
        .checked_add(amount)
        .ok_or(BollardError::MathOverflow)?;
    let available = math::bps_of(line.limit, line.avail_factor_bps)?;
    ensure(
        principal_after <= available,
        BollardError::ExceedsAvailableLimit,
    )?;
    // 5. collateral value (oracle x haircut, concentration-capped) after the draw
    let value = require_value(pool, line, ctx.remaining_accounts, now)?;
    line.set_value(value, now);
    let debt_after = line
        .debt()
        .checked_add(amount)
        .ok_or(BollardError::MathOverflow)?;
    ensure(
        math::ratio_at_least(value, debt_after, line.min_collateral_bps),
        BollardError::InsufficientCollateral,
    )?;
    // 6. attestation freshness
    ensure(
        line.last_attestation > 0 && now - line.last_attestation <= pool.max_attestation_age,
        BollardError::StaleAttestation,
    )?;
    // 7. equity covenant
    ensure(
        line.last_equity >= line.min_equity,
        BollardError::EquityCovenantBreached,
    )?;
    // 8. unsecured exposure covered by Fender
    let pv = pool.value(cash);
    let (_, fender_value) = math::split(pv, pool.senior_claim);
    ensure(
        debt_after.saturating_sub(value) <= fender_value,
        BollardError::ExceedsFenderCover,
    )?;
    // 9. cash buffer (a draw moves cash into principal, so pool value is unchanged)
    let buffer = math::bps_of(pv, pool.buffer_bps)?;
    let free_after = pool
        .free_cash(cash)
        .checked_sub(amount)
        .ok_or(BollardError::BelowCashBuffer)?;
    ensure(free_after >= buffer, BollardError::BelowCashBuffer)?;

    line.principal = principal_after;
    pool.total_principal_out = pool
        .total_principal_out
        .checked_add(amount)
        .ok_or(BollardError::MathOverflow)?;
    let key = line.key();
    let principal = line.principal;

    let a = &ctx.accounts;
    transfer_from_pool(
        &a.pool,
        &a.stable_token_program,
        &a.cash_vault,
        &a.stable_mint,
        &a.destination.to_account_info(),
        amount,
        a.pool.stable_decimals,
    )?;
    emit!(Drawn {
        line: key,
        amount,
        principal,
        destination: a.destination.key(),
    });
    Ok(())
}
