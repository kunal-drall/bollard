import { PublicKey } from "@solana/web3.js";
import idl from "./idl/bollard.json";

/** Program ID as a string (kept for callers that only need the address). */
export const PROGRAM_ID_STR: string = idl.address;
export const PROGRAM_ID = new PublicKey(idl.address);

/**
 * SPL Memo v2 (carries the Harbormaster report JSON next to `post_attestation`).
 * Since v1.1 the program requires a top-level Memo in the same transaction whose
 * bytes hash (sha256) to `report_hash`, or it fails with `ReportMemoMissing`.
 */
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** Legacy SPL Memo v1. `post_attestation` accepts the report memo on either program. */
export const MEMO_V1_PROGRAM_ID = new PublicKey("Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo");

/** Metaplex Token Metadata: share-token name, symbol and URI (`set_share_metadata`). */
export const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

/** USDC and both share tokens use 6 decimals. */
export const USDC_DECIMALS = 6;
export const USDC_UNIT = 1_000_000;

/** Basis-point denominator. */
export const BPS = 10_000;
/** Seconds in a 365-day year (simple-interest accrual). */
export const SECONDS_PER_YEAR = 31_536_000;
/** Harbormaster may cut a line's available factor, but never below this. */
export const MIN_AVAIL_FACTOR_BPS = 2_000;

/** `deposit` / `redeem` tranche argument. */
export const TRANCHE = { SENIOR: 0, FENDER: 1 } as const;
export type Tranche = (typeof TRANCHE)[keyof typeof TRANCHE];

/** `tighten` action argument. */
export const TIGHTEN = { FREEZE: 0, CUT_FACTOR: 1, MARGIN_CALL: 2 } as const;
export type TightenAction = (typeof TIGHTEN)[keyof typeof TIGHTEN];

/** PDA seed prefixes (match `programs/bollard/src/constants.rs`). */
export const SEEDS = {
  pool: "pool",
  cash: "cash",
  senior: "senior",
  fender: "fender",
  line: "line",
  collateral: "collateral",
  change: "change",
  metadata: "metadata",
} as const;

/** Program error codes, in IDL order (6000–6028). */
export const ERROR_CODES = {
  Unauthorized: 6000,
  InvalidState: 6001,
  InvalidParams: 6002,
  ZeroAmount: 6003,
  MathOverflow: 6004,
  InvalidTranche: 6005,
  WrongMint: 6006,
  DurableNonceForbidden: 6007,
  DepositsPaused: 6008,
  SubordinationBreached: 6009,
  TrancheWipedOut: 6010,
  InsufficientLiquidity: 6011,
  LineNotActive: 6012,
  LineMatured: 6013,
  DrawsPaused: 6014,
  ExceedsAvailableLimit: 6015,
  InsufficientCollateral: 6016,
  StaleAttestation: 6017,
  EquityCovenantBreached: 6018,
  ExceedsFenderCover: 6019,
  BelowCashBuffer: 6020,
  InvalidDrawDestination: 6021,
  TimelockNotElapsed: 6022,
  CannotLoosen: 6023,
  FactorBelowFloor: 6024,
  ChangeAlreadyExecuted: 6025,
  InsufficientFees: 6026,
  InvalidSysvar: 6027,
  ReportMemoMissing: 6028,
} as const;
export type BollardErrorName = keyof typeof ERROR_CODES;

const ERROR_BY_CODE: Record<number, BollardErrorName> = Object.fromEntries(
  Object.entries(ERROR_CODES).map(([name, code]) => [code, name as BollardErrorName]),
);

/** Error name for a custom program error code, or null if it is not one of Bollard's. */
export function errorName(code: number): BollardErrorName | null {
  return ERROR_BY_CODE[code] ?? null;
}
