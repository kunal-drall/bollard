use crate::constants::*;
use crate::error::{ensure, BollardError};
use crate::events::RoleRemoved;
use crate::guard::forbid_durable_nonce;
use crate::state::*;
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct RemoveRole<'info> {
    pub authority: Signer<'info>,
    #[account(mut, dup, has_one = authority @ BollardError::Unauthorized)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: instructions sysvar, address checked.
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
}

/// The council clears the guardian (`role` 0) or the Harbormaster (1) at once,
/// with no timelock: removing a role only takes powers away, so it is a
/// tightening. The role is set to the default key, which no one can sign for.
/// A new holder is appointed later through a timelocked SetGuardian or
/// SetHarbormaster. Bumps the pool's `version`, so every Pool-kind change
/// queued before the removal fails with `ChangeStale`.
pub fn handle_remove_role(ctx: Context<RemoveRole>, role: u8) -> Result<()> {
    forbid_durable_nonce(&ctx.accounts.instructions)?;
    let pool_key = ctx.accounts.pool.key();
    let pool = &mut ctx.accounts.pool;
    let field = match role {
        ROLE_GUARDIAN => &mut pool.guardian,
        ROLE_HARBORMASTER => &mut pool.harbormaster,
        _ => return Err(BollardError::InvalidParams.into()),
    };
    let removed = *field;
    ensure(removed != Pubkey::default(), BollardError::InvalidState)?;
    *field = Pubkey::default();
    pool.version = pool.version.wrapping_add(1);
    emit!(RoleRemoved {
        pool: pool_key,
        role,
        removed,
    });
    Ok(())
}
