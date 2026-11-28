use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::Redeemed;
use crate::instructions::{mint_supply, token_amount, transfer_from_pool};
use crate::math;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Token};

#[derive(Accounts)]
pub struct Redeem<'info> {
    pub lender: Signer<'info>,
    #[account(mut, dup)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's cash vault, address checked against the pool.
    #[account(mut, address = pool.cash_vault)]
    pub cash_vault: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.senior_mint)]
    pub senior_mint: UncheckedAccount<'info>,
    /// CHECK: address checked against the pool.
    #[account(mut, address = pool.fender_mint)]
    pub fender_mint: UncheckedAccount<'info>,
    /// CHECK: lender's share account for the tranche; the token program burns
    /// only with the lender's signature and rejects a mint mismatch.
    #[account(mut)]
    pub lender_shares: UncheckedAccount<'info>,
    /// CHECK: USDC destination; the token program rejects a mint mismatch with the cash vault.
    #[account(mut)]
    pub lender_usdc: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_redeem(ctx: Context<Redeem>, tranche: u8, shares: u64) -> Result<()> {
    ensure(shares > 0, BollardError::ZeroAmount)?;
    let a = &ctx.accounts;
    let senior_supply = mint_supply(&a.senior_mint)?;
    let (mint_info, supply) = match tranche {
        TRANCHE_SENIOR => (a.senior_mint.to_account_info(), senior_supply),
        TRANCHE_FENDER => (
            a.fender_mint.to_account_info(),
            mint_supply(&a.fender_mint)?,
        ),
        _ => return Err(BollardError::InvalidTranche.into()),
    };
    let cash = token_amount(&a.cash_vault)?;

    let pool = &mut ctx.accounts.pool;
    pool.accrue(now()?)?;
    let pv = pool.value(cash);
    let (senior_value, fender_value) = math::split(pv, pool.senior_claim);
    let value = if tranche == TRANCHE_SENIOR {
        senior_value
    } else {
        fender_value
    };
    let payout = math::payout_for_redeem(shares, supply, value)?;
    ensure(payout > 0, BollardError::ZeroAmount)?;

    let free = pool.free_cash(cash);
    ensure(payout <= free, BollardError::InsufficientLiquidity)?;
    let pv_after = pv - payout;
    if pool.total_principal_out > 0 {
        let buffer = math::bps_of(pv_after, pool.buffer_bps)?;
        ensure(free - payout >= buffer, BollardError::BelowCashBuffer)?;
    }

    if tranche == TRANCHE_SENIOR {
        // Reduce the claim pro rata, so an impaired Senior stays fair to the holders left.
        let reduce = math::mul_div(pool.senior_claim, shares, supply)?;
        pool.senior_claim -= reduce;
    } else if senior_supply > 0 {
        ensure(
            math::fender_ok(pv_after, pool.senior_claim, pool.min_fender_bps),
            BollardError::SubordinationBreached,
        )?;
    }

    let a = &ctx.accounts;
    token::burn(
        CpiContext::new(
            token::ID,
            Burn {
                mint: mint_info,
                from: a.lender_shares.to_account_info(),
                authority: a.lender.to_account_info(),
            },
        ),
        shares,
    )?;
    transfer_from_pool(
        &a.pool,
        a.cash_vault.to_account_info(),
        a.lender_usdc.to_account_info(),
        payout,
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
