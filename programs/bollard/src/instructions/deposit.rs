use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::Deposited;
use crate::instructions::{mint_supply, token_amount, transfer_from_user};
use crate::math;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke;
use anchor_spl::associated_token::{self, AssociatedToken};
use anchor_spl::token::{self, MintTo, Token};

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub lender: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's cash vault, address checked against the pool.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: Senior or Fender mint, checked against the pool for the chosen tranche.
    #[account(mut)]
    pub share_mint: UncheckedAccount<'info>,
    /// CHECK: the token program enforces the signer's authority and that the mint matches the pool vault.
    #[account(mut)]
    pub lender_usdc: UncheckedAccount<'info>,
    /// CHECK: the lender's associated token account for `share_mint`. Created if needed
    /// (ATA program `CreateIdempotent`, which verifies the address, owner and mint).
    #[account(mut)]
    pub lender_shares: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handle_deposit(ctx: Context<Deposit>, tranche: u8, amount: u64) -> Result<()> {
    ensure(amount > 0, BollardError::ZeroAmount)?;
    let a = &ctx.accounts;
    ensure(
        a.pool.tranche_mint(tranche) == Some(a.share_mint.key()),
        BollardError::InvalidTranche,
    )?;
    let cash = token_amount(&a.cash_vault)?;
    let supply = mint_supply(&a.share_mint)?;

    // init_if_needed for the lender's share ATA.
    invoke(
        &Instruction {
            program_id: associated_token::ID,
            accounts: vec![
                AccountMeta::new(a.lender.key(), true),
                AccountMeta::new(a.lender_shares.key(), false),
                AccountMeta::new_readonly(a.lender.key(), false),
                AccountMeta::new_readonly(a.share_mint.key(), false),
                AccountMeta::new_readonly(a.system_program.key(), false),
                AccountMeta::new_readonly(token::ID, false),
            ],
            data: vec![1], // CreateIdempotent
        },
        &[
            a.lender.to_account_info(),
            a.lender_shares.to_account_info(),
            a.share_mint.to_account_info(),
            a.system_program.to_account_info(),
            a.token_program.to_account_info(),
        ],
    )?;

    let pool = &mut ctx.accounts.pool;
    ensure(!pool.paused_deposits, BollardError::DepositsPaused)?;
    pool.accrue(now()?)?;

    let pv = pool.value(cash);
    let (senior_value, fender_value) = math::split(pv, pool.senior_claim);
    let value = if tranche == TRANCHE_SENIOR {
        senior_value
    } else {
        fender_value
    };
    let shares = math::shares_for_deposit(amount, supply, value)?;
    ensure(shares > 0, BollardError::ZeroAmount)?;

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

    let a = &ctx.accounts;
    transfer_from_user(
        a.lender_usdc.to_account_info(),
        a.cash_vault.to_account_info(),
        a.lender.to_account_info(),
        amount,
    )?;

    let bump = [a.pool.bump];
    let seeds: &[&[u8]] = &[POOL_SEED, a.pool.usdc_mint.as_ref(), &bump];
    token::mint_to(
        CpiContext::new_with_signer(
            token::ID,
            MintTo {
                mint: a.share_mint.to_account_info(),
                to: a.lender_shares.to_account_info(),
                authority: a.pool.to_account_info(),
            },
            &[seeds],
        ),
        shares,
    )?;

    emit!(Deposited {
        pool: a.pool.key(),
        lender: a.lender.key(),
        tranche,
        amount,
        shares,
    });
    Ok(())
}
