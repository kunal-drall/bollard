use crate::constants::*;
use crate::credential::require_credential;
use crate::error::{ensure, BollardError};
use crate::events::Deposited;
use crate::instructions::{create_ata_idempotent, load, store};
use crate::math;
use crate::state::*;
use crate::token::{create_pda_account, ensure_thawed, mint_shares, mint_supply, transfer_from_user};
use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::TokenInterface;

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub lender: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's stable mint (address checked); passed to `transfer_checked`.
    #[account(address = pool.stable_mint @ BollardError::WrongMint)]
    pub stable_mint: UncheckedAccount<'info>,
    /// CHECK: the pool's cash vault (address checked).
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: Senior or Fender mint, checked against the pool for the chosen tranche.
    #[account(mut)]
    pub share_mint: UncheckedAccount<'info>,
    /// CHECK: the token program enforces the signer's authority and the mint.
    #[account(mut)]
    pub lender_stable: UncheckedAccount<'info>,
    /// CHECK: the lender's associated token account for `share_mint` under
    /// `share_token_program`, created if needed (ATA program `CreateIdempotent`).
    /// A Fender deposit inside a lockup mints to the escrow instead and leaves it
    /// untouched, except in a gated pool: there every Fender deposit, locked or
    /// not, needs this account already thawed through Token ACL
    /// (`ShareAccountFrozen`), so only allowlisted wallets can deposit.
    #[account(mut)]
    pub lender_shares: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool; receives locked Fender shares.
    #[account(mut, address = pool.fender_escrow)]
    pub fender_escrow: UncheckedAccount<'info>,
    /// CHECK: PDA `["fender_lock", pool, lender]`, created by a Fender deposit while
    /// the pool has a lockup. Pass it on every deposit.
    #[account(mut, seeds = [FENDER_LOCK_SEED, pool.key().as_ref(), lender.key().as_ref()], bump)]
    pub fender_lock: UncheckedAccount<'info>,
    /// CHECK: the lender's SAS attestation for the tranche's schema (PDA
    /// `["attestation", pool.credential, schema, lender]` under SAS), checked in
    /// the handler. Needed only when the pool sets a schema for the tranche.
    pub attestation: Option<UncheckedAccount<'info>>,
    #[account(address = pool.stable_token_program @ BollardError::WrongMint)]
    pub stable_token_program: Interface<'info, TokenInterface>,
    /// SPL Token for Senior; `pool.fender_token_program` for Fender.
    pub share_token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// `min_shares`: the fewest shares the lender accepts (`SlippageExceeded`).
///
/// In a gated pool (Token-2022 Fender) every Fender deposit, including one that
/// mints into the lockup escrow, requires the lender's Fender ATA to exist and
/// be thawed, i.e. the gate has approved the wallet. A wallet that is not on the
/// list can therefore never put stable in and end up unable to unlock.
pub fn handle_deposit(
    ctx: Context<Deposit>,
    tranche: u8,
    amount: u64,
    min_shares: u64,
) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let a = &ctx.accounts;
    ensure(
        a.pool.tranche_mint(tranche) == Some(a.share_mint.key()),
        BollardError::InvalidTranche,
    )?;
    let share_program = a.share_token_program.key();
    ensure(
        share_program == a.pool.share_program(tranche),
        BollardError::WrongMint,
    )?;
    let supply = mint_supply(&a.share_mint)?;
    let now = now()?;
    require_credential(
        a.attestation.as_ref().map(|x| x.as_ref()),
        &a.pool,
        tranche,
        a.lender.key,
        now,
    )?;
    let locked = tranche == TRANCHE_FENDER && a.pool.fender_lockup > 0;
    let gated = tranche == TRANCHE_FENDER && share_program == anchor_spl::token_2022::ID;

    let pool = &mut ctx.accounts.pool;
    ensure(!pool.paused_deposits, BollardError::DepositsPaused)?;
    pool.accrue(now)?;

    let pv = pool.value();
    let (senior_value, fender_value) = math::split(pv, pool.senior_claim);
    let value = if tranche == TRANCHE_SENIOR {
        senior_value
    } else {
        fender_value
    };
    let shares = math::shares_for_deposit(amount, supply, value)?;
    ensure(shares > 0, BollardError::ZeroAmount)?;
    ensure(shares >= min_shares, BollardError::SlippageExceeded)?;
    pool.add_cash(amount)?;

    if tranche == TRANCHE_SENIOR {
        let claim_after = pool
            .senior_claim
            .checked_add(amount)
            .ok_or(BollardError::MathOverflow)?;
        let pv_after = pv.checked_add(amount).ok_or(BollardError::MathOverflow)?;
        ensure(
            math::fender_ok(pv_after, claim_after, pool.min_fender_bps),
            BollardError::SubordinationBreached,
        )?;
        pool.senior_claim = claim_after;
    }
    let unlock_at = if locked {
        now.checked_add(pool.fender_lockup)
            .ok_or(BollardError::MathOverflow)?
    } else {
        0
    };

    let a = &ctx.accounts;
    let lender = a.lender.to_account_info();
    transfer_from_user(
        &a.stable_token_program,
        &a.lender_stable,
        &a.stable_mint,
        &a.cash_vault,
        &lender,
        amount,
        a.pool.stable_decimals,
    )?;
    if gated || !locked {
        create_ata_idempotent(
            &lender,
            &a.lender_shares,
            &lender,
            &a.share_mint,
            &a.system_program,
            &a.share_token_program,
        )?;
        ensure_thawed(&a.lender_shares)?;
    }
    let to = if locked {
        let lock_info = a.fender_lock.to_account_info();
        let pool_key = a.pool.key();
        let mut lock = if lock_info.data_is_empty() {
            create_pda_account(
                &lender,
                &lock_info,
                8 + FenderLock::INIT_SPACE as u64,
                &crate::ID,
                &[
                    FENDER_LOCK_SEED,
                    pool_key.as_ref(),
                    lender.key.as_ref(),
                    &[ctx.bumps.fender_lock],
                ],
            )?;
            FenderLock {
                pool: pool_key,
                owner: *lender.key,
                locked_shares: 0,
                unlock_at: 0,
                bump: ctx.bumps.fender_lock,
            }
        } else {
            load::<FenderLock>(&lock_info, BollardError::InvalidParams)?
        };
        lock.locked_shares = lock
            .locked_shares
            .checked_add(shares)
            .ok_or(BollardError::MathOverflow)?;
        lock.unlock_at = unlock_at;
        store(&lock_info, &lock)?;
        a.fender_escrow.to_account_info()
    } else {
        a.lender_shares.to_account_info()
    };
    mint_shares(&a.pool, &share_program, &a.share_mint, &to, shares)?;

    emit!(Deposited {
        pool: a.pool.key(),
        lender: lender.key(),
        tranche,
        amount,
        shares,
        unlock_at,
    });
    Ok(())
}
