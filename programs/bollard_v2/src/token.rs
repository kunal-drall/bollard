//! Token plumbing. The pool's stablecoin and collateral mints may live under
//! classic SPL Token or Token-2022, so every transfer is `transfer_checked`
//! through `anchor_spl::token_interface`. Senior is classic SPL Token; Fender is
//! classic SPL Token, or Token-2022 with DefaultAccountState = Frozen in a gated pool.

use crate::constants::POOL_SEED;
use crate::error::{ensure, BollardError};
use crate::state::Pool;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke;
use anchor_lang::system_program;
use anchor_spl::token::ID as TOKEN_PROGRAM_ID;
use anchor_spl::token_2022::ID as TOKEN_2022_PROGRAM_ID;
use anchor_spl::token_interface::{
    self, Burn, GetAccountDataSize, InitializeAccount3, InitializeMint2, MintTo, ThawAccount,
    TransferChecked,
};

/// SPL Token account and mint sizes.
pub const TOKEN_ACCOUNT_LEN: u64 = 165;
pub const MINT_LEN: u64 = 82;
/// Token-2022 mint with one DefaultAccountState extension:
/// 165 (padded base) + 1 (account type) + 4 (TLV header) + 1 (state).
pub const GATED_MINT_LEN: u64 = 171;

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

fn is_token_program(key: &Pubkey) -> bool {
    *key == TOKEN_PROGRAM_ID || *key == TOKEN_2022_PROGRAM_ID
}

/// Mint supply of a share mint (bytes 36..44) under either token program,
/// after checking the owner program and length. Callers pin the mint's address.
pub fn mint_supply(info: &AccountInfo) -> Result<u64> {
    ensure(is_token_program(info.owner), BollardError::WrongMint)?;
    let data = info.try_borrow_data()?;
    ensure(data.len() >= MINT_LEN as usize, BollardError::WrongMint)?;
    Ok(u64::from_le_bytes(data[36..44].try_into().unwrap()))
}

/// Fails with `ShareAccountFrozen` when a token account (either program) is frozen
/// (state byte 108 = 2), so a gated Fender holder gets a clear error before the
/// token program's own `AccountFrozen`.
pub fn ensure_thawed(info: &AccountInfo) -> Result<()> {
    let data = info.try_borrow_data()?;
    ensure(data.get(108) != Some(&2), BollardError::ShareAccountFrozen)
}

/// Reject Token-2022 mints whose extensions break vault accounting or block the
/// pool: transfer fees (and confidential transfer fees), non-transferable
/// tokens, a transfer hook with a program set, or accounts frozen by default.
/// Every other extension (metadata, permanent delegate, pausable, close
/// authority, interest-bearing, scaled UI amount, ...) is accepted.
pub fn check_mint_extensions(mint: &AccountInfo) -> Result<()> {
    if *mint.owner == TOKEN_PROGRAM_ID {
        return Ok(());
    }
    let data = mint.try_borrow_data()?;
    if data.len() <= MINT_LEN as usize {
        return Ok(());
    }
    // Token-2022 layout: base mint padded to 165 bytes, account type (1 = Mint), then TLV.
    ensure(
        data.get(TOKEN_ACCOUNT_LEN as usize) == Some(&1),
        BollardError::UnsupportedMint,
    )?;
    let mut at = TOKEN_ACCOUNT_LEN as usize + 1;
    while at + 4 <= data.len() {
        let ty = u16::from_le_bytes([data[at], data[at + 1]]);
        let len = u16::from_le_bytes([data[at + 2], data[at + 3]]) as usize;
        let v = data
            .get(at + 4..at + 4 + len)
            .ok_or(BollardError::UnsupportedMint)?;
        let ok = match ty {
            0 => break,
            // TransferFeeConfig, NonTransferable, ConfidentialTransferFeeConfig.
            1 | 9 | 16 => false,
            // DefaultAccountState: Frozen.
            6 => v.first() != Some(&2),
            // TransferHook: program id (bytes 32..64) must be unset.
            14 => v.get(32..64).is_some_and(|p| p.iter().all(|b| *b == 0)),
            _ => true,
        };
        ensure(ok, BollardError::UnsupportedMint)?;
        at += 4 + len;
    }
    Ok(())
}

/// Create a PDA token account for `mint`, owned by the pool. The size comes
/// from the token program (`GetAccountDataSize`), so Token-2022 mints whose
/// extensions need account-side extensions get room for them.
pub fn create_vault<'info>(
    payer: &AccountInfo<'info>,
    vault: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    pool: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    seeds: &[&[u8]],
) -> Result<()> {
    let program = *token_program.key;
    let space = if program == TOKEN_PROGRAM_ID {
        TOKEN_ACCOUNT_LEN
    } else {
        token_interface::get_account_data_size(
            CpiContext::new(program, GetAccountDataSize { mint: mint.clone() }),
            &[],
        )?
    };
    create_pda_account(payer, vault, space, &program, seeds)?;
    token_interface::initialize_account3(CpiContext::new(
        program,
        InitializeAccount3 {
            account: vault.clone(),
            mint: mint.clone(),
            authority: pool.clone(),
        },
    ))
}

/// Create a share mint at a PDA with mint authority = pool and 6 decimals.
/// Classic SPL Token: no freeze authority. Token-2022 (a gated Fender): the
/// DefaultAccountState extension set to Frozen and freeze authority = pool,
/// which `gate_fender` hands to Token ACL.
pub fn create_share_mint<'info>(
    payer: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    pool: &Pubkey,
    program: &Pubkey,
    seeds: &[&[u8]],
) -> Result<()> {
    let gated = *program == TOKEN_2022_PROGRAM_ID;
    let space = if gated { GATED_MINT_LEN } else { MINT_LEN };
    create_pda_account(payer, mint, space, program, seeds)?;
    if gated {
        // DefaultAccountStateExtension (28) / Initialize (0) / Frozen (2).
        invoke(
            &Instruction {
                program_id: *program,
                accounts: vec![AccountMeta::new(*mint.key, false)],
                data: vec![28, 0, 2],
            },
            &[mint.clone()],
        )?;
    }
    token_interface::initialize_mint2(
        CpiContext::new(*program, InitializeMint2 { mint: mint.clone() }),
        6,
        pool,
        if gated { Some(pool) } else { None },
    )
}

/// Thaw a token account of a mint whose freeze authority is still the pool
/// (the gated Fender escrow, right after it is created).
pub fn thaw_by_pool<'info>(
    program: &Pubkey,
    account: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    pool: &AccountInfo<'info>,
    seeds: &[&[u8]],
) -> Result<()> {
    token_interface::thaw_account(CpiContext::new_with_signer(
        *program,
        ThawAccount {
            account: account.clone(),
            mint: mint.clone(),
            authority: pool.clone(),
        },
        &[seeds],
    ))
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn transfer_inner<'info>(
    token_program: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
    decimals: u8,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            *token_program.key,
            TransferChecked {
                from: from.clone(),
                mint: mint.clone(),
                to: to.clone(),
                authority: authority.clone(),
            },
            signer,
        ),
        amount,
        decimals,
    )
}

/// `transfer_checked` signed by a user.
pub fn transfer_from_user<'info>(
    token_program: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    amount: u64,
    decimals: u8,
) -> Result<()> {
    transfer_inner(
        token_program,
        from,
        mint,
        to,
        authority,
        &[],
        amount,
        decimals,
    )
}

/// `transfer_checked` out of a pool-owned token account, signed by the pool PDA.
pub fn transfer_from_pool<'info>(
    pool: &Account<'info, Pool>,
    token_program: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    amount: u64,
    decimals: u8,
) -> Result<()> {
    let bump = [pool.bump];
    let seeds: &[&[u8]] = &[POOL_SEED, pool.stable_mint.as_ref(), &bump];
    transfer_inner(
        token_program,
        from,
        mint,
        to,
        &pool.to_account_info(),
        &[seeds],
        amount,
        decimals,
    )
}

/// Mint share tokens, signed by the pool (mint authority).
pub fn mint_shares<'info>(
    pool: &Account<'info, Pool>,
    program: &Pubkey,
    mint: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    let bump = [pool.bump];
    let seeds: &[&[u8]] = &[POOL_SEED, pool.stable_mint.as_ref(), &bump];
    token_interface::mint_to(
        CpiContext::new_with_signer(
            *program,
            MintTo {
                mint: mint.clone(),
                to: to.clone(),
                authority: pool.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )
}

/// Burn share tokens held by a user, signed by the user.
pub fn burn_from_user<'info>(
    program: &Pubkey,
    mint: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    token_interface::burn(
        CpiContext::new(
            *program,
            Burn {
                mint: mint.clone(),
                from: from.clone(),
                authority: authority.clone(),
            },
        ),
        amount,
    )
}

/// Burn Senior shares (classic SPL Token) held in the pool's escrow, signed by the pool.
pub fn burn_from_pool<'info>(
    pool: &Account<'info, Pool>,
    mint: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let bump = [pool.bump];
    let seeds: &[&[u8]] = &[POOL_SEED, pool.stable_mint.as_ref(), &bump];
    token_interface::burn(
        CpiContext::new_with_signer(
            TOKEN_PROGRAM_ID,
            Burn {
                mint: mint.clone(),
                from: from.clone(),
                authority: pool.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )
}
