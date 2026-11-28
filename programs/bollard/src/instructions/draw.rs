use crate::error::{ensure, BollardError};
use crate::events::Drawn;
use crate::instructions::{token_amount, token_owner, transfer_from_pool};
use crate::math;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(Accounts)]
pub struct Draw<'info> {
    pub borrower: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's cash vault, address checked against the pool.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    #[account(mut, dup, has_one = pool, has_one = borrower @ BollardError::Unauthorized)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: must be a token account owned by the line's draw wallet (checked in the
    /// handler); the token program rejects a mint mismatch with the cash vault.
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_draw(ctx: Context<Draw>, amount: u64) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    ensure(
        token_owner(&ctx.accounts.destination)? == ctx.accounts.line.draw_wallet,
        BollardError::InvalidDrawDestination,
    )?;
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
    // 5. collateral ratio after the draw
    let debt_after = line
        .debt()
        .checked_add(amount)
        .ok_or(BollardError::MathOverflow)?;
    ensure(
        math::ratio_at_least(line.collateral, debt_after, line.min_collateral_bps),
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
    let unsecured_after = debt_after.saturating_sub(line.collateral);
    ensure(
        unsecured_after <= fender_value,
        BollardError::ExceedsFenderCover,
    )?;
    // 9. cash buffer (a draw moves cash into principal, so pool value is unchanged)
    let buffer = math::bps_of(pv, pool.buffer_bps)?;
    let free_after = cash
        .checked_sub(amount)
        .and_then(|c| c.checked_sub(pool.fees_owed))
        .ok_or(BollardError::BelowCashBuffer)?;
    ensure(free_after >= buffer, BollardError::BelowCashBuffer)?;

    line.principal = principal_after;
    pool.total_principal_out = pool
        .total_principal_out
        .checked_add(amount)
        .ok_or(BollardError::MathOverflow)?;
    let key = line.key();
    let principal = line.principal;

    transfer_from_pool(
        &ctx.accounts.pool,
        ctx.accounts.cash_vault.to_account_info(),
        ctx.accounts.destination.to_account_info(),
        amount,
    )?;
    emit!(Drawn {
        line: key,
        amount,
        principal,
        destination: ctx.accounts.destination.key(),
    });
    Ok(())
}
