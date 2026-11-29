use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::LineDecided;
use crate::guard::forbid_durable_nonce;
use crate::instructions::create_line;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct ApproveLine<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub application: Box<Account<'info, LineApplication>>,
    #[account(
        init,
        payer = authority,
        space = 8 + Line::INIT_SPACE,
        seeds = [LINE_SEED, pool.key().as_ref(), &pool.line_count.to_le_bytes()],
        bump
    )]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Open the line an application asked for, on its exact terms. Like `open_line`
/// it is Approved until `now + loosen_timelock`.
pub fn handle_approve_line(ctx: Context<ApproveLine>) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let now = now()?;
    let app_key = ctx.accounts.application.key();
    let pool_key = ctx.accounts.pool.key();
    let line_key = ctx.accounts.line.key();
    let app = &mut ctx.accounts.application;
    ensure(
        app.status == ApplicationStatus::Pending,
        BollardError::ApplicationNotPending,
    )?;
    create_line(
        &mut ctx.accounts.pool,
        pool_key,
        &mut ctx.accounts.line,
        line_key,
        app.borrower,
        &app.terms,
        app_key,
        ctx.bumps.line,
        now,
    )?;
    app.status = ApplicationStatus::Approved;
    app.line = line_key;
    app.decided_at = now;
    emit!(LineDecided {
        application: app_key,
        approved: true,
        line: line_key,
    });
    Ok(())
}
