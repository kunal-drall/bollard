use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::PoolInitialized;
use crate::guard::forbid_durable_nonce;
use crate::instructions::{create_pda_account, create_vault, mint_decimals, MINT_LEN};
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitPoolParams {
    pub guardian: Pubkey,
    pub harbormaster: Pubkey,
    pub senior_target_bps: u16,
    pub protocol_fee_bps: u16,
    pub buffer_bps: u16,
    pub min_fender_bps: u16,
    pub max_attestation_age: i64,
    pub loosen_timelock: i64,
    pub cure_window: i64,
}

#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: must be an initialized SPL Token mint with 6 decimals (checked in the handler).
    pub usdc_mint: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + Pool::INIT_SPACE,
        seeds = [POOL_SEED, usdc_mint.key().as_ref()],
        bump
    )]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: created here as the pool's USDC token account (PDA `["cash", pool]`).
    #[account(mut, seeds = [CASH_SEED, pool.key().as_ref()], bump)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: created here as the Senior share mint (PDA `["senior", pool]`).
    #[account(mut, seeds = [SENIOR_SEED, pool.key().as_ref()], bump)]
    pub senior_mint: UncheckedAccount<'info>,
    /// CHECK: created here as the Fender share mint (PDA `["fender", pool]`).
    #[account(mut, seeds = [FENDER_SEED, pool.key().as_ref()], bump)]
    pub fender_mint: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_pool(ctx: Context<InitializePool>, p: InitPoolParams) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    ensure(
        p.senior_target_bps <= 10_000
            && p.protocol_fee_bps <= 10_000
            && p.buffer_bps <= 10_000
            && p.min_fender_bps <= 10_000
            && p.max_attestation_age > 0
            && p.loosen_timelock >= 0
            && p.cure_window >= 0,
        BollardError::InvalidParams,
    )?;
    ensure(
        mint_decimals(&ctx.accounts.usdc_mint)? == 6,
        BollardError::WrongMint,
    )?;
    let now = now()?;
    let a = &ctx.accounts;
    let payer = a.authority.to_account_info();
    let pool_info = a.pool.to_account_info();
    let pool_key = a.pool.key();
    let b = &ctx.bumps;

    create_vault(
        &payer,
        &a.cash_vault,
        &a.usdc_mint.to_account_info(),
        &pool_info,
        &[CASH_SEED, pool_key.as_ref(), &[b.cash_vault]],
    )?;
    for (mint, seed, bump) in [
        (&a.senior_mint, SENIOR_SEED, b.senior_mint),
        (&a.fender_mint, FENDER_SEED, b.fender_mint),
    ] {
        create_pda_account(
            &payer,
            mint,
            MINT_LEN,
            &token::ID,
            &[seed, pool_key.as_ref(), &[bump]],
        )?;
        // 6 decimals like USDC, mint authority = pool, no freeze authority.
        token::initialize_mint2(
            CpiContext::new(
                token::ID,
                token::InitializeMint2 {
                    mint: mint.to_account_info(),
                },
            ),
            6,
            &pool_key,
            None,
        )?;
    }

    let pool = &mut ctx.accounts.pool;
    pool.set_inner(Pool {
        authority: ctx.accounts.authority.key(),
        guardian: p.guardian,
        harbormaster: p.harbormaster,
        usdc_mint: ctx.accounts.usdc_mint.key(),
        cash_vault: ctx.accounts.cash_vault.key(),
        senior_mint: ctx.accounts.senior_mint.key(),
        fender_mint: ctx.accounts.fender_mint.key(),
        senior_claim: 0,
        senior_last_accrual: now,
        total_principal_out: 0,
        interest_receivable: 0,
        fees_owed: 0,
        expected_loss: 0,
        senior_target_bps: p.senior_target_bps,
        protocol_fee_bps: p.protocol_fee_bps,
        buffer_bps: p.buffer_bps,
        min_fender_bps: p.min_fender_bps,
        max_attestation_age: p.max_attestation_age,
        loosen_timelock: p.loosen_timelock,
        cure_window: p.cure_window,
        line_count: 0,
        change_count: 0,
        paused_deposits: false,
        paused_draws: false,
        bump: ctx.bumps.pool,
        cash_bump: ctx.bumps.cash_vault,
        senior_bump: ctx.bumps.senior_mint,
        fender_bump: ctx.bumps.fender_mint,
    });
    emit!(PoolInitialized {
        pool: pool.key(),
        authority: pool.authority,
        usdc_mint: pool.usdc_mint,
    });
    Ok(())
}
