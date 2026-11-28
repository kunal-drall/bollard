use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::LineOpened;
use crate::guard::forbid_durable_nonce;
use crate::instructions::create_vault;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct OpenLineParams {
    pub borrower: Pubkey,
    pub draw_wallet: Pubkey,
    pub label: [u8; 32],
    pub limit: u64,
    pub rate_bps: u16,
    pub min_collateral_bps: u16,
    pub call_collateral_bps: u16,
    pub min_equity: u64,
    pub maturity: i64,
}

#[derive(Accounts)]
pub struct OpenLine<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: address checked against the pool.
    #[account(address = pool.usdc_mint @ BollardError::WrongMint)]
    pub usdc_mint: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + Line::INIT_SPACE,
        seeds = [LINE_SEED, pool.key().as_ref(), &pool.line_count.to_le_bytes()],
        bump
    )]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: created here as the line's USDC collateral vault (PDA `["collateral", line]`, owner = pool).
    #[account(mut, seeds = [COLLATERAL_SEED, line.key().as_ref()], bump)]
    pub collateral_vault: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_open_line(ctx: Context<OpenLine>, p: OpenLineParams) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    ensure(
        p.limit > 0
            && p.rate_bps <= 10_000
            && p.call_collateral_bps <= p.min_collateral_bps
            && p.maturity > now,
        BollardError::InvalidParams,
    )?;
    let line_key = ctx.accounts.line.key();
    create_vault(
        &ctx.accounts.authority.to_account_info(),
        &ctx.accounts.collateral_vault,
        &ctx.accounts.usdc_mint.to_account_info(),
        &ctx.accounts.pool.to_account_info(),
        &[
            COLLATERAL_SEED,
            line_key.as_ref(),
            &[ctx.bumps.collateral_vault],
        ],
    )?;

    let pool = &mut ctx.accounts.pool;
    let id = pool.line_count;
    pool.line_count = id.checked_add(1).ok_or(BollardError::MathOverflow)?;
    let activates_at = now
        .checked_add(pool.loosen_timelock)
        .ok_or(BollardError::MathOverflow)?;

    ctx.accounts.line.set_inner(Line {
        pool: pool.key(),
        borrower: p.borrower,
        draw_wallet: p.draw_wallet,
        id,
        label: p.label,
        limit: p.limit,
        avail_factor_bps: 10_000,
        rate_bps: p.rate_bps,
        min_collateral_bps: p.min_collateral_bps,
        call_collateral_bps: p.call_collateral_bps,
        min_equity: p.min_equity,
        principal: 0,
        interest_owed: 0,
        last_accrual: now,
        collateral: 0,
        state: LineState::Approved,
        frozen_by: FreezeReason::None,
        activates_at,
        maturity: p.maturity,
        call_deadline: 0,
        delinquent_since: 0,
        last_attestation: 0,
        last_equity: 0,
        last_report_hash: [0; 32],
        booked_loss: 0,
        bump: ctx.bumps.line,
        vault_bump: ctx.bumps.collateral_vault,
    });

    emit!(LineOpened {
        pool: pool.key(),
        line: line_key,
        id,
        borrower: p.borrower,
        limit: p.limit,
        activates_at,
    });
    Ok(())
}
