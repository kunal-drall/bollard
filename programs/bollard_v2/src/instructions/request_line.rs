use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::{LineDecided, LineRequested};
use crate::guard::forbid_durable_nonce;
use crate::instructions::validate_terms;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct RequestLine<'info> {
    #[account(mut)]
    pub borrower: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(
        init,
        payer = borrower,
        space = 8 + LineApplication::INIT_SPACE,
        seeds = [APPLICATION_SEED, pool.key().as_ref(), &pool.application_count.to_le_bytes()],
        bump
    )]
    pub application: Box<Account<'info, LineApplication>>,
    pub system_program: Program<'info, System>,
}

/// A borrower applies for a line with the terms it wants. The council approves
/// (`approve_line`) or rejects (`reject_line`) it.
pub fn handle_request_line(ctx: Context<RequestLine>, terms: LineTerms) -> Result<()> {
    let now = now()?;
    validate_terms(&terms, now)?;
    let pool = &mut ctx.accounts.pool;
    let id = pool.application_count;
    pool.application_count = id.checked_add(1).ok_or(BollardError::MathOverflow)?;
    let borrower = ctx.accounts.borrower.key();
    let key = ctx.accounts.application.key();
    ctx.accounts.application.set_inner(LineApplication {
        pool: pool.key(),
        borrower,
        id,
        terms,
        status: ApplicationStatus::Pending,
        line: Pubkey::default(),
        created_at: now,
        decided_at: 0,
        bump: ctx.bumps.application,
    });
    emit!(LineRequested {
        pool: pool.key(),
        application: key,
        id,
        borrower,
        limit: terms.limit,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct RejectLine<'info> {
    pub authority: Signer<'info>,
    #[account(has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub application: Box<Account<'info, LineApplication>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

pub fn handle_reject_line(ctx: Context<RejectLine>) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let key = ctx.accounts.application.key();
    let app = &mut ctx.accounts.application;
    ensure(
        app.status == ApplicationStatus::Pending,
        BollardError::ApplicationNotPending,
    )?;
    app.status = ApplicationStatus::Rejected;
    app.decided_at = now()?;
    emit!(LineDecided {
        application: key,
        approved: false,
        line: Pubkey::default(),
    });
    Ok(())
}
