/**
 * `poolMath` v2: a line-for-line mirror of `programs/bollard_v2/src/math.rs`,
 * the valuation in `oracle.rs`, and the accrual and check logic of the handlers.
 *
 * Rules that must stay identical to the program:
 * - every division floors unless the name says `ceil` (bigint division truncates,
 *   and every operand is >= 0);
 * - pool value reads `pool.cash` (booked cash), never the vault balance, and
 *   subtracts `pending_payouts` and adds `recovery_value`;
 * - free cash is `cash − fees_owed − pending_payouts` (each step saturating);
 * - collateral value is the sum of each asset's haircut value, each capped at
 *   `max_share_bps` of the uncapped (haircut) total;
 * - accrual only moves `last_accrual` forward when something accrued, or the base is zero;
 * - an instruction accrues the pool, then the line it touches, and nothing else.
 *
 * Amounts are bigint base units (6 decimals for the stable and both shares; the
 * asset's own decimals for collateral). Basis points and unix times are numbers.
 * No bigint literals: the web app type-checks this file with target ES2017.
 */
import type { PublicKey } from "@solana/web3.js";
import {
  BPS,
  MIN_ASSET_WEIGHT_BPS,
  SECONDS_PER_YEAR,
  TRANCHE,
  feedIdToHex,
  isParFeed,
  type BollardV2ErrorName,
  type Tranche,
} from "./constants";
import { freezeReasonKey, lineStateKey, type EnumLike, type FreezeReasonKey, type LineStateKey } from "./labels";
import type { CredentialCheck } from "./sas";
import type { OraclePrice } from "./pyth";

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TEN = BigInt(10);
const BPS_N = BigInt(BPS);
const YEAR_N = BigInt(SECONDS_PER_YEAR);
const U64_MAX = BigInt("18446744073709551615");

export class PoolMathV2Error extends Error {
  constructor(readonly code: BollardV2ErrorName) {
    super(code);
    this.name = "PoolMathV2Error";
  }
}

// ---------------------------------------------------------------------------
// Normalised account views
// ---------------------------------------------------------------------------

export interface PoolNumbersV2 {
  cash: bigint;
  seniorClaim: bigint;
  seniorLastAccrual: number;
  totalPrincipalOut: bigint;
  interestReceivable: bigint;
  feesOwed: bigint;
  expectedLoss: bigint;
  recoveryValue: bigint;
  pendingPayouts: bigint;
  queuedShares: bigint;
  cancellableShares: bigint;
  seniorTargetBps: number;
  protocolFeeBps: number;
  bufferBps: number;
  minFenderBps: number;
  maxConfBps: number;
  stableDecimals: number;
  maxAttestationAge: number;
  loosenTimelock: number;
  cureWindow: number;
  maxPriceAge: number;
  epochLength: number;
  epochEndsAt: number;
  epochId: number;
  fenderLockup: number;
  windowAnchor: number;
  windowPeriod: number;
  windowLength: number;
  pausedDeposits: boolean;
  pausedDraws: boolean;
}

export interface PositionNumbers {
  /** Base58 mint; `11111111111111111111111111111111` for an empty slot. */
  mint: string;
  amount: bigint;
}

export interface LineNumbersV2 {
  limit: bigint;
  availFactorBps: number;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  minEquity: bigint;
  principal: bigint;
  interestOwed: bigint;
  lastAccrual: number;
  positions: PositionNumbers[];
  collateralValue: bigint;
  valuedAt: number;
  state: LineStateKey;
  frozenBy: FreezeReasonKey;
  activatesAt: number;
  maturity: number;
  callDeadline: number;
  delinquentSince: number;
  lastAttestation: number;
  lastEquity: bigint;
  bookedLoss: bigint;
  version: number;
}

export interface AssetNumbers {
  mint: string;
  /** Hex feed id (64 chars); all zeros = par. */
  feedId: string;
  decimals: number;
  haircutBps: number;
  maxShareBps: number;
  enabled: boolean;
  recoveryAmount: bigint;
  recoveryValue: bigint;
  recoveryBook: bigint;
  recoveryHaircutBps: number;
  parAllowed: boolean;
  version: number;
}

/** Anything with a decimal `toString()`: Anchor's BN, bigint, number. */
type IntLike = { toString(): string } | bigint | number;
const big = (v: IntLike): bigint => (typeof v === "bigint" ? v : BigInt(v.toString()));
const int = (v: IntLike): number => Number(v.toString());
type KeyLike = { toBase58(): string } | string;
const b58 = (k: KeyLike): string => (typeof k === "string" ? k : k.toBase58());

/** Fields of a decoded v2 Pool account (Anchor camelCase names). */
export interface PoolAccountLikeV2 {
  cash: IntLike;
  seniorClaim: IntLike;
  seniorLastAccrual: IntLike;
  totalPrincipalOut: IntLike;
  interestReceivable: IntLike;
  feesOwed: IntLike;
  expectedLoss: IntLike;
  recoveryValue: IntLike;
  pendingPayouts: IntLike;
  queuedShares: IntLike;
  cancellableShares: IntLike;
  seniorTargetBps: number;
  protocolFeeBps: number;
  bufferBps: number;
  minFenderBps: number;
  maxConfBps: number;
  stableDecimals: number;
  maxAttestationAge: IntLike;
  loosenTimelock: IntLike;
  cureWindow: IntLike;
  maxPriceAge: IntLike;
  epochLength: IntLike;
  epochEndsAt: IntLike;
  epochId: number;
  fenderLockup: IntLike;
  windowAnchor: IntLike;
  windowPeriod: IntLike;
  windowLength: IntLike;
  pausedDeposits: boolean;
  pausedDraws: boolean;
}

export interface LineAccountLikeV2 {
  limit: IntLike;
  availFactorBps: number;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  minEquity: IntLike;
  principal: IntLike;
  interestOwed: IntLike;
  lastAccrual: IntLike;
  positions: Array<{ mint: KeyLike; amount: IntLike }>;
  collateralValue: IntLike;
  valuedAt: IntLike;
  state: EnumLike;
  frozenBy: EnumLike;
  activatesAt: IntLike;
  maturity: IntLike;
  callDeadline: IntLike;
  delinquentSince: IntLike;
  lastAttestation: IntLike;
  lastEquity: IntLike;
  bookedLoss: IntLike;
  version: number;
}

export interface AssetAccountLike {
  mint: KeyLike;
  feedId: ArrayLike<number>;
  decimals: number;
  haircutBps: number;
  maxShareBps: number;
  enabled: boolean;
  recoveryAmount: IntLike;
  recoveryValue: IntLike;
  recoveryBook: IntLike;
  recoveryHaircutBps: number;
  parAllowed: boolean;
  version: number;
}

export function toPoolNumbersV2(a: PoolAccountLikeV2): PoolNumbersV2 {
  return {
    cash: big(a.cash),
    seniorClaim: big(a.seniorClaim),
    seniorLastAccrual: int(a.seniorLastAccrual),
    totalPrincipalOut: big(a.totalPrincipalOut),
    interestReceivable: big(a.interestReceivable),
    feesOwed: big(a.feesOwed),
    expectedLoss: big(a.expectedLoss),
    recoveryValue: big(a.recoveryValue),
    pendingPayouts: big(a.pendingPayouts),
    queuedShares: big(a.queuedShares),
    cancellableShares: big(a.cancellableShares),
    seniorTargetBps: a.seniorTargetBps,
    protocolFeeBps: a.protocolFeeBps,
    bufferBps: a.bufferBps,
    minFenderBps: a.minFenderBps,
    maxConfBps: a.maxConfBps,
    stableDecimals: a.stableDecimals,
    maxAttestationAge: int(a.maxAttestationAge),
    loosenTimelock: int(a.loosenTimelock),
    cureWindow: int(a.cureWindow),
    maxPriceAge: int(a.maxPriceAge),
    epochLength: int(a.epochLength),
    epochEndsAt: int(a.epochEndsAt),
    epochId: a.epochId,
    fenderLockup: int(a.fenderLockup),
    windowAnchor: int(a.windowAnchor),
    windowPeriod: int(a.windowPeriod),
    windowLength: int(a.windowLength),
    pausedDeposits: a.pausedDeposits,
    pausedDraws: a.pausedDraws,
  };
}

export function toLineNumbersV2(a: LineAccountLikeV2): LineNumbersV2 {
  return {
    limit: big(a.limit),
    availFactorBps: a.availFactorBps,
    rateBps: a.rateBps,
    minCollateralBps: a.minCollateralBps,
    callCollateralBps: a.callCollateralBps,
    minEquity: big(a.minEquity),
    principal: big(a.principal),
    interestOwed: big(a.interestOwed),
    lastAccrual: int(a.lastAccrual),
    positions: a.positions.map((p) => ({ mint: b58(p.mint), amount: big(p.amount) })),
    collateralValue: big(a.collateralValue),
    valuedAt: int(a.valuedAt),
    state: lineStateKey(a.state),
    frozenBy: freezeReasonKey(a.frozenBy),
    activatesAt: int(a.activatesAt),
    maturity: int(a.maturity),
    callDeadline: int(a.callDeadline),
    delinquentSince: int(a.delinquentSince),
    lastAttestation: int(a.lastAttestation),
    lastEquity: big(a.lastEquity),
    bookedLoss: big(a.bookedLoss),
    version: a.version,
  };
}

export function toAssetNumbers(a: AssetAccountLike): AssetNumbers {
  return {
    mint: b58(a.mint),
    feedId: feedIdToHex(a.feedId),
    decimals: a.decimals,
    haircutBps: a.haircutBps,
    maxShareBps: a.maxShareBps,
    enabled: a.enabled,
    recoveryAmount: big(a.recoveryAmount),
    recoveryValue: big(a.recoveryValue),
    recoveryBook: big(a.recoveryBook),
    recoveryHaircutBps: a.recoveryHaircutBps,
    parAllowed: a.parAllowed,
    version: a.version,
  };
}

const EMPTY_MINT = "11111111111111111111111111111111";

/** True for a par-priced asset (feed id all zeros). */
export function isPar(asset: Pick<AssetNumbers, "feedId">): boolean {
  return /^0{64}$/.test(asset.feedId);
}

/** True when valuing the asset needs a Pyth price account (enabled or not). */
export function needsPrice(asset: Pick<AssetNumbers, "feedId">): boolean {
  return !isPar(asset);
}

/** True when a position slot is unused. */
export function isEmptySlot(p: PositionNumbers): boolean {
  return p.mint === EMPTY_MINT;
}

/** The line's slots that hold collateral (in slot order, with their index). */
export function heldPositions(line: Pick<LineNumbersV2, "positions">): Array<PositionNumbers & { slot: number }> {
  return line.positions.map((p, slot) => ({ ...p, slot })).filter((p) => p.amount > ZERO);
}

export { isParFeed };

// ---------------------------------------------------------------------------
// math.rs
// ---------------------------------------------------------------------------

function toU64(v: bigint): bigint {
  if (v < ZERO || v > U64_MAX) throw new PoolMathV2Error("MathOverflow");
  return v;
}

/** `a * b / c`, floored. MathOverflow on c == 0 or a u64 overflow. */
export function mulDiv(a: bigint, b: bigint, c: bigint): bigint {
  if (c === ZERO) throw new PoolMathV2Error("MathOverflow");
  return toU64((a * b) / c);
}

/** `a * b / c`, rounded up. */
export function mulDivCeil(a: bigint, b: bigint, c: bigint): bigint {
  if (c === ZERO) throw new PoolMathV2Error("MathOverflow");
  const n = a * b;
  return toU64(n === ZERO ? ZERO : (n - ONE) / c + ONE);
}

/** `x * bps / 10_000`, floored. */
export function bpsOf(x: bigint, bps: number): bigint {
  return mulDiv(x, BigInt(bps), BPS_N);
}

/** `x * 10_000 >= y * bps` (no division). */
export function ratioAtLeast(x: bigint, y: bigint, bps: number): boolean {
  return x * BPS_N >= y * BigInt(bps);
}

/** Simple interest: `principal * rate_bps * dt / (10_000 * 31_536_000)`, floored. */
export function accrued(principal: bigint, rateBps: number, dt: number): bigint {
  if (principal === ZERO || rateBps === 0 || dt <= 0) return ZERO;
  return toU64((principal * BigInt(rateBps) * BigInt(Math.trunc(dt))) / (BPS_N * YEAR_N));
}

/** The pool fields pool value reads. */
export type PoolBook = Pick<
  PoolNumbersV2,
  | "cash"
  | "feesOwed"
  | "pendingPayouts"
  | "totalPrincipalOut"
  | "interestReceivable"
  | "recoveryValue"
  | "expectedLoss"
>;

/**
 * `cash − fees_owed − pending_payouts + principal_out + interest_receivable
 *  + recovery_value − expected_loss`, saturating at 0 (and u64::MAX).
 */
export function poolValue(b: PoolBook): bigint {
  const gross = b.cash + b.totalPrincipalOut + b.interestReceivable + b.recoveryValue;
  const less = b.feesOwed + b.pendingPayouts + b.expectedLoss;
  const v = gross > less ? gross - less : ZERO;
  return v > U64_MAX ? U64_MAX : v;
}

/** Senior is paid first up to its claim; Fender holds the rest. */
export function split(value: bigint, seniorClaim: bigint): { senior: bigint; fender: bigint } {
  const senior = seniorClaim < value ? seniorClaim : value;
  return { senior, fender: value - senior };
}

/**
 * Shares minted for a deposit at NAV. With no shares outstanding the tranche
 * restarts at NAV 1.0: any value left in it is minted to the depositor.
 */
export function sharesForDeposit(amount: bigint, supply: bigint, value: bigint): bigint {
  if (supply === ZERO) return toU64(amount + value);
  if (value === ZERO) throw new PoolMathV2Error("TrancheWipedOut");
  return mulDiv(amount, supply, value);
}

/** Stable paid for redeeming `shares` at NAV. */
export function payoutForRedeem(shares: bigint, supply: bigint, value: bigint): bigint {
  if (shares > supply) throw new PoolMathV2Error("InvalidParams");
  return mulDiv(shares, value, supply);
}

/** `fender_value * 10_000 >= pool_value * min_fender_bps`. */
export function fenderOk(value: bigint, seniorClaim: bigint, minFenderBps: number): boolean {
  return ratioAtLeast(split(value, seniorClaim).fender, value, minFenderBps);
}

/**
 * Largest payout `x` that keeps `free − x >= (pool_value − x) × buffer_bps / 10_000`:
 * `(free × 10_000 − buffer_bps × pool_value) / (10_000 − buffer_bps)`, floored at 0.
 * With nothing lent out the buffer does not apply and all free cash is available.
 */
export function liquidityAboveBuffer(free: bigint, value: bigint, bufferBps: number, lent: boolean): bigint {
  if (!lent) return free;
  const b = BigInt(bufferBps);
  if (b >= BPS_N) return ZERO;
  const num = free * BPS_N - b * value;
  if (num <= ZERO) return ZERO;
  const out = num / (BPS_N - b);
  return out > U64_MAX ? U64_MAX : out;
}

/** `v * 10^exp`, flooring when `exp < 0`. Underflow beyond 10^-38 is 0. */
export function scale(v: bigint, exp: number): bigint {
  if (exp >= 0) {
    if (exp > 38) throw new PoolMathV2Error("MathOverflow");
    return v * TEN ** BigInt(exp);
  }
  if (exp < -38) return ZERO;
  return v / TEN ** BigInt(-exp);
}

/** Market value in stable base units of `amount` at `price × 10^expo` stable per whole token. */
export function marketValue(
  amount: bigint,
  assetDecimals: number,
  price: bigint,
  expo: number,
  stableDecimals: number,
): bigint {
  return toU64(scale(amount * price, expo + stableDecimals - assetDecimals));
}

/** Par value (1 asset token = 1 stable token) of `amount`, adjusting decimals. */
export function parValue(amount: bigint, assetDecimals: number, stableDecimals: number): bigint {
  return toU64(scale(amount, stableDecimals - assetDecimals));
}

/** `value × (10_000 − haircut_bps) / 10_000`. */
export function afterHaircut(value: bigint, haircutBps: number): bigint {
  return mulDiv(value, BPS_N - BigInt(Math.min(haircutBps, BPS)), BPS_N);
}

/** `(10_000 − haircut) × max_share >= MIN_ASSET_WEIGHT_BPS × 10_000`. */
export function weightOk(haircutBps: number, maxShareBps: number): boolean {
  return Math.max(0, BPS - haircutBps) * maxShareBps >= MIN_ASSET_WEIGHT_BPS * BPS;
}

/** An asset's weight in bps: `(10_000 − haircut) × max_share / 10_000` (floored). */
export function assetWeightBps(haircutBps: number, maxShareBps: number): number {
  return Math.floor((Math.max(0, BPS - haircutBps) * maxShareBps) / BPS);
}

/** Sum of haircut values, each capped at `max_share_bps` of the uncapped total. */
export function countedValue(values: Array<{ value: bigint; maxShareBps: number }>): bigint {
  const raw = values.reduce((s, v) => s + v.value, ZERO);
  let total = ZERO;
  for (const v of values) {
    const cap = (raw * BigInt(v.maxShareBps)) / BPS_N;
    total += v.value < cap ? v.value : cap;
  }
  return toU64(total);
}

/** Fender windows: open when `period == 0`, else for the first `length` s of every `period` from `anchor`. */
export function windowOpen(now: number, anchor: number, period: number, length: number): boolean {
  if (period <= 0) return true;
  const r = (((now - anchor) % period) + period) % period;
  return r < length;
}

/** Next time a Fender window opens (now, if one is open), and when the current or next one closes. */
export function nextWindow(
  pool: Pick<PoolNumbersV2, "windowAnchor" | "windowPeriod" | "windowLength">,
  now: number,
): { open: boolean; opensAt: number; closesAt: number } | null {
  if (pool.windowPeriod <= 0) return null;
  const r = (((now - pool.windowAnchor) % pool.windowPeriod) + pool.windowPeriod) % pool.windowPeriod;
  const start = now - r;
  if (r < pool.windowLength) return { open: true, opensAt: start, closesAt: start + pool.windowLength };
  const next = start + pool.windowPeriod;
  return { open: false, opensAt: next, closesAt: next + pool.windowLength };
}

// ---------------------------------------------------------------------------
// Pool helpers (state.rs) and accrual
// ---------------------------------------------------------------------------

/** `cash − fees_owed − pending_payouts`, each step saturating. */
export function freeCash(pool: Pick<PoolNumbersV2, "cash" | "feesOwed" | "pendingPayouts">): bigint {
  const a = pool.cash > pool.feesOwed ? pool.cash - pool.feesOwed : ZERO;
  return a > pool.pendingPayouts ? a - pool.pendingPayouts : ZERO;
}

/** Free cash that can leave the pool and still keep the buffer (`Pool::liquidity`). */
export function liquidity(pool: PoolBook & Pick<PoolNumbersV2, "bufferBps">): bigint {
  return liquidityAboveBuffer(freeCash(pool), poolValue(pool), pool.bufferBps, pool.totalPrincipalOut > ZERO);
}

/** Pool::accrue: Senior's target yield into `seniorClaim`. Returns a new object. */
export function accruePool<P extends PoolNumbersV2>(pool: P, now: number): P {
  const dt = now - pool.seniorLastAccrual;
  if (dt <= 0) return pool;
  const inc = accrued(pool.seniorClaim, pool.seniorTargetBps, dt);
  if (inc > ZERO || pool.seniorClaim === ZERO) {
    return { ...pool, seniorClaim: toU64(pool.seniorClaim + inc), seniorLastAccrual: now };
  }
  return pool;
}

/** Line::accrue: borrower interest into `interestOwed` and the pool's `interestReceivable`. */
export function accrueLine<L extends LineNumbersV2, P extends PoolNumbersV2>(
  line: L,
  pool: P,
  now: number,
): { line: L; pool: P } {
  const dt = now - line.lastAccrual;
  if (dt <= 0) return { line, pool };
  const inc = accrued(line.principal, line.rateBps, dt);
  if (inc > ZERO || line.principal === ZERO) {
    return {
      line: { ...line, interestOwed: toU64(line.interestOwed + inc), lastAccrual: now },
      pool: { ...pool, interestReceivable: toU64(pool.interestReceivable + inc) },
    };
  }
  return { line, pool };
}

/** What the next instruction touching this line sees: pool accrued, then the line. */
export function accrueBoth<L extends LineNumbersV2, P extends PoolNumbersV2>(
  line: L,
  pool: P,
  now: number,
): { line: L; pool: P } {
  return accrueLine(line, accruePool(pool, now), now);
}

// ---------------------------------------------------------------------------
// Collateral valuation (oracle.rs)
// ---------------------------------------------------------------------------

/** Prices by hex feed id (only the ones that passed `checkPrice`). */
export type PriceBook = Map<string, OraclePrice> | Record<string, OraclePrice>;

function priceOf(book: PriceBook, feedId: string): OraclePrice | undefined {
  return book instanceof Map ? book.get(feedId) : book[feedId];
}

/** Market value of `amount` before any haircut, or MathOverflow/ValuationIncomplete. */
export function rawValue(asset: AssetNumbers, amount: bigint, price: OraclePrice | null, stableDecimals: number): bigint {
  if (amount === ZERO) return ZERO;
  if (price) return marketValue(amount, asset.decimals, price.price, price.expo, stableDecimals);
  if (!isPar(asset)) throw new PoolMathV2Error("ValuationIncomplete");
  return parValue(amount, asset.decimals, stableDecimals);
}

/** `oracle::value_at`: value of `amount` after `haircutBps`. */
export function valueAt(
  asset: AssetNumbers,
  amount: bigint,
  price: OraclePrice | null,
  stableDecimals: number,
  haircutBps: number,
): bigint {
  if (amount === ZERO) return ZERO;
  return afterHaircut(rawValue(asset, amount, price, stableDecimals), haircutBps);
}

/** `oracle::asset_value`: at the asset's current haircut (a disabled asset keeps its value). */
export function assetValue(asset: AssetNumbers, amount: bigint, price: OraclePrice | null, stableDecimals: number): bigint {
  return valueAt(asset, amount, price, stableDecimals, asset.haircutBps);
}

export interface SlotValuation {
  slot: number;
  mint: string;
  amount: bigint;
  /** Market value (no haircut). */
  market: bigint;
  /** After the haircut. */
  haircutValue: bigint;
  /** `max_share_bps` of the uncapped total. */
  cap: bigint;
  /** What the slot counts for: min(haircutValue, cap). */
  counted: bigint;
  haircutBps: number;
  maxShareBps: number;
  enabled: boolean;
}

export interface LineValuation {
  /** The collateral value the program computes (`oracle::value_line`). */
  value: bigint;
  /** Sum of market values (no haircut, no cap): what the collateral is worth. */
  market: bigint;
  slots: SlotValuation[];
}

/**
 * Mirror of `oracle::value_line` given every held slot's asset and, for oracle-priced
 * assets, a checked price. Throws ValuationIncomplete when an asset or price is missing.
 * `assets` is keyed by mint (base58).
 */
export function valueLine(
  line: Pick<LineNumbersV2, "positions">,
  assets: Map<string, AssetNumbers> | Record<string, AssetNumbers>,
  prices: PriceBook,
  stableDecimals: number,
): LineValuation {
  const get = (m: string) => (assets instanceof Map ? assets.get(m) : assets[m]);
  const parts: Array<Omit<SlotValuation, "cap" | "counted">> = [];
  line.positions.forEach((p, slot) => {
    if (isEmptySlot(p)) return;
    const asset = get(p.mint);
    if (!asset) {
      if (p.amount > ZERO) throw new PoolMathV2Error("ValuationIncomplete");
      return;
    }
    let price: OraclePrice | null = null;
    if (needsPrice(asset) && p.amount > ZERO) {
      price = priceOf(prices, asset.feedId) ?? null;
      if (!price) throw new PoolMathV2Error("ValuationIncomplete");
    }
    const market = rawValue(asset, p.amount, price, stableDecimals);
    parts.push({
      slot,
      mint: p.mint,
      amount: p.amount,
      market,
      haircutValue: p.amount === ZERO ? ZERO : afterHaircut(market, asset.haircutBps),
      haircutBps: asset.haircutBps,
      maxShareBps: asset.maxShareBps,
      enabled: asset.enabled,
    });
  });
  const raw = parts.reduce((s, v) => s + v.haircutValue, ZERO);
  const slots = parts.map((v) => {
    const cap = (raw * BigInt(v.maxShareBps)) / BPS_N;
    return { ...v, cap, counted: v.haircutValue < cap ? v.haircutValue : cap };
  });
  return {
    value: toU64(slots.reduce((s, v) => s + v.counted, ZERO)),
    market: slots.reduce((s, v) => s + v.market, ZERO),
    slots,
  };
}

/** Like `valueLine`, but null instead of throwing when something is missing (e.g. a stale price). */
export function tryValueLine(
  line: Pick<LineNumbersV2, "positions">,
  assets: Map<string, AssetNumbers> | Record<string, AssetNumbers>,
  prices: PriceBook,
  stableDecimals: number,
): LineValuation | null {
  try {
    return valueLine(line, assets, prices, stableDecimals);
  } catch (e) {
    if (e instanceof PoolMathV2Error) return null;
    throw e;
  }
}

/**
 * Mirror of `oracle::value_line`'s "no valuation accounts" case: null when the line
 * holds collateral (the caller decides), 0 when it holds none.
 */
export function unvalued(line: Pick<LineNumbersV2, "positions">): bigint | null {
  return line.positions.some((p) => p.amount > ZERO) ? null : ZERO;
}

// ---------------------------------------------------------------------------
// Line figures
// ---------------------------------------------------------------------------

export function debt(line: Pick<LineNumbersV2, "principal" | "interestOwed">): bigint {
  const d = line.principal + line.interestOwed;
  return d > U64_MAX ? U64_MAX : d;
}

/** Collateral value as bps of debt, floored; null when there is no debt. */
export function collateralRatioBps(value: bigint, debtNow: bigint): number | null {
  if (debtNow === ZERO) return null;
  return Number((value * BPS_N) / debtNow);
}

/** `debt − value`, saturating. */
export function unsecured(debtNow: bigint, value: bigint): bigint {
  return debtNow > value ? debtNow - value : ZERO;
}

/** `limit × avail_factor_bps / 10_000`. */
export function availableLimit(line: Pick<LineNumbersV2, "limit" | "availFactorBps">): bigint {
  return bpsOf(line.limit, line.availFactorBps);
}

/** Seconds since the last attestation, or null if never attested. */
export function attestationAge(line: Pick<LineNumbersV2, "lastAttestation">, now: number): number | null {
  return line.lastAttestation > 0 ? now - line.lastAttestation : null;
}

/** Unix time after which `crank` freezes an Active line for stale data. */
export function staleAfter(
  line: Pick<LineNumbersV2, "lastAttestation">,
  pool: Pick<PoolNumbersV2, "maxAttestationAge">,
): number {
  return line.lastAttestation + pool.maxAttestationAge;
}

/** The state a cured line returns to (`Line::cured_state`). */
function curedState(line: Pick<LineNumbersV2, "frozenBy">): LineStateKey {
  return line.frozenBy === "none" ? "active" : "frozen";
}

// ---------------------------------------------------------------------------
// Pool snapshot and NAV
// ---------------------------------------------------------------------------

/** NAV per share as a float for display: value / supply, 1.0 when supply is 0. */
export function navPerShare(value: bigint, supply: bigint): number {
  if (supply === ZERO) return 1;
  const s = BigInt(1_000_000_000_000);
  return Number((value * s) / supply) / 1e12;
}

export interface PoolSnapshotV2 {
  /** Pool after `accrue` at `now` (what the next pool-only instruction sees). */
  pool: PoolNumbersV2;
  cash: bigint;
  freeCash: bigint;
  poolValue: bigint;
  seniorValue: bigint;
  fenderValue: bigint;
  seniorSupply: bigint;
  fenderSupply: bigint;
  seniorNav: number;
  fenderNav: number;
  fenderShareBps: number | null;
  subordinationOk: boolean;
  bufferRequired: bigint;
  /** `free − buffer` (negative when below the buffer). */
  cashAboveBuffer: bigint;
  /** What can leave the pool now and keep the buffer (`Pool::liquidity`). */
  liquidity: bigint;
  utilizationBps: number | null;
  /** Senior shares rolled over from a processed epoch (counted by SeniorQueueFirst). */
  committedShares: bigint;
  /** Senior shares queued into the open epoch (still cancellable). */
  cancellableShares: bigint;
  /** Committed shares at today's Senior NAV. */
  committedValue: bigint;
  epochId: number;
  epochEndsAt: number;
  /** Seconds until the open epoch can be processed (0 when it already can). */
  epochSecondsLeft: number;
}

export function poolSnapshotV2(
  poolIn: PoolNumbersV2,
  seniorSupply: bigint,
  fenderSupply: bigint,
  now: number,
): PoolSnapshotV2 {
  const pool = accruePool(poolIn, now);
  const value = poolValue(pool);
  const { senior, fender } = split(value, pool.seniorClaim);
  const free = freeCash(pool);
  const bufferRequired = bpsOf(value, pool.bufferBps);
  const committed = pool.queuedShares > pool.cancellableShares ? pool.queuedShares - pool.cancellableShares : ZERO;
  return {
    pool,
    cash: pool.cash,
    freeCash: free,
    poolValue: value,
    seniorValue: senior,
    fenderValue: fender,
    seniorSupply,
    fenderSupply,
    seniorNav: navPerShare(senior, seniorSupply),
    fenderNav: navPerShare(fender, fenderSupply),
    fenderShareBps: value === ZERO ? null : Number((fender * BPS_N) / value),
    subordinationOk: fenderOk(value, pool.seniorClaim, pool.minFenderBps),
    bufferRequired,
    cashAboveBuffer: free - bufferRequired,
    liquidity: liquidity(pool),
    utilizationBps: value === ZERO ? null : Number((pool.totalPrincipalOut * BPS_N) / value),
    committedShares: committed,
    cancellableShares: pool.cancellableShares,
    committedValue: seniorSupply === ZERO ? ZERO : (committed * senior) / seniorSupply,
    epochId: pool.epochId,
    epochEndsAt: pool.epochEndsAt,
    epochSecondsLeft: Math.max(0, pool.epochEndsAt - now),
  };
}

export type Preview<T> = ({ ok: true } & T) | ({ ok: false; error: BollardV2ErrorName } & Partial<T>);

function attempt<T>(fn: () => Preview<T>): Preview<T> {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PoolMathV2Error) return { ok: false, error: e.code } as Preview<T>;
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Deposits and redemptions
// ---------------------------------------------------------------------------

/**
 * Mirror of `deposit`, in the program's order. `credential` is the result of
 * `checkCredential` (omit when the tranche needs none). `lenderSharesFrozen`: the
 * lender's Fender ATA in a gated pool is still frozen (`ShareAccountFrozen`).
 */
export function previewDepositV2(
  poolIn: PoolNumbersV2,
  shareSupply: bigint,
  tranche: Tranche,
  amount: bigint,
  now: number,
  opts: { minShares?: bigint; credential?: CredentialCheck; lenderSharesFrozen?: boolean } = {},
): Preview<{ shares: bigint; unlockAt: number }> {
  return attempt<{ shares: bigint; unlockAt: number }>(() => {
    if (amount <= ZERO) return { ok: false, error: "ZeroAmount" };
    if (tranche !== TRANCHE.SENIOR && tranche !== TRANCHE.FENDER) return { ok: false, error: "InvalidTranche" };
    if (opts.credential && !opts.credential.ok) return { ok: false, error: opts.credential.error };
    if (poolIn.pausedDeposits) return { ok: false, error: "DepositsPaused" };
    const pool = accruePool(poolIn, now);
    const pv = poolValue(pool);
    const { senior, fender } = split(pv, pool.seniorClaim);
    const shares = sharesForDeposit(amount, shareSupply, tranche === TRANCHE.SENIOR ? senior : fender);
    if (shares === ZERO) return { ok: false, error: "ZeroAmount", shares };
    if (shares < (opts.minShares ?? ZERO)) return { ok: false, error: "SlippageExceeded", shares };
    if (tranche === TRANCHE.SENIOR && !fenderOk(pv + amount, pool.seniorClaim + amount, pool.minFenderBps)) {
      return { ok: false, error: "SubordinationBreached", shares };
    }
    const unlockAt = tranche === TRANCHE.FENDER && pool.fenderLockup > 0 ? now + pool.fenderLockup : 0;
    if (tranche === TRANCHE.FENDER && opts.lenderSharesFrozen) {
      return { ok: false, error: "ShareAccountFrozen", shares, unlockAt };
    }
    return { ok: true, shares, unlockAt };
  });
}

/** Mirror of `redeem` (Fender only; Senior uses the queue). */
export function previewRedeemFender(
  poolIn: PoolNumbersV2,
  seniorSupply: bigint,
  fenderSupply: bigint,
  shares: bigint,
  now: number,
  opts: { minPayout?: bigint; tranche?: Tranche } = {},
): Preview<{ payout: bigint }> {
  return attempt<{ payout: bigint }>(() => {
    if (shares <= ZERO) return { ok: false, error: "ZeroAmount" };
    const tranche = opts.tranche ?? TRANCHE.FENDER;
    if (tranche === TRANCHE.SENIOR) return { ok: false, error: "UseRedemptionQueue" };
    if (tranche !== TRANCHE.FENDER) return { ok: false, error: "InvalidTranche" };
    if (!windowOpen(now, poolIn.windowAnchor, poolIn.windowPeriod, poolIn.windowLength)) {
      return { ok: false, error: "RedemptionWindowClosed" };
    }
    const pool = accruePool(poolIn, now);
    const pv = poolValue(pool);
    const { senior, fender } = split(pv, pool.seniorClaim);
    const payout = payoutForRedeem(shares, fenderSupply, fender);
    if (payout === ZERO) return { ok: false, error: "ZeroAmount", payout };
    if (payout < (opts.minPayout ?? ZERO)) return { ok: false, error: "SlippageExceeded", payout };
    const free = freeCash(pool);
    if (payout > free) return { ok: false, error: "InsufficientLiquidity", payout };
    const pvAfter = pv - payout;
    if (pool.totalPrincipalOut > ZERO && free - payout < bpsOf(pvAfter, pool.bufferBps)) {
      return { ok: false, error: "BelowCashBuffer", payout };
    }
    if (seniorSupply > ZERO && !fenderOk(pvAfter, pool.seniorClaim, pool.minFenderBps)) {
      return { ok: false, error: "SubordinationBreached", payout };
    }
    const committed = pool.queuedShares > pool.cancellableShares ? pool.queuedShares - pool.cancellableShares : ZERO;
    if (committed > ZERO) {
      const queuedValue = mulDiv(committed, senior, seniorSupply);
      if (payout + queuedValue > liquidity(pool)) return { ok: false, error: "SeniorQueueFirst", payout };
    }
    return { ok: true, payout };
  });
}

export interface EpochFill {
  id: number;
  requestedShares: bigint;
  filledShares: bigint;
  payout: bigint;
  seniorValue: bigint;
  seniorSupply: bigint;
  /** Senior claim burned with the filled shares. */
  claimCut: bigint;
}

/** Mirror of `process_epoch`: what the open epoch would fill if processed at `now`. */
export function previewProcessEpoch(poolIn: PoolNumbersV2, seniorSupply: bigint, now: number): Preview<EpochFill> {
  return attempt<EpochFill>(() => {
    if (now < poolIn.epochEndsAt) return { ok: false, error: "EpochNotEnded" };
    const pool = accruePool(poolIn, now);
    const requested = pool.queuedShares;
    const base = { id: pool.epochId, requestedShares: requested, seniorSupply };
    if (requested === ZERO) {
      return { ok: true, ...base, filledShares: ZERO, payout: ZERO, seniorValue: ZERO, claimCut: ZERO };
    }
    const { senior } = split(poolValue(pool), pool.seniorClaim);
    const room = liquidity(pool);
    let filled = ZERO;
    if (senior !== ZERO) {
      const max = mulDiv(room, seniorSupply, senior);
      filled = requested < max ? requested : max;
    }
    const payout = mulDiv(filled, senior, seniorSupply);
    const claimCut = mulDiv(pool.seniorClaim, filled, seniorSupply);
    return { ok: true, ...base, filledShares: filled, payout, seniorValue: senior, claimCut };
  });
}

export interface RequestNumbers {
  epoch: number;
  shares: bigint;
  cancellable: bigint;
  claimable: bigint;
}

export interface EpochNumbers {
  id: number;
  requestedShares: bigint;
  filledShares: bigint;
  payout: bigint;
}

/**
 * Mirror of `claim_redeem`'s settlement: apply processed epochs (in id order from
 * `request.epoch`) and return what the claim would pay and leave queued.
 */
export function settleRequest(
  req: RequestNumbers,
  epochs: EpochNumbers[],
  openEpochId: number,
): { request: RequestNumbers; filledShares: bigint; settledEpochs: number; payable: bigint } {
  let r = { ...req };
  let filledTotal = ZERO;
  let settled = 0;
  const byId = new Map(epochs.map((e) => [e.id, e]));
  while (r.shares > ZERO && r.epoch < openEpochId) {
    const e = byId.get(r.epoch);
    if (!e) break;
    const filled = mulDiv(r.shares, e.filledShares, e.requestedShares);
    const left = mulDiv(r.shares, e.requestedShares - e.filledShares, e.requestedShares);
    const pay = filled > ZERO ? mulDiv(filled, e.payout, e.filledShares) : ZERO;
    r = { epoch: r.epoch + 1, shares: left, cancellable: ZERO, claimable: r.claimable + pay };
    filledTotal += filled;
    settled++;
  }
  if (r.shares === ZERO) r = { ...r, epoch: openEpochId };
  return { request: r, filledShares: filledTotal, settledEpochs: settled, payable: r.claimable };
}

// ---------------------------------------------------------------------------
// Lines: repay, draw checks, crank
// ---------------------------------------------------------------------------

/** Mirror of `repay`: interest first, then principal; the fee is a share of interest paid. */
export function previewRepayV2(
  lineIn: LineNumbersV2,
  poolIn: PoolNumbersV2,
  amount: bigint,
  now: number,
): { interestPaid: bigint; principalPaid: bigint; fee: bigint; debtAfter: bigint } {
  const { line, pool } = accrueBoth(lineIn, poolIn, now);
  const interestPaid = amount < line.interestOwed ? amount : line.interestOwed;
  const rest = amount - interestPaid;
  const principalPaid = rest < line.principal ? rest : line.principal;
  const fee = bpsOf(interestPaid, pool.protocolFeeBps);
  return { interestPaid, principalPaid, fee, debtAfter: debt(line) - interestPaid - principalPaid };
}

export type DrawCheckKeyV2 =
  | "active"
  | "beforeMaturity"
  | "drawsOpen"
  | "withinLimit"
  | "collateral"
  | "freshAttestation"
  | "equityCovenant"
  | "fenderCover"
  | "cashBuffer";

export interface DrawCheckV2 {
  key: DrawCheckKeyV2;
  label: string;
  error: BollardV2ErrorName;
  pass: boolean;
}

const DRAW_CHECK_META: Record<DrawCheckKeyV2, { label: string; error: BollardV2ErrorName }> = {
  active: { label: "Line is Active", error: "LineNotActive" },
  beforeMaturity: { label: "Before maturity", error: "LineMatured" },
  drawsOpen: { label: "Draws not paused", error: "DrawsPaused" },
  withinLimit: { label: "Principal within available limit", error: "ExceedsAvailableLimit" },
  collateral: { label: "Collateral value at or above the minimum ratio", error: "InsufficientCollateral" },
  freshAttestation: { label: "Attestation is fresh", error: "StaleAttestation" },
  equityCovenant: { label: "Attested equity at or above covenant", error: "EquityCovenantBreached" },
  fenderCover: { label: "Unsecured amount covered by Fender", error: "ExceedsFenderCover" },
  cashBuffer: { label: "Pool keeps its cash buffer", error: "BelowCashBuffer" },
};

/**
 * Every `draw` check for `amount`, in the program's order, after accruing the pool
 * and the line to `now`. `value` is the line's collateral value (`valueLine(...).value`),
 * or null when it cannot be valued (the program then fails with ValuationIncomplete at check 5).
 */
export function drawChecksV2(
  lineIn: LineNumbersV2,
  poolIn: PoolNumbersV2,
  value: bigint | null,
  amount: bigint,
  now: number,
): { checks: DrawCheckV2[]; firstFailure: BollardV2ErrorName | null } {
  const { line, pool } = accrueBoth(lineIn, poolIn, now);
  const debtAfter = debt(line) + amount;
  const pv = poolValue(pool);
  const { fender } = split(pv, pool.seniorClaim);
  const free = freeCash(pool);
  const v = value ?? ZERO;
  const results: Record<DrawCheckKeyV2, boolean> = {
    active: line.state === "active",
    beforeMaturity: now < line.maturity,
    drawsOpen: !pool.pausedDraws,
    withinLimit: line.principal + amount <= availableLimit(line),
    collateral: value !== null && ratioAtLeast(v, debtAfter, line.minCollateralBps),
    freshAttestation: line.lastAttestation > 0 && now - line.lastAttestation <= pool.maxAttestationAge,
    equityCovenant: line.lastEquity >= line.minEquity,
    fenderCover: unsecured(debtAfter, v) <= fender,
    cashBuffer: free >= amount && free - amount >= bpsOf(pv, pool.bufferBps),
  };
  const checks = (Object.keys(DRAW_CHECK_META) as DrawCheckKeyV2[]).map((key) => ({
    key,
    ...DRAW_CHECK_META[key],
    pass: results[key],
  }));
  const failed = checks.find((c) => !c.pass);
  const firstFailure = failed ? (failed.key === "collateral" && value === null ? "ValuationIncomplete" : failed.error) : null;
  return { checks, firstFailure };
}

/** Largest amount `draw` would accept right now (0 when a gating check already fails). */
export function maxDrawV2(lineIn: LineNumbersV2, poolIn: PoolNumbersV2, value: bigint | null, now: number): bigint {
  if (value === null) return ZERO;
  const gate = drawChecksV2(lineIn, poolIn, value, ZERO, now).checks;
  const blocking: DrawCheckKeyV2[] = ["active", "beforeMaturity", "drawsOpen", "freshAttestation", "equityCovenant"];
  if (gate.some((c) => blocking.includes(c.key) && !c.pass)) return ZERO;
  const { line, pool } = accrueBoth(lineIn, poolIn, now);
  const d = debt(line);
  const pv = poolValue(pool);
  const { fender } = split(pv, pool.seniorClaim);
  const limits: bigint[] = [
    availableLimit(line) - line.principal,
    fender + value - d,
    freeCash(pool) - bpsOf(pv, pool.bufferBps),
  ];
  if (line.minCollateralBps > 0) limits.push((value * BPS_N) / BigInt(line.minCollateralBps) - d);
  const m = limits.reduce((a, b) => (b < a ? b : a));
  return m > ZERO ? m : ZERO;
}

export type CrankActionV2 = "freezeStale" | "cure" | "marginCall" | "delinquent" | "rebookLoss";

/**
 * Mirror of `crank`. `value` is the line's collateral value from valuation accounts,
 * or null when none are passed (then only the stale-data freeze runs, unless the
 * line has no debt).
 */
export function crankPreviewV2(
  lineIn: LineNumbersV2,
  poolIn: PoolNumbersV2,
  value: bigint | null,
  now: number,
): { line: LineNumbersV2; pool: PoolNumbersV2; actions: CrankActionV2[] } {
  let { line, pool } = accrueBoth(lineIn, poolIn, now);
  const actions: CrankActionV2[] = [];
  if (line.state === "active" && now - line.lastAttestation > pool.maxAttestationAge) {
    line = { ...line, state: "frozen", frozenBy: "staleData" };
    actions.push("freezeStale");
  }
  const valued = value ?? unvalued(line);
  if (valued !== null) line = { ...line, collateralValue: valued, valuedAt: now };
  const d = debt(line);
  let v: bigint;
  if (valued !== null) v = valued;
  else if (d === ZERO) v = ZERO;
  else return { line, pool, actions };

  if (line.state === "called" && (d === ZERO || ratioAtLeast(v, d, line.minCollateralBps))) {
    line = { ...line, callDeadline: 0, state: curedState(line) };
    actions.push("cure");
  }
  if ((line.state === "active" || line.state === "frozen") && !ratioAtLeast(v, d, line.callCollateralBps)) {
    line = { ...line, state: "called", callDeadline: now + pool.cureWindow };
    actions.push("marginCall");
  }
  if (line.state === "called" && now > line.callDeadline) {
    line = { ...line, state: "delinquent", delinquentSince: now };
    actions.push("delinquent");
  }
  if (line.state === "delinquent") {
    const loss = unsecured(d, v);
    if (loss !== line.bookedLoss) {
      pool = { ...pool, expectedLoss: toU64(pool.expectedLoss - line.bookedLoss + loss) };
      line = { ...line, bookedLoss: loss };
      actions.push("rebookLoss");
    }
  }
  return { line, pool, actions };
}

// ---------------------------------------------------------------------------
// Default, recovery marks and sales
// ---------------------------------------------------------------------------

export interface SeizureResult {
  slots: SeizureSlot[];
  bookedTotal: bigint;
  leftOwed: bigint;
  writtenOff: bigint;
}

export interface SeizureSlot {
  slot: number;
  mint: string;
  /** Base units moved to the recovery vault (or the cash vault for the stable). */
  seize: bigint;
  /** Value booked for them. */
  booked: bigint;
  /** Haircut recorded with the seizure (0 for the stable). */
  haircutBps: number;
  toCash: boolean;
}

/**
 * Mirror of `declare_default`'s seizure: slot order, until the booked value covers
 * the debt; the stable at face, other assets at their current haircut, rounding the
 * seized amount up when only part is needed.
 */
export function seizurePreview(
  lineIn: LineNumbersV2,
  poolIn: PoolNumbersV2,
  stableMint: string,
  assets: Map<string, AssetNumbers> | Record<string, AssetNumbers>,
  prices: PriceBook,
  now: number,
): Preview<SeizureResult> {
  return attempt<SeizureResult>(() => {
    const { line } = accrueBoth(lineIn, poolIn, now);
    if (line.state !== "delinquent") return { ok: false, error: "InvalidState" };
    const get = (m: string) => (assets instanceof Map ? assets.get(m) : assets[m]);
    let owed = debt(line);
    let bookedTotal = ZERO;
    const slots: SeizureSlot[] = [];
    line.positions.forEach((p, slot) => {
      if (p.amount === ZERO || owed === ZERO) return;
      const asset = get(p.mint);
      if (!asset) throw new PoolMathV2Error("ValuationIncomplete");
      if (p.mint === stableMint) {
        const face = p.amount < owed ? p.amount : owed;
        slots.push({ slot, mint: p.mint, seize: face, booked: face, haircutBps: 0, toCash: true });
        owed -= face;
        bookedTotal += face;
        return;
      }
      const price = needsPrice(asset) ? priceOf(prices, asset.feedId) ?? null : null;
      if (needsPrice(asset) && !price) throw new PoolMathV2Error("ValuationIncomplete");
      const v = assetValue(asset, p.amount, price, poolIn.stableDecimals);
      let seize = p.amount;
      let booked = v;
      if (v > owed) {
        const part = mulDivCeil(p.amount, owed, v);
        seize = part < p.amount ? part : p.amount;
        booked = owed;
      }
      slots.push({ slot, mint: p.mint, seize, booked, haircutBps: asset.haircutBps, toCash: false });
      owed -= booked;
      bookedTotal += booked;
    });
    return { ok: true, slots, bookedTotal, leftOwed: owed, writtenOff: line.principal + line.interestOwed };
  });
}

/**
 * Mirror of `mark_recovery::mark`: `min(recovery_book, value of recovery_amount at the
 * current price and recovery_haircut_bps)`. `price` is required for oracle-priced assets
 * holding seized tokens.
 */
export function markRecoveryValue(asset: AssetNumbers, price: OraclePrice | null, stableDecimals: number): bigint {
  const marked = valueAt(asset, asset.recoveryAmount, price, stableDecimals, asset.recoveryHaircutBps);
  return marked < asset.recoveryBook ? marked : asset.recoveryBook;
}

export interface RecoverySale {
  released: bigint;
  bookReleased: bigint;
  floor: bigint;
  /** `proceeds − released`: how pool value moves. */
  poolValueChange: bigint;
}

/** Mirror of `record_recovery`'s accounting for a sale of `amount` seized tokens. */
export function recordRecoveryPreview(
  assetIn: AssetNumbers,
  amount: bigint,
  proceeds: bigint,
  price: OraclePrice | null,
  stableDecimals: number,
): Preview<RecoverySale> {
  return attempt<RecoverySale>(() => {
    if (amount <= ZERO) return { ok: false, error: "ZeroAmount" };
    if (amount > assetIn.recoveryAmount) return { ok: false, error: "InsufficientRecovery" };
    const asset = { ...assetIn, recoveryValue: markRecoveryValue(assetIn, price, stableDecimals) };
    const all = amount === asset.recoveryAmount;
    const released = all ? asset.recoveryValue : mulDiv(asset.recoveryValue, amount, asset.recoveryAmount);
    const bookReleased = all ? asset.recoveryBook : mulDiv(asset.recoveryBook, amount, asset.recoveryAmount);
    const atPrice = valueAt(asset, amount, price, stableDecimals, asset.recoveryHaircutBps);
    const floor = atPrice > released ? atPrice : released;
    if (proceeds < floor) return { ok: false, error: "ProceedsBelowFloor", released, bookReleased, floor };
    return { ok: true, released, bookReleased, floor, poolValueChange: proceeds - released };
  });
}

// ---------------------------------------------------------------------------
// Harbormaster rules (shared by the keeper and the app's covenant view)
// ---------------------------------------------------------------------------

/** Upper edge of the "near call" band: within 10% (relative) of the call ratio. */
export function callBandBps(callBps: number): number {
  return callBps + Math.floor(callBps / 10);
}

/** Factor the Harbormaster cuts a line to when its ratio is in the near-call band. */
export const CUT_FACTOR_TO_BPS = 7_500;

export type KeeperActionV2 = "cut_factor" | "margin_call";

/**
 * The v2 Harbormaster rules for a line accrued to `now`:
 * - equity below `min_equity` → MarginCall (from Active or Frozen);
 * - collateral ratio at or below `call × 1.1` → CutFactor to 7,500 bps (only if that tightens).
 * The stale-data freeze is the crank's job once an attestation ages out.
 */
export function keeperRules(
  line: Pick<LineNumbersV2, "state" | "minEquity" | "minCollateralBps" | "callCollateralBps" | "availFactorBps">,
  equity: bigint,
  ratioBps: number | null,
): { checks: { equity: boolean; ratio_min: boolean; ratio_clear_of_call: boolean }; actions: KeeperActionV2[] } {
  const checks = {
    equity: equity >= line.minEquity,
    ratio_min: ratioBps === null || ratioBps >= line.minCollateralBps,
    ratio_clear_of_call: ratioBps === null || ratioBps > callBandBps(line.callCollateralBps),
  };
  const actions: KeeperActionV2[] = [];
  const open = line.state !== "defaulted" && line.state !== "closed";
  if (open) {
    if (!checks.ratio_clear_of_call && line.availFactorBps > CUT_FACTOR_TO_BPS) actions.push("cut_factor");
    if (!checks.equity && (line.state === "active" || line.state === "frozen")) actions.push("margin_call");
  }
  return { checks, actions };
}

/** Keys of the accounts a valuation needs, for building remaining accounts. */
export interface ValuationKeys {
  asset: PublicKey;
  price: PublicKey | null;
}
