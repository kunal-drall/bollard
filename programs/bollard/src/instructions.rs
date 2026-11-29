pub mod activate_line;
pub mod council_restore;
pub mod crank;
pub mod declare_default;
pub mod deposit;
pub mod draw;
pub mod execute_change;
pub mod initialize_pool;
pub mod open_line;
pub mod post_attestation;
pub mod post_collateral;
pub mod queue_change;
pub mod redeem;
pub mod repay;
pub mod set_paused;
pub mod set_share_metadata;
pub mod tighten;
pub mod withdraw_collateral;
pub mod withdraw_fees;

pub use activate_line::*;
pub use council_restore::*;
pub use crank::*;
pub use declare_default::*;
pub use deposit::*;
pub use draw::*;
pub use execute_change::*;
pub use initialize_pool::*;
pub use open_line::*;
pub use post_attestation::*;
pub use post_collateral::*;
pub use queue_change::*;
pub use redeem::*;
pub use repay::*;
pub use set_paused::*;
pub use set_share_metadata::*;
pub use tighten::*;
pub use withdraw_collateral::*;
pub use withdraw_fees::*;

use crate::constants::POOL_SEED;
use crate::error::{ensure, BollardError};
use crate::state::Pool;
use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token::{self, Transfer};

/// SPL Token account and mint sizes.
pub const TOKEN_ACCOUNT_LEN: u64 = 165;
pub const MINT_LEN: u64 = 82;

/// Create a PDA-addressed account owned by `owner`, signed by the PDA's seeds.
/// Tolerates lamports sent to the address beforehand (no create_account griefing).
/// Created by hand rather than with Anchor `init` to keep the program small.
pub fn create_pda_account<'info>(
    payer: &AccountInfo<'info>,
    new: &AccountInfo<'info>,
    space: u64,
    owner: &Pubkey,
    seeds: &[&[u8]],
) -> Result<()> {
    let need = Rent::get()?.minimum_balance(space as usize);
    let have = new.lamports();
    let signer = &[seeds];
    if have == 0 {
        return system_program::create_account(
            CpiContext::new_with_signer(
                system_program::ID,
                system_program::CreateAccount {
                    from: payer.clone(),
                    to: new.clone(),
                },
                signer,
            ),
            need,
            space,
            owner,
        );
    }
    if need > have {
        system_program::transfer(
            CpiContext::new(
                system_program::ID,
                system_program::Transfer {
                    from: payer.clone(),
                    to: new.clone(),
                },
            ),
            need - have,
        )?;
    }
    system_program::allocate(
        CpiContext::new_with_signer(
            system_program::ID,
            system_program::Allocate {
                account_to_allocate: new.clone(),
            },
            signer,
        ),
        space,
    )?;
    system_program::assign(
        CpiContext::new_with_signer(
            system_program::ID,
            system_program::Assign {
                account_to_assign: new.clone(),
            },
            signer,
        ),
        owner,
    )
}

/// Raw read of SPL Token account / mint data, after checking the owner program
/// and the exact length. Used instead of typed `Account<TokenAccount|Mint>` to
/// keep the program small; every caller also checks the account's address.
fn token_data<const N: usize>(info: &AccountInfo, len: u64, offset: usize) -> Result<[u8; N]> {
    ensure(*info.owner == token::ID, BollardError::WrongMint)?;
    let data = info.try_borrow_data()?;
    ensure(data.len() == len as usize, BollardError::WrongMint)?;
    let mut out = [0u8; N];
    out.copy_from_slice(&data[offset..offset + N]);
    Ok(out)
}

/// Token account owner (bytes 32..64).
pub fn token_owner(info: &AccountInfo) -> Result<Pubkey> {
    Ok(Pubkey::new_from_array(token_data::<32>(
        info,
        TOKEN_ACCOUNT_LEN,
        32,
    )?))
}

/// Token account balance (bytes 64..72).
pub fn token_amount(info: &AccountInfo) -> Result<u64> {
    Ok(u64::from_le_bytes(token_data::<8>(
        info,
        TOKEN_ACCOUNT_LEN,
        64,
    )?))
}

/// Mint supply (bytes 36..44).
pub fn mint_supply(info: &AccountInfo) -> Result<u64> {
    Ok(u64::from_le_bytes(token_data::<8>(info, MINT_LEN, 36)?))
}

/// Mint decimals and is_initialized (bytes 44, 45).
pub fn mint_decimals(info: &AccountInfo) -> Result<u8> {
    let [decimals, initialized] = token_data::<2>(info, MINT_LEN, 44)?;
    ensure(initialized == 1, BollardError::WrongMint)?;
    Ok(decimals)
}

/// Create and initialize a PDA token account for `mint`, owned by the pool.
pub fn create_vault<'info>(
    payer: &AccountInfo<'info>,
    vault: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    pool: &AccountInfo<'info>,
    seeds: &[&[u8]],
) -> Result<()> {
    create_pda_account(payer, vault, TOKEN_ACCOUNT_LEN, &token::ID, seeds)?;
    token::initialize_account3(CpiContext::new(
        token::ID,
        token::InitializeAccount3 {
            account: vault.clone(),
            mint: mint.clone(),
            authority: pool.clone(),
        },
    ))
}

/// Token transfer out of a pool-owned vault (cash or collateral), signed by the pool PDA.
pub fn transfer_from_pool<'info>(
    pool: &Account<'info, Pool>,
    from: AccountInfo<'info>,
    to: AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let bump = [pool.bump];
    let seeds: &[&[u8]] = &[POOL_SEED, pool.usdc_mint.as_ref(), &bump];
    token::transfer(
        CpiContext::new_with_signer(
            token::ID,
            Transfer {
                from,
                to,
                authority: pool.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )
}

/// Token transfer signed by a user.
pub fn transfer_from_user<'info>(
    from: AccountInfo<'info>,
    to: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::transfer(
        CpiContext::new(
            token::ID,
            Transfer {
                from,
                to,
                authority,
            },
        ),
        amount,
    )
}
