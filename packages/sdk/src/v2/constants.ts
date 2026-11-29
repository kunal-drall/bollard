import { PublicKey } from "@solana/web3.js";
import idl from "../idl/bollard_v2.json";

/** bollard_v2 program id as a string. */
export const PROGRAM_ID_V2_STR: string = idl.address;
/** bollard_v2 program id (`ARYXsv8s…cmv1`). */
export const PROGRAM_ID_V2 = new PublicKey(idl.address);

// ---------------------------------------------------------------------------
// External programs v2 integrates with (all verified on devnet, see docs/dev/v2-plan.md)
// ---------------------------------------------------------------------------

/** Squads v4 multisig program: the Risk Council is one of its vaults. */
export const SQUADS_V4_PROGRAM_ID = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
/** Solana Attestation Service: lender credentials. */
export const SAS_PROGRAM_ID = new PublicKey("22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG");
/** Token ACL (sRFC-37): holds a gated Fender mint's freeze authority. */
export const TOKEN_ACL_PROGRAM_ID = new PublicKey("TACLkU6CiCdkQN2MjoyDkVg2yAH9zkxiHDsiztQ52TP");
/** Token ACL's reference allow/block-list gate. */
export const ACL_GATE_PROGRAM_ID = new PublicKey("GATEzzqxhJnsWF6vHRsgtixxSB8PaQdcqGEVTEHWiULz");
/** Pyth Solana Receiver: owner of every `PriceUpdateV2` account. */
export const PYTH_RECEIVER_PROGRAM_ID = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/** Pyth push oracle (writes the sponsored feeds). */
export const PYTH_PUSH_ORACLE_PROGRAM_ID = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
/** BPF upgradeable loader (owner of the program's ProgramData). */
export const BPF_UPGRADEABLE_LOADER_ID = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
/** Wrapped SOL (classic SPL Token native mint). */
export const NATIVE_MINT = new PublicKey("So11111111111111111111111111111111111111112");

/** Pyth SOL/USD feed id (hex, no 0x). */
export const SOL_USD_FEED_ID_HEX = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
/** Devnet sponsored SOL/USD `PriceUpdateV2` account (shard 0). */
export const SOL_USD_PRICE_ACCOUNT_DEVNET = new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");

/** Anchor discriminator of `PriceUpdateV2`: sha256("account:PriceUpdateV2")[..8]. */
export const PRICE_UPDATE_V2_DISCRIMINATOR = [34, 241, 35, 99, 157, 126, 244, 205] as const;
/** SAS account discriminator (first byte) of an Attestation. */
export const SAS_ATTESTATION_DISCRIMINATOR = 2;

// ---------------------------------------------------------------------------
// Program constants (programs/bollard_v2/src/constants.rs)
// ---------------------------------------------------------------------------

/** Stable and share decimals (every v2 pool's stable must have 6). */
export const STABLE_DECIMALS = 6;
export const STABLE_UNIT = 1_000_000;
export const BPS = 10_000;
export const SECONDS_PER_YEAR = 31_536_000;
/** The available factor never goes below this. */
export const MIN_AVAIL_FACTOR_BPS = 2_000;
/** Distinct collateral assets one line can hold. */
export const MAX_POSITIONS = 4;
/** Highest haircut any asset can carry. */
export const MAX_HAIRCUT_BPS = 9_000;
/** Floor on `(10_000 − haircut) × max_share / 10_000`. */
export const MIN_ASSET_WEIGHT_BPS = 1_000;
/** Token Metadata string limits enforced by `set_share_metadata`. */
export const MAX_NAME_LEN = 32;
export const MAX_SYMBOL_LEN = 10;
export const MAX_URI_LEN = 200;

/** `deposit` / `redeem` tranche argument. */
export const TRANCHE = { SENIOR: 0, FENDER: 1 } as const;
export type Tranche = (typeof TRANCHE)[keyof typeof TRANCHE];

/** `tighten` action argument. */
export const TIGHTEN = { FREEZE: 0, CUT_FACTOR: 1, MARGIN_CALL: 2 } as const;
export type TightenAction = (typeof TIGHTEN)[keyof typeof TIGHTEN];

/** `tighten_asset` action argument. */
export const TIGHTEN_ASSET = { RAISE_HAIRCUT: 0, LOWER_MAX_SHARE: 1, DISABLE: 2 } as const;
export type TightenAssetAction = (typeof TIGHTEN_ASSET)[keyof typeof TIGHTEN_ASSET];

/** `remove_role` argument. */
export const ROLE = { GUARDIAN: 0, HARBORMASTER: 1 } as const;
export type Role = (typeof ROLE)[keyof typeof ROLE];

/** PDA seed prefixes (programs/bollard_v2/src/constants.rs). */
export const SEEDS_V2 = {
  pool: "pool",
  cash: "cash",
  senior: "senior",
  fender: "fender",
  line: "line",
  collateral: "collateral",
  change: "change",
  collateralAsset: "collateral_asset",
  recovery: "recovery",
  seniorEscrow: "senior_escrow",
  fenderEscrow: "fender_escrow",
  fenderLock: "fender_lock",
  redeem: "redeem",
  epoch: "epoch",
  application: "application",
  metadata: "metadata",
} as const;

/** Program error codes, in IDL order (6000–6058). 6000–6028 keep their v1 meaning. */
export const ERROR_CODES_V2 = {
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
  UseRedemptionQueue: 6029,
  RedemptionWindowClosed: 6030,
  FenderLocked: 6031,
  SeniorQueueFirst: 6032,
  EpochNotEnded: 6033,
  SettleRequestFirst: 6034,
  NothingToClaim: 6035,
  InvalidEpoch: 6036,
  UnsupportedMint: 6037,
  AssetDisabled: 6038,
  TooManyPositions: 6039,
  ValuationIncomplete: 6040,
  InvalidPriceAccount: 6041,
  WrongPriceFeed: 6042,
  StalePrice: 6043,
  PriceConfidenceTooWide: 6044,
  ApplicationNotPending: 6045,
  LineNotEmpty: 6046,
  InsufficientRecovery: 6047,
  ProceedsBelowFloor: 6048,
  ChangeCancelled: 6049,
  WrongChangeTarget: 6050,
  ChangeStale: 6051,
  SlippageExceeded: 6052,
  InvalidCredential: 6053,
  CredentialExpired: 6054,
  ShareAccountFrozen: 6055,
  ParNotAllowed: 6056,
  AssetWeightBelowFloor: 6057,
  RedeemCommitted: 6058,
} as const;
export type BollardV2ErrorName = keyof typeof ERROR_CODES_V2;

const ERROR_BY_CODE_V2: Record<number, BollardV2ErrorName> = Object.fromEntries(
  Object.entries(ERROR_CODES_V2).map(([name, code]) => [code, name as BollardV2ErrorName]),
);

/** Error name for a bollard_v2 custom error code, or null if it is not one. */
export function errorNameV2(code: number): BollardV2ErrorName | null {
  return ERROR_BY_CODE_V2[code] ?? null;
}

/** Feed id bytes from hex (with or without 0x). All zeros means par pricing. */
export function feedIdFromHex(hex: string): number[] {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new RangeError(`Feed id must be 32 bytes of hex, got ${hex}`);
  const out: number[] = [];
  for (let i = 0; i < 64; i += 2) out.push(parseInt(h.slice(i, i + 2), 16));
  return out;
}

/** Hex form (no 0x) of a 32-byte feed id. */
export function feedIdToHex(bytes: ArrayLike<number>): string {
  return Array.prototype.map.call(bytes, (b: number) => b.toString(16).padStart(2, "0")).join("");
}

/** The all-zero feed id: priced at par, no oracle. */
export const PAR_FEED_ID: number[] = new Array<number>(32).fill(0);

/** True when a feed id is all zeros (par-priced asset). */
export function isParFeed(bytes: ArrayLike<number>): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 0) return false;
  return true;
}
