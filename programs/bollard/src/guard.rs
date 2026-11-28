//! Durable-nonce guard (the Drift lesson): authority and keeper instructions
//! must not be pre-signable. A durable-nonce transaction always starts with
//! System Program `AdvanceNonceAccount`, so we reject any transaction whose
//! instruction 0 is that call.
//!
//! Parses the instructions sysvar directly (layout from
//! solana-instructions-sysvar `serialize_instructions`):
//! `[n u16][offset u16; n]` then per instruction
//! `[num_accounts u16][(flags u8, pubkey [u8;32]); num_accounts][program_id [u8;32]][data_len u16][data]`.

use crate::constants::{ADVANCE_NONCE_IX, IX_SYSVAR};
use crate::error::{ensure, BollardError};
use anchor_lang::prelude::*;
use anchor_lang::solana_program::system_program;

fn read_u16(data: &[u8], at: usize) -> Result<usize> {
    let b = data.get(at..at + 2).ok_or(BollardError::InvalidSysvar)?;
    Ok(u16::from_le_bytes([b[0], b[1]]) as usize)
}

pub fn forbid_durable_nonce(ix_sysvar: &AccountInfo) -> Result<()> {
    ensure(*ix_sysvar.key == IX_SYSVAR, BollardError::InvalidSysvar)?;
    let data = ix_sysvar.try_borrow_data()?;
    let n = read_u16(&data, 0)?;
    ensure(n > 0, BollardError::InvalidSysvar)?;
    let start = read_u16(&data, 2)?;
    let num_accounts = read_u16(&data, start)?;
    let pid_at = start + 2 + num_accounts * 33;
    let program_id = data
        .get(pid_at..pid_at + 32)
        .ok_or(BollardError::InvalidSysvar)?;
    let len = read_u16(&data, pid_at + 32)?;
    let ix_data = data
        .get(pid_at + 34..pid_at + 34 + len)
        .ok_or(BollardError::InvalidSysvar)?;
    let is_advance_nonce = program_id == system_program::ID.as_ref()
        && ix_data.len() >= 4
        && ix_data[..4] == ADVANCE_NONCE_IX.to_le_bytes();
    ensure(!is_advance_nonce, BollardError::DurableNonceForbidden)?;
    Ok(())
}
