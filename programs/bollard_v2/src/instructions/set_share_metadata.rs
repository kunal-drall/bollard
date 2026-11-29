use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::ShareMetadataSet;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

/// Token Metadata instruction discriminators (one byte, Borsh enum index).
/// `Create` (V1) is used rather than the legacy `CreateMetadataAccountV3`,
/// which Token Metadata refuses for Token-2022 mints (a gated Fender).
const CREATE: u8 = 42;
const UPDATE_METADATA_ACCOUNT_V2: u8 = 15;

#[derive(Accounts)]
pub struct SetShareMetadata<'info> {
    /// Risk Council: pays for the metadata account and becomes its update authority.
    #[account(mut)]
    pub authority: Signer<'info>,
    /// Mint authority of both share mints; signs the Metaplex CPI as a PDA.
    #[account(has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    /// The pool's Senior (tranche 0) or Fender (tranche 1) mint.
    /// CHECK: matched against `tranche` and the pool in the handler.
    pub share_mint: UncheckedAccount<'info>,
    /// Metaplex metadata PDA of `share_mint`, created or updated by Token Metadata.
    /// CHECK: address checked by seeds; Token Metadata validates its contents.
    #[account(
        mut,
        seeds = [METADATA_SEED, TOKEN_METADATA_ID.as_ref(), share_mint.key().as_ref()],
        seeds::program = TOKEN_METADATA_ID,
        bump
    )]
    pub metadata: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    /// CHECK: Metaplex Token Metadata program, address checked.
    #[account(address = TOKEN_METADATA_ID)]
    pub token_metadata_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Borsh `name, symbol, uri, seller_fee_basis_points: 0, creators: None`, the
/// head shared by `DataV2` and `AssetData`, written by hand to avoid the mpl crate.
fn push_strings(out: &mut Vec<u8>, name: &str, symbol: &str, uri: &str) {
    for s in [name, symbol, uri] {
        out.extend_from_slice(&(s.len() as u32).to_le_bytes());
        out.extend_from_slice(s.as_bytes());
    }
    out.extend_from_slice(&[0, 0, 0]);
}

/// Creates the share mint's Metaplex metadata (Token Metadata `Create`, token
/// standard Fungible, either token program), or updates its name, symbol and
/// URI if it already exists. The pool PDA signs as mint authority; the pool
/// authority is the update authority. Nonce-guarded.
pub fn handle_set_share_metadata(
    ctx: Context<SetShareMetadata>,
    tranche: u8,
    name: String,
    symbol: String,
    uri: String,
) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let a = &ctx.accounts;
    let mint = a.share_mint.key();
    ensure(
        a.pool.tranche_mint(tranche) == Some(mint),
        BollardError::InvalidTranche,
    )?;
    ensure(
        name.len() <= MAX_NAME_LEN && symbol.len() <= MAX_SYMBOL_LEN && uri.len() <= MAX_URI_LEN,
        BollardError::InvalidParams,
    )?;

    let metadata = a.metadata.to_account_info();
    let authority = a.authority.to_account_info();
    let pool = a.pool.to_account_info();
    let exists = *metadata.owner == TOKEN_METADATA_ID && !metadata.data_is_empty();

    let mut data = Vec::with_capacity(24 + name.len() + symbol.len() + uri.len());
    let accounts = if exists {
        // UpdateMetadataAccountV2 { data: Some(DataV2 { .., collection: None, uses: None }),
        // new_update_authority: None, primary_sale_happened: None, is_mutable: None }.
        // The mint is not passed, so this legacy instruction also works for Token-2022.
        data.extend_from_slice(&[UPDATE_METADATA_ACCOUNT_V2, 1]);
        push_strings(&mut data, &name, &symbol, &uri);
        data.extend_from_slice(&[0, 0, 0, 0, 0]);
        vec![
            AccountMeta::new(*metadata.key, false),
            AccountMeta::new_readonly(*authority.key, true),
        ]
    } else {
        // Create(V1 { AssetData { .., primary_sale_happened: false, is_mutable: true,
        // token_standard: Fungible, collection, uses, collection_details, rule_set: None },
        // decimals: None, print_supply: None }).
        data.extend_from_slice(&[CREATE, 0]);
        push_strings(&mut data, &name, &symbol, &uri);
        data.extend_from_slice(&[0, 1, 2, 0, 0, 0, 0, 0, 0]);
        // Optional accounts (master edition, token program) are passed as the
        // Token Metadata program id, which means "none".
        vec![
            AccountMeta::new(*metadata.key, false),
            AccountMeta::new_readonly(TOKEN_METADATA_ID, false),
            AccountMeta::new_readonly(mint, false),
            // Mint authority (pool PDA), payer, update authority.
            AccountMeta::new_readonly(*pool.key, true),
            AccountMeta::new(*authority.key, true),
            AccountMeta::new_readonly(*authority.key, true),
            AccountMeta::new_readonly(a.system_program.key(), false),
            AccountMeta::new_readonly(IX_SYSVAR, false),
            AccountMeta::new_readonly(TOKEN_METADATA_ID, false),
        ]
    };
    let ix = Instruction {
        program_id: TOKEN_METADATA_ID,
        accounts,
        data,
    };
    let bump = [a.pool.bump];
    let seeds: &[&[u8]] = &[POOL_SEED, a.pool.stable_mint.as_ref(), &bump];
    invoke_signed(
        &ix,
        &[
            metadata,
            a.share_mint.to_account_info(),
            pool,
            authority,
            a.system_program.to_account_info(),
            a.instructions.to_account_info(),
            a.token_metadata_program.to_account_info(),
        ],
        &[seeds],
    )?;

    emit!(ShareMetadataSet {
        pool: a.pool.key(),
        mint,
        tranche,
        created: !exists,
    });
    Ok(())
}
