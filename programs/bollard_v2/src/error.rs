use anchor_lang::prelude::*;

/// Codes 6000-6028 keep the v1 order and meaning. v2 errors are appended.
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
    #[msg("Wrong mint or token account")]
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
    #[msg("Draw check 5: collateral value below the minimum collateral ratio")]
    InsufficientCollateral,
    #[msg("Draw check 6: attestation is older than the maximum age")]
    StaleAttestation,
    #[msg("Draw check 7: attested equity is below the covenant minimum")]
    EquityCovenantBreached,
    #[msg("Draw check 8: unsecured exposure would exceed Fender value")]
    ExceedsFenderCover,
    #[msg("Draw check 9: pool cash would fall below the buffer")]
    BelowCashBuffer,
    #[msg("Destination must be a stable-mint account owned by the line's draw wallet")]
    InvalidDrawDestination,
    #[msg("Timelock has not elapsed")]
    TimelockNotElapsed,
    #[msg("Harbormaster actions can only tighten")]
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
    // ---- v2 ----
    #[msg("Senior redeems through request_redeem and epochs")]
    UseRedemptionQueue,
    #[msg("Fender redemptions are only open inside a redemption window")]
    RedemptionWindowClosed,
    #[msg("Fender shares are still inside their lockup")]
    FenderLocked,
    #[msg("Committed Senior redemptions must be covered first")]
    SeniorQueueFirst,
    #[msg("The redemption epoch has not ended")]
    EpochNotEnded,
    #[msg("Settle the request's processed epochs (claim_redeem) first")]
    SettleRequestFirst,
    #[msg("Nothing to claim")]
    NothingToClaim,
    #[msg("Epoch account does not match the request")]
    InvalidEpoch,
    #[msg("Mint uses a Token-2022 extension Bollard does not support")]
    UnsupportedMint,
    #[msg("Collateral asset is disabled")]
    AssetDisabled,
    #[msg("Line already holds the maximum number of collateral assets")]
    TooManyPositions,
    #[msg("Collateral valuation accounts are missing or do not match the line")]
    ValuationIncomplete,
    #[msg("Not a fully verified Pyth PriceUpdateV2 account")]
    InvalidPriceAccount,
    #[msg("Price account is for a different Pyth feed")]
    WrongPriceFeed,
    #[msg("Pyth price is older than the pool's maximum price age")]
    StalePrice,
    #[msg("Pyth confidence interval is wider than the pool allows")]
    PriceConfidenceTooWide,
    #[msg("Line application is not pending")]
    ApplicationNotPending,
    #[msg("Line still has debt or collateral")]
    LineNotEmpty,
    #[msg("Amount exceeds collateral held for recovery")]
    InsufficientRecovery,
    #[msg("Recovery proceeds are below the haircut value at the current price")]
    ProceedsBelowFloor,
    #[msg("Change was cancelled")]
    ChangeCancelled,
    #[msg("Change target does not match the change kind")]
    WrongChangeTarget,
    #[msg("The target changed since this change was queued")]
    ChangeStale,
    #[msg("Result is below the caller's minimum (slippage)")]
    SlippageExceeded,
    #[msg("Missing or invalid Solana Attestation Service credential")]
    InvalidCredential,
    #[msg("Credential attestation has expired")]
    CredentialExpired,
    #[msg("Share token account is frozen: thaw it through Token ACL first")]
    ShareAccountFrozen,
    #[msg("Par pricing for this mint needs an executed AllowPar change")]
    ParNotAllowed,
    #[msg("Asset weight (100% - haircut) x max share would fall below the floor")]
    AssetWeightBelowFloor,
    #[msg("Only Senior shares queued in the open epoch can be cancelled")]
    RedeemCommitted,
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
