use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::FenderGated;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;
use anchor_spl::token_2022::ID as TOKEN_2022_PROGRAM_ID;

/// Token ACL instruction discriminators (one byte) and the gate's SetupExtraMetas.
const ACL_CREATE_CONFIG: u8 = 0;
const ACL_TOGGLE_PERMISSIONLESS: u8 = 8;
const GATE_SETUP_EXTRA_METAS: u8 = 4;

#[derive(Accounts)]
pub struct GateFender<'info> {
    /// Risk Council: pays for the Token ACL config and the gate's extra metas.
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(has_one = authority @ BollardError::Unauthorized, has_one = fender_mint)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: the pool's gated Fender mint (Token-2022), checked by `has_one`.
    #[account(mut)]
    pub fender_mint: UncheckedAccount<'info>,
    /// CHECK: Token ACL MintConfig PDA `["MINT_CONFIG", fender_mint]`; Token ACL
    /// and the gate verify the address.
    #[account(mut)]
    pub mint_config: UncheckedAccount<'info>,
    /// CHECK: the gate's thaw extra-metas PDA `["thaw_extra_account_metas",
    /// fender_mint]`; the gate verifies the address.
    #[account(mut)]
    pub extra_metas: UncheckedAccount<'info>,
    /// CHECK: Token ACL program, address checked.
    #[account(address = TOKEN_ACL_ID)]
    pub token_acl_program: UncheckedAccount<'info>,
    /// CHECK: Token ACL reference allow/block-list gate, address checked.
    #[account(address = ACL_GATE_ID)]
    pub gate_program: UncheckedAccount<'info>,
    /// CHECK: Token-2022, address checked.
    #[account(address = TOKEN_2022_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Put a gated pool's Fender mint under Token ACL, so only allowlisted wallets
/// can hold Fender. The first call (while the pool PDA is still the mint's
/// freeze authority) runs Token ACL `CreateConfig` with the reference gate as
/// gating program, which moves the freeze authority to the MintConfig PDA and
/// records the pool as the config's authority, then enables permissionless
/// thaw (permissionless freeze stays off). Every call then runs the gate's
/// `SetupExtraMetas`, so the Fender thaw checks exactly the lists passed.
///
/// Remaining accounts: 1 to 5 gate `ListConfig` accounts (Allow mode for an
/// allowlist). The lists' own authority (the council or a KYC operator) adds
/// and removes wallets directly in the gate program.
pub fn handle_gate_fender<'info>(ctx: Context<'info, GateFender<'info>>) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let a = &ctx.accounts;
    ensure(
        a.pool.fender_token_program == TOKEN_2022_PROGRAM_ID,
        BollardError::InvalidState,
    )?;
    let lists = ctx.remaining_accounts;
    ensure(
        !lists.is_empty() && lists.len() <= 5,
        BollardError::InvalidParams,
    )?;
    let bump = [a.pool.bump];
    let seeds: &[&[u8]] = &[POOL_SEED, a.pool.stable_mint.as_ref(), &bump];
    let pool = a.pool.to_account_info();
    let payer = a.authority.to_account_info();
    let mint = a.fender_mint.to_account_info();
    let config = a.mint_config.to_account_info();
    let system = a.system_program.to_account_info();
    let token = a.token_program.to_account_info();
    let acl = a.token_acl_program.to_account_info();

    if *config.owner != TOKEN_ACL_ID {
        let mut data = vec![ACL_CREATE_CONFIG];
        data.extend_from_slice(ACL_GATE_ID.as_ref());
        invoke_signed(
            &Instruction {
                program_id: TOKEN_ACL_ID,
                accounts: vec![
                    AccountMeta::new(*payer.key, true),
                    AccountMeta::new_readonly(*pool.key, true),
                    AccountMeta::new(*mint.key, false),
                    AccountMeta::new(*config.key, false),
                    AccountMeta::new_readonly(*system.key, false),
                    AccountMeta::new_readonly(*token.key, false),
                ],
                data,
            },
            &[
                payer.clone(),
                pool.clone(),
                mint.clone(),
                config.clone(),
                system.clone(),
                token.clone(),
                acl.clone(),
            ],
            &[seeds],
        )?;
        // TogglePermissionlessInstructions { freeze: false, thaw: true }.
        invoke_signed(
            &Instruction {
                program_id: TOKEN_ACL_ID,
                accounts: vec![
                    AccountMeta::new_readonly(*pool.key, true),
                    AccountMeta::new(*config.key, false),
                ],
                data: vec![ACL_TOGGLE_PERMISSIONLESS, 0, 1],
            },
            &[pool.clone(), config.clone(), acl],
            &[seeds],
        )?;
    }

    let metas = a.extra_metas.to_account_info();
    let mut accounts = vec![
        AccountMeta::new_readonly(*pool.key, true),
        AccountMeta::new(*payer.key, true),
        AccountMeta::new_readonly(*config.key, false),
        AccountMeta::new_readonly(*mint.key, false),
        AccountMeta::new(*metas.key, false),
        AccountMeta::new_readonly(*system.key, false),
    ];
    let mut infos = vec![pool, payer, config, mint, metas, system];
    for l in lists {
        accounts.push(AccountMeta::new_readonly(*l.key, false));
        infos.push(l.clone());
    }
    infos.push(a.gate_program.to_account_info());
    invoke_signed(
        &Instruction {
            program_id: ACL_GATE_ID,
            accounts,
            data: vec![GATE_SETUP_EXTRA_METAS],
        },
        &infos,
        &[seeds],
    )?;
    emit!(FenderGated {
        pool: a.pool.key(),
        mint: a.fender_mint.key(),
        lists: lists.len() as u8,
    });
    Ok(())
}
