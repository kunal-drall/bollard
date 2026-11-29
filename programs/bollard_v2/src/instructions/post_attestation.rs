use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::AttestationPosted;
use crate::guard::{forbid_durable_nonce, require_report_memo};
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct PostAttestation<'info> {
    pub harbormaster: Signer<'info>,
    #[account(mut, dup, has_one = harbormaster @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, dup, has_one = pool)]
    pub line: Box<Account<'info, Line>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// `report_hash` is the sha256 of the report JSON the Harbormaster carries in
/// the same transaction's Memo. The program checks that such a Memo is present
/// (`ReportMemoMissing` otherwise) and records the hash; it does not parse the JSON.
pub fn handle_post_attestation(
    ctx: Context<PostAttestation>,
    equity: u64,
    report_hash: [u8; 32],
) -> Result<()> {
    // A pre-signed attestation could be replayed later as if fresh.
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    require_report_memo(&ctx.accounts.instructions, &report_hash)?;
    let now = now()?;
    let key = ctx.accounts.line.key();
    let pool = &mut ctx.accounts.pool;
    let line = &mut ctx.accounts.line;
    ensure(!line.is_closed_out(), BollardError::InvalidState)?;
    pool.accrue(now)?;
    line.accrue(pool, now)?;

    line.last_attestation = now;
    line.last_equity = equity;
    line.last_report_hash = report_hash;
    emit!(AttestationPosted {
        line: key,
        equity,
        report_hash,
        at: now,
    });

    if line.frozen_by == FreezeReason::StaleData {
        line.frozen_by = FreezeReason::None;
        if line.state == LineState::Frozen {
            line.transition(key, LineState::Active, now);
        }
    }
    Ok(())
}
