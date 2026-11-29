//! Solana Attestation Service (SAS) credential check for deposits.
//!
//! An SAS `Attestation` account (owner `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`,
//! PDA `["attestation", credential, schema, nonce]`) is parsed by hand, following
//! `program/src/state/attestation.rs` in solana-foundation/solana-attestation-service:
//! `[0]` discriminator (2 = Attestation), `[1..33]` nonce (the subject wallet),
//! `[33..65]` credential, `[65..97]` schema, `[97..101]` data length (u32 LE),
//! then the data, `signer [32]`, `expiry i64` (0 = never) and `token_account [32]`.
//!
//! Revocation in SAS is `close_attestation`, which deletes the account, so a
//! revoked credential fails the owner check here.

use crate::constants::{SAS_ATTESTATION_DISC, SAS_ATTESTATION_SEED, SAS_PROGRAM_ID};
use crate::error::{ensure, BollardError};
use crate::state::Pool;
use anchor_lang::prelude::*;

/// Passes when the pool requires no schema for `tranche`; otherwise `info` must be
/// the attestation of `pool.credential` and that schema for `subject`, unexpired.
pub fn require_credential(
    info: Option<&AccountInfo>,
    pool: &Pool,
    tranche: u8,
    subject: &Pubkey,
    now: i64,
) -> Result<()> {
    let schema = pool.schema_for(tranche);
    if schema == Pubkey::default() {
        return Ok(());
    }
    let info = info.ok_or(BollardError::InvalidCredential)?;
    ensure(*info.owner == SAS_PROGRAM_ID, BollardError::InvalidCredential)?;
    let (expected, _) = Pubkey::find_program_address(
        &[
            SAS_ATTESTATION_SEED,
            pool.credential.as_ref(),
            schema.as_ref(),
            subject.as_ref(),
        ],
        &SAS_PROGRAM_ID,
    );
    ensure(*info.key == expected, BollardError::InvalidCredential)?;
    let d = info.try_borrow_data()?;
    ensure(
        d.len() >= 101
            && d[0] == SAS_ATTESTATION_DISC
            && d[1..33] == subject.as_ref()[..]
            && d[33..65] == pool.credential.as_ref()[..]
            && d[65..97] == schema.as_ref()[..],
        BollardError::InvalidCredential,
    )?;
    let len = u32::from_le_bytes(d[97..101].try_into().unwrap()) as usize;
    let at = 101usize.saturating_add(len).saturating_add(32);
    let expiry = d
        .get(at..at + 8)
        .map(|b| i64::from_le_bytes(b.try_into().unwrap()))
        .ok_or(BollardError::InvalidCredential)?;
    ensure(expiry == 0 || now < expiry, BollardError::CredentialExpired)
}
