use crate::constants::*;
use crate::error::BollardError;
use crate::events::{LineStateChanged, LossRebooked};
use crate::math;
use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Pool {
    /// Risk Council.
    pub authority: Pubkey,
    /// May pause deposits and draws, nothing else.
    pub guardian: Pubkey,
    /// Keeper key: attest and tighten only.
    pub harbormaster: Pubkey,
    pub usdc_mint: Pubkey,
    pub cash_vault: Pubkey,
    pub senior_mint: Pubkey,
    pub fender_mint: Pubkey,
    /// Senior's accrued claim in USDC base units.
    pub senior_claim: u64,
    pub senior_last_accrual: i64,
    pub total_principal_out: u64,
    pub interest_receivable: u64,
    /// Protocol fees held inside the cash vault, excluded from pool value.
    pub fees_owed: u64,
    pub expected_loss: u64,
    pub senior_target_bps: u16,
    pub protocol_fee_bps: u16,
    pub buffer_bps: u16,
    pub min_fender_bps: u16,
    pub max_attestation_age: i64,
    pub loosen_timelock: i64,
    pub cure_window: i64,
    pub line_count: u32,
    pub change_count: u32,
    pub paused_deposits: bool,
    pub paused_draws: bool,
    pub bump: u8,
    pub cash_bump: u8,
    pub senior_bump: u8,
    pub fender_bump: u8,
}

impl Pool {
    /// Accrue Senior's target yield into `senior_claim`. The timestamp only
    /// advances when something accrued, so frequent touches never lose time.
    pub fn accrue(&mut self, now: i64) -> Result<()> {
        let dt = now - self.senior_last_accrual;
        if dt <= 0 {
            return Ok(());
        }
        let inc = math::accrued(self.senior_claim, self.senior_target_bps, dt)?;
        if inc > 0 || self.senior_claim == 0 {
            self.senior_claim = self
                .senior_claim
                .checked_add(inc)
                .ok_or(BollardError::MathOverflow)?;
            self.senior_last_accrual = now;
        }
        Ok(())
    }

    pub fn value(&self, cash: u64) -> u64 {
        math::pool_value(
            cash,
            self.fees_owed,
            self.total_principal_out,
            self.interest_receivable,
            self.expected_loss,
        )
    }

    /// Cash that is not owed to the protocol.
    pub fn free_cash(&self, cash: u64) -> u64 {
        cash.saturating_sub(self.fees_owed)
    }

    pub fn tranche_mint(&self, tranche: u8) -> Option<Pubkey> {
        match tranche {
            TRANCHE_SENIOR => Some(self.senior_mint),
            TRANCHE_FENDER => Some(self.fender_mint),
            _ => None,
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum LineState {
    Approved,
    Active,
    Frozen,
    Called,
    Delinquent,
    Defaulted,
    Closed,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum FreezeReason {
    None,
    StaleData,
    Harbormaster,
    Council,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum ChangeKind {
    RaiseLimit,
    RestoreFactor,
}

#[account]
#[derive(InitSpace)]
pub struct Line {
    pub pool: Pubkey,
    pub borrower: Pubkey,
    /// The only owner allowed to receive drawn USDC.
    pub draw_wallet: Pubkey,
    pub id: u32,
    /// UTF-8 display name, zero padded.
    pub label: [u8; 32],
    /// SWL (safe working load).
    pub limit: u64,
    pub avail_factor_bps: u16,
    pub rate_bps: u16,
    pub min_collateral_bps: u16,
    pub call_collateral_bps: u16,
    pub min_equity: u64,
    pub principal: u64,
    pub interest_owed: u64,
    pub last_accrual: i64,
    pub collateral: u64,
    pub state: LineState,
    pub frozen_by: FreezeReason,
    pub activates_at: i64,
    pub maturity: i64,
    pub call_deadline: i64,
    pub delinquent_since: i64,
    pub last_attestation: i64,
    pub last_equity: u64,
    pub last_report_hash: [u8; 32],
    pub booked_loss: u64,
    pub bump: u8,
    pub vault_bump: u8,
}

impl Line {
    pub fn debt(&self) -> u64 {
        self.principal.saturating_add(self.interest_owed)
    }

    pub fn unsecured(&self) -> u64 {
        self.debt().saturating_sub(self.collateral)
    }

    pub fn is_closed_out(&self) -> bool {
        matches!(self.state, LineState::Defaulted | LineState::Closed)
    }

    /// Accrue borrower interest on principal into `interest_owed` and the
    /// pool's `interest_receivable`.
    pub fn accrue(&mut self, pool: &mut Pool, now: i64) -> Result<()> {
        let dt = now - self.last_accrual;
        if dt <= 0 {
            return Ok(());
        }
        let inc = math::accrued(self.principal, self.rate_bps, dt)?;
        if inc > 0 || self.principal == 0 {
            self.interest_owed = self
                .interest_owed
                .checked_add(inc)
                .ok_or(BollardError::MathOverflow)?;
            pool.interest_receivable = pool
                .interest_receivable
                .checked_add(inc)
                .ok_or(BollardError::MathOverflow)?;
            self.last_accrual = now;
        }
        Ok(())
    }

    /// Move to `to`, keeping `frozen_by` consistent, and emit an event.
    pub fn transition(&mut self, line: Pubkey, to: LineState, now: i64) {
        let from = self.state;
        self.state = to;
        if to == LineState::Active {
            self.frozen_by = FreezeReason::None;
        }
        emit!(LineStateChanged {
            line,
            from,
            to,
            frozen_by: self.frozen_by,
            at: now,
        });
    }

    /// The state a cured line returns to: Active, unless a freeze is still
    /// in force, in which case it stays Frozen for the same reason.
    pub fn cured_state(&self) -> LineState {
        if self.frozen_by == FreezeReason::None {
            LineState::Active
        } else {
            LineState::Frozen
        }
    }

    /// After a repayment or collateral top-up: cure a margin call, and shrink
    /// (or release) a booked loss on a delinquent line.
    pub fn after_payment(&mut self, line: Pubkey, pool: &mut Pool, now: i64) -> Result<()> {
        match self.state {
            // Back at or above the minimum ratio (always true once debt is zero).
            LineState::Called
                if math::ratio_at_least(self.collateral, self.debt(), self.min_collateral_bps) =>
            {
                self.call_deadline = 0;
                self.transition(line, self.cured_state(), now);
            }
            LineState::Delinquent => {
                let new_booked = self.booked_loss.min(self.unsecured());
                let released = self.booked_loss - new_booked;
                if released > 0 {
                    pool.expected_loss = pool
                        .expected_loss
                        .checked_sub(released)
                        .ok_or(BollardError::MathOverflow)?;
                    self.booked_loss = new_booked;
                    emit!(LossRebooked {
                        line,
                        booked_loss: new_booked,
                        pool_expected_loss: pool.expected_loss,
                    });
                }
                if self.debt() == 0 {
                    self.call_deadline = 0;
                    self.delinquent_since = 0;
                    self.transition(line, self.cured_state(), now);
                }
            }
            _ => {}
        }
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct PendingChange {
    pub pool: Pubkey,
    pub line: Pubkey,
    pub kind: ChangeKind,
    pub value: u64,
    pub proposer: Pubkey,
    pub eta: i64,
    pub executed: bool,
    pub bump: u8,
}

pub fn now() -> Result<i64> {
    Ok(Clock::get()?.unix_timestamp)
}
