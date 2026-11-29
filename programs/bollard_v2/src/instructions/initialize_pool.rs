use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::PoolInitialized;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use crate::token::{check_mint_extensions, create_share_mint, create_vault, thaw_by_pool};
use anchor_lang::prelude::*;
use anchor_spl::token::Token;
use anchor_spl::token_2022::ID as TOKEN_2022_PROGRAM_ID;
use anchor_spl::token_interface::{Mint, TokenInterface};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitPoolParams {
    /// Risk Council: a keypair or a Squads v4 vault. It must hold SOL to pay rent.
    pub authority: Pubkey,
    pub guardian: Pubkey,
    pub harbormaster: Pubkey,
    pub senior_target_bps: u16,
    pub protocol_fee_bps: u16,
    pub buffer_bps: u16,
    pub min_fender_bps: u16,
    pub max_attestation_age: i64,
    pub loosen_timelock: i64,
    pub cure_window: i64,
    /// Oldest Pyth price accepted, seconds (devnet 120).
    pub max_price_age: i64,
    /// Widest Pyth confidence accepted, as bps of the price.
    pub max_conf_bps: u16,
    /// Senior redemption epoch length, seconds.
    pub epoch_length: i64,
    /// Fender lockup after each deposit, seconds (0 = shares minted straight to the lender).
    pub fender_lockup: i64,
    /// Fender redemption window period and length, seconds (period 0 = always open).
    pub window_period: i64,
    pub window_length: i64,
    /// SAS credential and the schemas Senior and Fender depositors must hold
    /// (all zero = no credential gating).
    pub credential: Pubkey,
    pub lender_schema: Pubkey,
    pub professional_schema: Pubkey,
    /// Fender as an allowlisted token: Token-2022 mint with DefaultAccountState =
    /// Frozen, gated through Token ACL (`gate_fender`). False = classic SPL Fender.
    pub fender_gated: bool,
}

#[derive(Accounts)]
pub struct InitializePool<'info> {
    /// The program's upgrade authority (read from ProgramData); pays all rent.
    #[account(mut)]
    pub deployer: Signer<'info>,
    /// CHECK: the program's ProgramData account (address, owner and upgrade
    /// authority checked in the handler).
    pub program_data: UncheckedAccount<'info>,
    /// The pool's stablecoin: a 6-decimal mint under SPL Token or Token-2022.
    pub stable_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = deployer,
        space = 8 + Pool::INIT_SPACE,
        seeds = [POOL_SEED, stable_mint.key().as_ref()],
        bump
    )]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: created here as the pool's stable token account (PDA `["cash", pool]`).
    #[account(mut, seeds = [CASH_SEED, pool.key().as_ref()], bump)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: created here as the Senior share mint (PDA `["senior", pool]`).
    #[account(mut, seeds = [SENIOR_SEED, pool.key().as_ref()], bump)]
    pub senior_mint: UncheckedAccount<'info>,
    /// CHECK: created here as the Fender share mint (PDA `["fender", pool]`).
    #[account(mut, seeds = [FENDER_SEED, pool.key().as_ref()], bump)]
    pub fender_mint: UncheckedAccount<'info>,
    /// CHECK: created here as the Senior redemption escrow (PDA `["senior_escrow", pool]`).
    #[account(mut, seeds = [SENIOR_ESCROW_SEED, pool.key().as_ref()], bump)]
    pub senior_escrow: UncheckedAccount<'info>,
    /// CHECK: created here as the Fender lockup escrow (PDA `["fender_escrow", pool]`).
    #[account(mut, seeds = [FENDER_ESCROW_SEED, pool.key().as_ref()], bump)]
    pub fender_escrow: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    /// Token program that owns `stable_mint`.
    pub stable_token_program: Interface<'info, TokenInterface>,
    /// Classic SPL Token, for the Senior mint and escrow.
    pub token_program: Program<'info, Token>,
    /// Token program for the Fender mint and escrow: SPL Token, or Token-2022 when gated.
    pub fender_token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

/// Only the program's upgrade authority may create pools, so nobody can squat
/// the single `["pool", stable_mint]` address for a mint. ProgramData layout
/// (bincode `UpgradeableLoaderState::ProgramData`): `[0..4]` = 3, `[4..12]` slot,
/// `[12]` = 1 when an upgrade authority is set, `[13..45]` that authority.
fn require_upgrade_authority(program_data: &AccountInfo, signer: &Pubkey) -> Result<()> {
    let (expected, _) =
        Pubkey::find_program_address(&[crate::ID.as_ref()], &BPF_UPGRADEABLE_LOADER_ID);
    ensure(
        *program_data.key == expected && *program_data.owner == BPF_UPGRADEABLE_LOADER_ID,
        BollardError::Unauthorized,
    )?;
    let d = program_data.try_borrow_data()?;
    ensure(
        d.len() >= 45 && d[0..4] == [3, 0, 0, 0] && d[12] == 1 && d[13..45] == signer.as_ref()[..],
        BollardError::Unauthorized,
    )
}

pub fn handle_initialize_pool(ctx: Context<InitializePool>, p: InitPoolParams) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    require_upgrade_authority(&ctx.accounts.program_data, ctx.accounts.deployer.key)?;
    ensure(
        p.senior_target_bps <= 10_000
            && p.protocol_fee_bps <= 10_000
            && p.buffer_bps < 10_000
            && p.min_fender_bps <= 10_000
            && p.max_conf_bps <= 10_000
            && p.max_attestation_age > 0
            && p.max_price_age > 0
            && p.epoch_length > 0
            && p.loosen_timelock >= 0
            && p.cure_window >= 0
            && p.fender_lockup >= 0
            && p.window_period >= 0
            && (p.window_period == 0
                || (p.window_length > 0 && p.window_length <= p.window_period))
            && p.authority != Pubkey::default(),
        BollardError::InvalidParams,
    )?;
    let a = &ctx.accounts;
    let fender_program = a.fender_token_program.key();
    ensure(
        fender_program
            == if p.fender_gated {
                TOKEN_2022_PROGRAM_ID
            } else {
                anchor_spl::token::ID
            },
        BollardError::InvalidParams,
    )?;
    let mint_info = a.stable_mint.to_account_info();
    ensure(
        *mint_info.owner == a.stable_token_program.key() && a.stable_mint.decimals == 6,
        BollardError::WrongMint,
    )?;
    check_mint_extensions(&mint_info)?;

    let now = now()?;
    let payer = a.deployer.to_account_info();
    let pool_info = a.pool.to_account_info();
    let pool_key = a.pool.key();
    let b = &ctx.bumps;
    let senior_program = a.token_program.to_account_info();
    let fender_program_info = a.fender_token_program.to_account_info();

    create_vault(
        &payer,
        &a.cash_vault,
        &mint_info,
        &pool_info,
        &a.stable_token_program.to_account_info(),
        &[CASH_SEED, pool_key.as_ref(), &[b.cash_vault]],
    )?;
    // Share mints: 6 decimals like the stable, mint authority = pool. A gated
    // Fender mint is Token-2022 with accounts frozen by default.
    for (mint, seed, bump, program, escrow, escrow_seed, escrow_bump) in [
        (
            &a.senior_mint,
            SENIOR_SEED,
            b.senior_mint,
            &senior_program,
            &a.senior_escrow,
            SENIOR_ESCROW_SEED,
            b.senior_escrow,
        ),
        (
            &a.fender_mint,
            FENDER_SEED,
            b.fender_mint,
            &fender_program_info,
            &a.fender_escrow,
            FENDER_ESCROW_SEED,
            b.fender_escrow,
        ),
    ] {
        create_share_mint(
            &payer,
            mint,
            &pool_key,
            program.key,
            &[seed, pool_key.as_ref(), &[bump]],
        )?;
        create_vault(
            &payer,
            escrow,
            mint,
            &pool_info,
            program,
            &[escrow_seed, pool_key.as_ref(), &[escrow_bump]],
        )?;
    }
    if p.fender_gated {
        // The Fender escrow starts frozen; thaw it while the pool is still the
        // freeze authority (`gate_fender` later hands that to Token ACL).
        thaw_by_pool(
            &fender_program,
            &a.fender_escrow,
            &a.fender_mint,
            &pool_info,
            &[
                POOL_SEED,
                a.stable_mint.key().as_ref(),
                &[ctx.bumps.pool],
            ],
        )?;
    }

    let epoch_ends_at = now
        .checked_add(p.epoch_length)
        .ok_or(BollardError::MathOverflow)?;
    let pool = &mut ctx.accounts.pool;
    pool.set_inner(Pool {
        authority: p.authority,
        guardian: p.guardian,
        harbormaster: p.harbormaster,
        stable_mint: ctx.accounts.stable_mint.key(),
        stable_token_program: ctx.accounts.stable_token_program.key(),
        cash_vault: ctx.accounts.cash_vault.key(),
        senior_mint: ctx.accounts.senior_mint.key(),
        fender_mint: ctx.accounts.fender_mint.key(),
        senior_escrow: ctx.accounts.senior_escrow.key(),
        fender_escrow: ctx.accounts.fender_escrow.key(),
        fender_token_program: fender_program,
        credential: p.credential,
        lender_schema: p.lender_schema,
        professional_schema: p.professional_schema,
        cash: 0,
        senior_claim: 0,
        senior_last_accrual: now,
        total_principal_out: 0,
        interest_receivable: 0,
        fees_owed: 0,
        expected_loss: 0,
        recovery_value: 0,
        pending_payouts: 0,
        queued_shares: 0,
        cancellable_shares: 0,
        senior_target_bps: p.senior_target_bps,
        protocol_fee_bps: p.protocol_fee_bps,
        buffer_bps: p.buffer_bps,
        min_fender_bps: p.min_fender_bps,
        max_conf_bps: p.max_conf_bps,
        stable_decimals: 6,
        max_attestation_age: p.max_attestation_age,
        loosen_timelock: p.loosen_timelock,
        cure_window: p.cure_window,
        max_price_age: p.max_price_age,
        epoch_length: p.epoch_length,
        epoch_ends_at,
        epoch_id: 0,
        fender_lockup: p.fender_lockup,
        window_anchor: now,
        window_period: p.window_period,
        window_length: p.window_length,
        line_count: 0,
        change_count: 0,
        application_count: 0,
        asset_count: 0,
        version: 0,
        paused_deposits: false,
        paused_draws: false,
        bump: ctx.bumps.pool,
        cash_bump: ctx.bumps.cash_vault,
        senior_bump: ctx.bumps.senior_mint,
        fender_bump: ctx.bumps.fender_mint,
        senior_escrow_bump: ctx.bumps.senior_escrow,
        fender_escrow_bump: ctx.bumps.fender_escrow,
        reserved: [0; 52],
    });
    emit!(PoolInitialized {
        pool: pool.key(),
        authority: pool.authority,
        stable_mint: pool.stable_mint,
        stable_token_program: pool.stable_token_program,
        fender_token_program: fender_program,
    });
    Ok(())
}
