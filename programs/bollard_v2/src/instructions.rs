pub mod activate_line;
pub mod add_collateral_asset;
pub mod approve_line;
pub mod cancel_change;
pub mod claim_redeem;
pub mod close_line;
pub mod council_restore;
pub mod crank;
pub mod declare_default;
pub mod deposit;
pub mod draw;
pub mod execute_change;
pub mod gate_fender;
pub mod initialize_pool;
pub mod mark_recovery;
pub mod open_line;
pub mod post_attestation;
pub mod post_collateral;
pub mod process_epoch;
pub mod queue_change;
pub mod record_recovery;
pub mod redeem;
pub mod remove_role;
pub mod repay;
pub mod request_line;
pub mod request_redeem;
pub mod set_paused;
pub mod set_share_metadata;
pub mod tighten;
pub mod tighten_asset;
pub mod unlock_fender;
pub mod withdraw_collateral;
pub mod withdraw_fees;

pub use activate_line::*;
pub use add_collateral_asset::*;
pub use approve_line::*;
pub use cancel_change::*;
pub use claim_redeem::*;
pub use close_line::*;
pub use council_restore::*;
pub use crank::*;
pub use declare_default::*;
pub use deposit::*;
pub use draw::*;
pub use execute_change::*;
pub use gate_fender::*;
pub use initialize_pool::*;
pub use mark_recovery::*;
pub use open_line::*;
pub use post_attestation::*;
pub use post_collateral::*;
pub use process_epoch::*;
pub use queue_change::*;
pub use record_recovery::*;
pub use redeem::*;
pub use remove_role::*;
pub use repay::*;
pub use request_line::*;
pub use request_redeem::*;
pub use set_paused::*;
pub use set_share_metadata::*;
pub use tighten::*;
pub use tighten_asset::*;
pub use unlock_fender::*;
pub use withdraw_collateral::*;
pub use withdraw_fees::*;

use crate::error::{ensure, BollardError};
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke;
use anchor_spl::associated_token;

/// Deserialize a program-owned account passed without a typed wrapper
/// (owner and discriminator checked).
pub fn load<T: AccountDeserialize>(info: &AccountInfo, err: BollardError) -> Result<T> {
    ensure(*info.owner == crate::ID, err)?;
    let data = info.try_borrow_data()?;
    T::try_deserialize(&mut &data[..]).map_err(|_| err.into())
}

/// Write back an account loaded with `load` (discriminator included).
pub fn store<T: AccountSerialize>(info: &AccountInfo, value: &T) -> Result<()> {
    let mut data = info.try_borrow_mut_data()?;
    let mut out: &mut [u8] = &mut data;
    value.try_serialize(&mut out)
}

/// Associated token account `CreateIdempotent` (verifies address, owner and mint).
pub fn create_ata_idempotent<'info>(
    payer: &AccountInfo<'info>,
    ata: &AccountInfo<'info>,
    owner: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    system_program: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
) -> Result<()> {
    invoke(
        &Instruction {
            program_id: associated_token::ID,
            accounts: vec![
                AccountMeta::new(*payer.key, true),
                AccountMeta::new(*ata.key, false),
                AccountMeta::new_readonly(*owner.key, false),
                AccountMeta::new_readonly(*mint.key, false),
                AccountMeta::new_readonly(*system_program.key, false),
                AccountMeta::new_readonly(*token_program.key, false),
            ],
            data: vec![1], // CreateIdempotent
        },
        &[
            payer.clone(),
            ata.clone(),
            owner.clone(),
            mint.clone(),
            system_program.clone(),
            token_program.clone(),
        ],
    )?;
    Ok(())
}

/// Next account from a remaining-accounts group, or `ValuationIncomplete`.
pub fn next_account<'a, 'info>(
    accs: &'a [AccountInfo<'info>],
    i: &mut usize,
) -> Result<&'a AccountInfo<'info>> {
    let info = accs.get(*i).ok_or(BollardError::ValuationIncomplete)?;
    *i += 1;
    Ok(info)
}
