use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::ShareMetadataSet;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

/// Token Metadata instruction discriminators (one byte, Borsh enum index).
const CREATE_METADATA_ACCOUNT_V3: u8 = 33;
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

/// Borsh `DataV2 { name, symbol, uri, seller_fee_basis_points: 0, creators: None,
/// collection: None, uses: None }`, written by hand to avoid the mpl crate.
fn push_data_v2(out: &mut Vec<u8>, name: &str, symbol: &str, uri: &str) {
    for s in [name, symbol, uri] {
        out.extend_from_slice(&(s.len() as u32).to_le_bytes());
        out.extend_from_slice(s.as_bytes());
    }
    out.extend_from_slice(&[0, 0, 0, 0, 0]);
}

/// Creates the share mint's Metaplex metadata, or updates its name, symbol and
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

    let mut data = Vec::with_capacity(20 + name.len() + symbol.len() + uri.len());
    let accounts = if exists {
        // UpdateMetadataAccountV2 { data: Some(DataV2), new_update_authority: None,
        // primary_sale_happened: None, is_mutable: None }
        data.extend_from_slice(&[UPDATE_METADATA_ACCOUNT_V2, 1]);
        push_data_v2(&mut data, &name, &symbol, &uri);
        data.extend_from_slice(&[0, 0, 0]);
        vec![
            AccountMeta::new(*metadata.key, false),
            AccountMeta::new_readonly(*authority.key, true),
        ]
    } else {
        // CreateMetadataAccountV3 { data: DataV2, is_mutable: true, collection_details: None }
        data.push(CREATE_METADATA_ACCOUNT_V3);
        push_data_v2(&mut data, &name, &symbol, &uri);
        data.extend_from_slice(&[1, 0]);
        vec![
            AccountMeta::new(*metadata.key, false),
            AccountMeta::new_readonly(mint, false),
            // Mint authority (pool PDA), payer, update authority, system program.
            AccountMeta::new_readonly(*pool.key, true),
            AccountMeta::new(*authority.key, true),
            AccountMeta::new_readonly(*authority.key, true),
            AccountMeta::new_readonly(a.system_program.key(), false),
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
