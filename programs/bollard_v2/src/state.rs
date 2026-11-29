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
    /// The pool's stablecoin (classic SPL Token or Token-2022).
    pub stable_mint: Pubkey,
    /// Token program that owns `stable_mint`.
    pub stable_token_program: Pubkey,
    pub cash_vault: Pubkey,
    pub senior_mint: Pubkey,
    pub fender_mint: Pubkey,
    /// Senior shares waiting in the redemption queue.
    pub senior_escrow: Pubkey,
    /// Fender shares still inside their lockup.
    pub fender_escrow: Pubkey,
    /// Token program of the Fender mint: classic SPL Token, or Token-2022 for a
    /// gated pool (DefaultAccountState = Frozen, freeze authority held by Token ACL).
    /// Senior is always classic SPL Token.
    pub fender_token_program: Pubkey,
    /// Solana Attestation Service credential (issuer) whose attestations gate
    /// deposits, and the schemas required for Senior (lender) and Fender
    /// (professional investor) deposits. A zero schema disables that check.
    pub credential: Pubkey,
    pub lender_schema: Pubkey,
    pub professional_schema: Pubkey,
    /// Stable held in the cash vault as booked by the program. Every value and
    /// liquidity formula reads this, never the vault balance, so tokens sent to
    /// the vault directly (donations) change nothing.
    pub cash: u64,
    /// Senior's accrued claim in stable base units.
    pub senior_claim: u64,
    pub senior_last_accrual: i64,
    pub total_principal_out: u64,
    pub interest_receivable: u64,
    /// Protocol fees held inside the cash vault, excluded from pool value.
    pub fees_owed: u64,
    pub expected_loss: u64,
    /// Seized collateral held in recovery vaults: the sum of every asset's
    /// `recovery_value` mark.
    pub recovery_value: u64,
    /// Cash set aside in the cash vault for filled Senior redemptions not yet claimed.
    pub pending_payouts: u64,
    /// Senior shares in `senior_escrow` waiting for an epoch fill.
    pub queued_shares: u64,
    /// The part of `queued_shares` queued into the open epoch. Those shares can
    /// still be cancelled, so they do not count toward `SeniorQueueFirst`; at
    /// processing the unfilled rest rolls over and is committed.
    pub cancellable_shares: u64,
    pub senior_target_bps: u16,
    pub protocol_fee_bps: u16,
    pub buffer_bps: u16,
    pub min_fender_bps: u16,
    /// Reject a Pyth price whose `conf / price` exceeds this.
    pub max_conf_bps: u16,
    pub stable_decimals: u8,
    pub max_attestation_age: i64,
    pub loosen_timelock: i64,
    pub cure_window: i64,
    /// Reject a Pyth price older than this many seconds.
    pub max_price_age: i64,
    /// Senior redemption epoch length in seconds.
    pub epoch_length: i64,
    /// The open epoch ends (and can be processed) at this time.
    pub epoch_ends_at: i64,
    /// Id of the open (not yet processed) epoch.
    pub epoch_id: u32,
    /// Fender shares minted by a deposit stay locked this long.
    pub fender_lockup: i64,
    /// Fender redemption windows: open for `window_length` seconds of every
    /// `window_period`, counted from `window_anchor`. `window_period == 0` means always open.
    pub window_anchor: i64,
    pub window_period: i64,
    pub window_length: i64,
    pub line_count: u32,
    pub change_count: u32,
    pub application_count: u32,
    pub asset_count: u16,
    /// Bumped whenever a governed pool key (authority, guardian, Harbormaster,
    /// credential, schemas) changes. A queued Pool-kind change records it and
    /// fails with `ChangeStale` if it moved.
    pub version: u32,
    pub paused_deposits: bool,
    pub paused_draws: bool,
    pub bump: u8,
    pub cash_bump: u8,
    pub senior_bump: u8,
    pub fender_bump: u8,
    pub senior_escrow_bump: u8,
    pub fender_escrow_bump: u8,
    /// Reserved for later versions (zero).
    pub reserved: [u8; 52],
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

    pub fn book(&self) -> math::PoolBook {
        math::PoolBook {
            cash: self.cash,
            fees_owed: self.fees_owed,
            pending_payouts: self.pending_payouts,
            total_principal_out: self.total_principal_out,
            interest_receivable: self.interest_receivable,
            recovery_value: self.recovery_value,
            expected_loss: self.expected_loss,
        }
    }

    pub fn value(&self) -> u64 {
        math::pool_value(&self.book())
    }

    /// Cash that is neither owed to the protocol nor set aside for filled redemptions.
    pub fn free_cash(&self) -> u64 {
        self.cash
            .saturating_sub(self.fees_owed)
            .saturating_sub(self.pending_payouts)
    }

    /// Free cash that can leave the pool and still keep the buffer.
    pub fn liquidity(&self) -> u64 {
        math::liquidity_above_buffer(
            self.free_cash(),
            self.value(),
            self.buffer_bps,
            self.total_principal_out > 0,
        )
    }

    /// Book stable into (`+`) or out of (`-`) the cash vault.
    pub fn add_cash(&mut self, amount: u64) -> Result<()> {
        self.cash = self
            .cash
            .checked_add(amount)
            .ok_or(BollardError::MathOverflow)?;
        Ok(())
    }

    pub fn sub_cash(&mut self, amount: u64) -> Result<()> {
        self.cash = self
            .cash
            .checked_sub(amount)
            .ok_or(BollardError::InsufficientLiquidity)?;
        Ok(())
    }

    /// Token program that owns the share mint of `tranche`.
    pub fn share_program(&self, tranche: u8) -> Pubkey {
        if tranche == TRANCHE_FENDER {
            self.fender_token_program
        } else {
            anchor_spl::token::ID
        }
    }

    /// The SAS schema a depositor into `tranche` must hold (default = no check).
    pub fn schema_for(&self, tranche: u8) -> Pubkey {
        if tranche == TRANCHE_FENDER {
            self.professional_schema
        } else {
            self.lender_schema
        }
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

/// Every loosening (and every covenant edit, asset listing and role change)
/// waits on the pool's timelock. Kinds 0-6 target a Line, 7-10 a
/// CollateralAsset, and 11-16 the Pool itself (the new key is the change's target).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum ChangeKind {
    /// Line limit to `value` (must raise).
    RaiseLimit,
    /// Line available factor to `value` bps (2_000..=10_000).
    RestoreFactor,
    /// Covenant: minimum collateral ratio to `value` bps (>= call ratio).
    SetMinCollateral,
    /// Covenant: call collateral ratio to `value` bps (<= minimum ratio).
    SetCallCollateral,
    /// Covenant: minimum attested equity to `value`.
    SetMinEquity,
    /// Covenant: maturity to unix time `value`.
    SetMaturity,
    /// Covenant: borrower APR to `value` bps.
    SetRate,
    /// Asset haircut down to `value` bps (must lower).
    LowerHaircut,
    /// Asset max share up to `value` bps (must raise, <= 10_000).
    RaiseMaxShare,
    /// Enable a disabled asset (`value` ignored). New assets start disabled,
    /// so this is how an asset is listed.
    EnableAsset,
    /// Allow par pricing (feed id 0) for a mint other than the pool's stable.
    /// Must execute before EnableAsset can be queued for such an asset.
    AllowPar,
    /// Pool authority (Risk Council) to the target key, e.g. a Squads v4 vault.
    TransferAuthority,
    /// Guardian to the target key.
    SetGuardian,
    /// Harbormaster to the target key.
    SetHarbormaster,
    /// SAS credential to the target key (default = gating off).
    SetCredential,
    /// Senior (lender) schema to the target key (default = no Senior check).
    SetLenderSchema,
    /// Fender (professional investor) schema to the target key (default = no Fender check).
    SetProfessionalSchema,
}

impl ChangeKind {
    pub fn targets_asset(&self) -> bool {
        matches!(
            self,
            ChangeKind::LowerHaircut
                | ChangeKind::RaiseMaxShare
                | ChangeKind::EnableAsset
                | ChangeKind::AllowPar
        )
    }

    /// Role and credential kinds: they change a key on the Pool.
    pub fn targets_pool(&self) -> bool {
        (*self as u8) >= ChangeKind::TransferAuthority as u8
    }
}

/// One collateral asset held by a line. Slots are allocated by `post_collateral`
/// in order and freed when `withdraw_collateral` empties them, so a line holds
/// at most `MAX_POSITIONS` distinct assets at a time.
#[derive(
    AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, PartialEq, Eq, InitSpace, Debug,
)]
pub struct Position {
    /// `Pubkey::default()` for an unused slot.
    pub mint: Pubkey,
    /// Base units held in the vault `["collateral", line, mint]`.
    pub amount: u64,
    pub vault_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Line {
    pub pool: Pubkey,
    pub borrower: Pubkey,
    /// The only owner allowed to receive drawn stablecoins.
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
    pub positions: [Position; 4],
    /// Collateral value (haircut, concentration-capped) at the last valuation, in
    /// stable base units. Informational: every check recomputes it from the oracle.
    pub collateral_value: u64,
    pub valued_at: i64,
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
    /// Application this line was approved from (default when opened directly).
    pub application: Pubkey,
    /// Bumped whenever a governed line field (limit, factor, covenants, rate)
    /// changes, by `tighten` or `execute_change`. See `PendingChange.version`.
    pub version: u32,
    pub bump: u8,
}

impl Line {
    pub fn debt(&self) -> u64 {
        self.principal.saturating_add(self.interest_owed)
    }

    pub fn is_closed_out(&self) -> bool {
        matches!(self.state, LineState::Defaulted | LineState::Closed)
    }

    pub fn slot_of(&self, mint: &Pubkey) -> Option<usize> {
        self.positions.iter().position(|p| p.mint == *mint)
    }

    pub fn has_collateral(&self) -> bool {
        self.positions.iter().any(|p| p.amount > 0)
    }

    /// Record a fresh valuation.
    pub fn set_value(&mut self, value: u64, now: i64) {
        self.collateral_value = value;
        self.valued_at = now;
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

    /// After a repayment, a collateral top-up or a fresh valuation: cure a margin
    /// call, and shrink (or release) a booked loss on a delinquent line.
    /// `value` is the collateral value when the caller passed valuation accounts;
    /// without it only a zero debt can cure or release.
    pub fn after_payment(
        &mut self,
        line: Pubkey,
        pool: &mut Pool,
        now: i64,
        value: Option<u64>,
    ) -> Result<()> {
        let debt = self.debt();
        let covered = debt == 0
            || value.is_some_and(|v| math::ratio_at_least(v, debt, self.min_collateral_bps));
        match self.state {
            LineState::Called if covered => {
                self.call_deadline = 0;
                self.transition(line, self.cured_state(), now);
            }
            LineState::Delinquent => {
                // Without a valuation the loss can still never exceed the debt.
                let unsecured = match value {
                    Some(v) => debt.saturating_sub(v),
                    None => self.booked_loss.min(debt),
                };
                let new_booked = self.booked_loss.min(unsecured);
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
                if debt == 0 {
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
    /// The Line (kinds 0-6) or CollateralAsset (kinds 7-10) the change applies
    /// to, or the new key for the Pool kinds (11-16).
    pub target: Pubkey,
    pub kind: ChangeKind,
    pub value: u64,
    /// The target field's value when queued (numeric kinds). `execute_change`
    /// fails with `ChangeStale` if it has moved since.
    pub from: u64,
    /// The same for the Pool kinds: the key being replaced.
    pub from_key: Pubkey,
    /// The target's `version` when queued (the Line, the CollateralAsset, or the
    /// Pool for kinds 11-16). Any later change to the target's governed fields
    /// bumps it, and `execute_change` then fails with `ChangeStale`, so a stale
    /// change never comes back even if the field returns to `from`.
    pub version: u32,
    pub proposer: Pubkey,
    pub eta: i64,
    pub executed: bool,
    pub cancelled: bool,
    pub bump: u8,
}

/// Per-pool collateral registry entry, PDA `["collateral_asset", pool, mint]`.
#[account]
#[derive(InitSpace)]
pub struct CollateralAsset {
    pub pool: Pubkey,
    pub mint: Pubkey,
    /// Token program that owns `mint` (classic SPL Token or Token-2022).
    pub token_program: Pubkey,
    /// Pyth price feed id. All zeros: priced at par (1 token = 1 stable token), no oracle.
    pub feed_id: [u8; 32],
    pub decimals: u8,
    /// Value counted = oracle value x (10_000 - haircut_bps) / 10_000.
    pub haircut_bps: u16,
    /// Cap on this asset's share of one line's collateral value.
    pub max_share_bps: u16,
    /// Disabled assets cannot be posted (they keep their value).
    pub enabled: bool,
    /// Where seized collateral goes on default: the pool's cash vault for the
    /// stable mint itself, otherwise the PDA token account `["recovery", pool, mint]`.
    pub recovery_vault: Pubkey,
    /// Seized tokens held in `recovery_vault`, not yet sold.
    pub recovery_amount: u64,
    /// Their mark (part of `pool.recovery_value`): `min(recovery_book, value now
    /// at recovery_haircut_bps)`, moved both ways by `mark_recovery` and `record_recovery`.
    pub recovery_value: u64,
    /// Their book: the value booked at seizure, less the share of it released by sales.
    pub recovery_book: u64,
    /// Haircut in force when the tokens now held were seized (the lowest one if
    /// several seizures are pooled). Marks and sale floors use it, not the
    /// asset's current haircut, so a later tightening cannot cheapen a sale.
    pub recovery_haircut_bps: u16,
    /// Par pricing approved for a non-stable mint (`AllowPar`).
    pub par_allowed: bool,
    /// Bumped whenever haircut, max share, enabled or par_allowed changes (by
    /// `tighten_asset` or `execute_change`). See `PendingChange.version`.
    pub version: u32,
    pub bump: u8,
    pub recovery_bump: u8,
}

impl CollateralAsset {
    pub fn is_par(&self) -> bool {
        self.feed_id == [0u8; 32]
    }

    /// True when valuing this asset needs a Pyth price account. Disabled
    /// assets are still valued (disabling only stops new posts).
    pub fn needs_price(&self) -> bool {
        !self.is_par()
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum ApplicationStatus {
    Pending,
    Approved,
    Rejected,
}

/// Terms a borrower asks for (`request_line`) or the council opens directly (`open_line`).
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub struct LineTerms {
    pub draw_wallet: Pubkey,
    pub label: [u8; 32],
    pub limit: u64,
    pub rate_bps: u16,
    pub min_collateral_bps: u16,
    pub call_collateral_bps: u16,
    pub min_equity: u64,
    pub maturity: i64,
}

/// A borrower's on-chain line application, PDA `["application", pool, id u32 LE]`.
#[account]
#[derive(InitSpace)]
pub struct LineApplication {
    pub pool: Pubkey,
    pub borrower: Pubkey,
    pub id: u32,
    pub terms: LineTerms,
    pub status: ApplicationStatus,
    /// The line opened from this application (default until approved).
    pub line: Pubkey,
    pub created_at: i64,
    pub decided_at: i64,
    pub bump: u8,
}

/// Result of one processed redemption epoch, PDA `["epoch", pool, id u32 LE]`.
/// Created only for epochs that had shares queued.
#[account]
#[derive(InitSpace)]
pub struct Epoch {
    pub pool: Pubkey,
    pub id: u32,
    /// Senior shares queued when the epoch was processed (new requests plus rolled remainders).
    pub requested_shares: u64,
    /// Shares filled (burned) pro rata across every queued request.
    pub filled_shares: u64,
    /// Stable set aside for the filled shares.
    pub payout: u64,
    /// Senior value and supply at processing (the epoch NAV is value / supply).
    pub senior_value: u64,
    pub senior_supply: u64,
    pub processed_at: i64,
    pub bump: u8,
}

/// A lender's Senior redemption request, PDA `["redeem", pool, owner]`.
#[account]
#[derive(InitSpace)]
pub struct RedeemRequest {
    pub pool: Pubkey,
    pub owner: Pubkey,
    /// First epoch this request has not been settled against.
    pub epoch: u32,
    /// Shares still queued.
    pub shares: u64,
    /// The part of `shares` queued into the open epoch `epoch`, which
    /// `cancel_redeem` may take back. Rolled-over shares are committed.
    pub cancellable: u64,
    /// Settled payout not yet paid out.
    pub claimable: u64,
    pub bump: u8,
}

/// A lender's Fender shares inside their lockup, PDA `["fender_lock", pool, owner]`.
#[account]
#[derive(InitSpace)]
pub struct FenderLock {
    pub pool: Pubkey,
    pub owner: Pubkey,
    pub locked_shares: u64,
    /// Every new Fender deposit resets this to `now + fender_lockup` for all locked shares.
    pub unlock_at: i64,
    pub bump: u8,
}

pub fn now() -> Result<i64> {
    Ok(Clock::get()?.unix_timestamp)
}
