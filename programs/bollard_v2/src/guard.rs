//! Checks that read the instructions sysvar.
//!
//! Durable-nonce guard (the Drift lesson): authority and keeper instructions
//! must not be pre-signable. A durable-nonce transaction always starts with
//! System Program `AdvanceNonceAccount`, so we reject any transaction whose
//! instruction 0 is that call.
//!
//! Report memo check: `post_attestation` needs a top-level Memo instruction in
//! the same transaction whose data hashes (sha256) to `report_hash`.
//!
//! Parses the instructions sysvar directly (layout from
//! solana-instructions-sysvar `serialize_instructions`):
//! `[n u16][offset u16; n]` then per instruction
//! `[num_accounts u16][(flags u8, pubkey [u8;32]); num_accounts][program_id [u8;32]][data_len u16][data]`.

use crate::constants::{ADVANCE_NONCE_IX, IX_SYSVAR, MEMO_PROGRAM_ID, MEMO_V1_PROGRAM_ID};
use crate::error::{ensure, BollardError};
use anchor_lang::prelude::*;
use anchor_lang::solana_program::system_program;

fn read_u16(data: &[u8], at: usize) -> Result<usize> {
    let b = data.get(at..at + 2).ok_or(BollardError::InvalidSysvar)?;
    Ok(u16::from_le_bytes([b[0], b[1]]) as usize)
}

/// Number of top-level instructions in the transaction.
fn ix_count(data: &[u8]) -> Result<usize> {
    let n = read_u16(data, 0)?;
    ensure(n > 0, BollardError::InvalidSysvar)?;
    Ok(n)
}

/// Program id and data of top-level instruction `i`.
fn ix_at(data: &[u8], i: usize) -> Result<(&[u8], &[u8])> {
    let start = read_u16(data, 2 + 2 * i)?;
    let num_accounts = read_u16(data, start)?;
    let pid_at = start + 2 + num_accounts * 33;
    let program_id = data
        .get(pid_at..pid_at + 32)
        .ok_or(BollardError::InvalidSysvar)?;
    let len = read_u16(data, pid_at + 32)?;
    let ix_data = data
        .get(pid_at + 34..pid_at + 34 + len)
        .ok_or(BollardError::InvalidSysvar)?;
    Ok((program_id, ix_data))
}

pub fn forbid_durable_nonce(ix_sysvar: &AccountInfo) -> Result<()> {
    ensure(*ix_sysvar.key == IX_SYSVAR, BollardError::InvalidSysvar)?;
    let data = ix_sysvar.try_borrow_data()?;
    ix_count(&data)?;
    let (program_id, ix_data) = ix_at(&data, 0)?;
    let is_advance_nonce = program_id == system_program::ID.as_ref()
        && ix_data.len() >= 4
        && ix_data[..4] == ADVANCE_NONCE_IX.to_le_bytes();
    ensure(!is_advance_nonce, BollardError::DurableNonceForbidden)?;
    Ok(())
}

/// Fails with `ReportMemoMissing` unless some top-level SPL Memo (v2 or v1)
/// instruction in this transaction carries data whose sha256 is `report_hash`.
pub fn require_report_memo(ix_sysvar: &AccountInfo, report_hash: &[u8; 32]) -> Result<()> {
    ensure(*ix_sysvar.key == IX_SYSVAR, BollardError::InvalidSysvar)?;
    let data = ix_sysvar.try_borrow_data()?;
    for i in 0..ix_count(&data)? {
        let (program_id, ix_data) = ix_at(&data, i)?;
        let is_memo =
            program_id == MEMO_PROGRAM_ID.as_ref() || program_id == MEMO_V1_PROGRAM_ID.as_ref();
        if is_memo && sha256(ix_data) == *report_hash {
            return Ok(());
        }
    }
    Err(BollardError::ReportMemoMissing.into())
}

/// sha256 through the `sol_sha256` syscall (declared here rather than adding
/// a hashing crate).
#[cfg(target_os = "solana")]
fn sha256(bytes: &[u8]) -> [u8; 32] {
    extern "C" {
        fn sol_sha256(vals: *const u8, val_len: u64, hash_result: *mut u8) -> u64;
    }
    let vals: &[&[u8]] = &[bytes];
    let mut out = [0u8; 32];
    // SAFETY: `vals` is a valid slice of byte slices and `out` has room for 32 bytes.
    unsafe {
        sol_sha256(
            vals.as_ptr() as *const u8,
            vals.len() as u64,
            out.as_mut_ptr(),
        );
    }
    out
}

/// Host builds (IDL generation, the test crate's view of this library) never
/// run instruction handlers; those execute only in the SBF program.
#[cfg(not(target_os = "solana"))]
fn sha256(_bytes: &[u8]) -> [u8; 32] {
    unreachable!("sha256 runs only inside the on-chain program")
}
