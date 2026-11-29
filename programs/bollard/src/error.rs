use anchor_lang::prelude::*;

#[error_code]
pub enum BollardError {
    #[msg("Signer is not allowed to perform this action")]
    Unauthorized,
    #[msg("Line or pool is not in a state that allows this action")]
    InvalidState,
    #[msg("Invalid parameters")]
    InvalidParams,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Tranche must be 0 (Senior) or 1 (Fender) and match the share mint")]
    InvalidTranche,
    #[msg("Not a token account of the pool's USDC mint")]
    WrongMint,
    #[msg("Authority instructions cannot be sent with a durable nonce")]
    DurableNonceForbidden,
    #[msg("Deposits are paused")]
    DepositsPaused,
    #[msg("Fender would fall below its minimum share of pool value")]
    SubordinationBreached,
    #[msg("Tranche value is zero while shares are outstanding")]
    TrancheWipedOut,
    #[msg("Not enough free cash in the pool")]
    InsufficientLiquidity,
    #[msg("Draw check 1: line is not Active")]
    LineNotActive,
    #[msg("Draw check 2: line has reached maturity")]
    LineMatured,
    #[msg("Draw check 3: draws are paused")]
    DrawsPaused,
    #[msg("Draw check 4: principal would exceed limit x available factor")]
    ExceedsAvailableLimit,
    #[msg("Draw check 5: collateral below the minimum collateral ratio")]
    InsufficientCollateral,
    #[msg("Draw check 6: attestation is older than the maximum age")]
    StaleAttestation,
    #[msg("Draw check 7: attested equity is below the covenant minimum")]
    EquityCovenantBreached,
    #[msg("Draw check 8: unsecured exposure would exceed Fender value")]
    ExceedsFenderCover,
    #[msg("Draw check 9: pool cash would fall below the buffer")]
    BelowCashBuffer,
    #[msg("Destination must be a USDC account owned by the line's draw wallet")]
    InvalidDrawDestination,
    #[msg("Timelock has not elapsed")]
    TimelockNotElapsed,
    #[msg("Harbormaster actions can only tighten a line")]
    CannotLoosen,
    #[msg("Available factor cannot go below 2000 bps")]
    FactorBelowFloor,
    #[msg("Change was already executed")]
    ChangeAlreadyExecuted,
    #[msg("Amount exceeds fees owed")]
    InsufficientFees,
    #[msg("Malformed instructions sysvar")]
    InvalidSysvar,
    #[msg("No Memo in this transaction hashes to report_hash")]
    ReportMemoMissing,
}

/// Shared check helper. One out-of-line call per check keeps the program
/// small (Anchor's `require!` expands error construction at every site).
#[inline(never)]
pub fn ensure(cond: bool, e: BollardError) -> Result<()> {
    if cond {
        Ok(())
    } else {
        Err(e.into())
    }
}
