/**
 * `poolMath`: a line-for-line mirror of `programs/bollard/src/math.rs` and the
 * accrual and check logic in the instruction handlers.
 *
 * Rules that must stay identical to the program:
 * - every division floors (bigint division truncates, and all operands are >= 0);
 * - accrual only moves `last_accrual` forward when something accrued, or the base is zero;
 * - an instruction accrues the pool, then the line it touches, and nothing else.
 *
 * Amounts are bigint base units (6 decimals). Basis points and unix timestamps are numbers.
 * No bigint literals here: the web app type-checks this file with target ES2017.
 */
import { BPS, SECONDS_PER_YEAR, TRANCHE, type BollardErrorName, type Tranche } from "./constants";
import {
  freezeReasonKey,
  lineStateKey,
  type EnumLike,
  type FreezeReasonKey,
  type LineStateKey,
} from "./labels";

const ZERO = BigInt(0);
const BPS_N = BigInt(BPS);
const YEAR_N = BigInt(SECONDS_PER_YEAR);
const U64_MAX = BigInt("18446744073709551615");

export class PoolMathError extends Error {
  constructor(readonly code: BollardErrorName) {
    super(code);
    this.name = "PoolMathError";
  }
}

// ---------------------------------------------------------------------------
// Normalised account views
// ---------------------------------------------------------------------------

export interface PoolNumbers {
  seniorClaim: bigint;
  seniorLastAccrual: number;
  totalPrincipalOut: bigint;
  interestReceivable: bigint;
  feesOwed: bigint;
  expectedLoss: bigint;
  seniorTargetBps: number;
  protocolFeeBps: number;
  bufferBps: number;
  minFenderBps: number;
  maxAttestationAge: number;
  loosenTimelock: number;
  cureWindow: number;
  pausedDeposits: boolean;
  pausedDraws: boolean;
}

export interface LineNumbers {
  limit: bigint;
  availFactorBps: number;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  minEquity: bigint;
  principal: bigint;
  interestOwed: bigint;
  lastAccrual: number;
  collateral: bigint;
  state: LineStateKey;
  frozenBy: FreezeReasonKey;
  activatesAt: number;
  maturity: number;
  callDeadline: number;
  delinquentSince: number;
  lastAttestation: number;
  lastEquity: bigint;
  bookedLoss: bigint;
}

/** Anything with a decimal `toString()`: Anchor's BN, bigint, number. */
type IntLike = { toString(): string } | bigint | number;
const big = (v: IntLike): bigint => (typeof v === "bigint" ? v : BigInt(v.toString()));
const int = (v: IntLike): number => Number(v.toString());

/** Fields of a decoded Pool account that poolMath reads (Anchor camelCase names). */
export interface PoolAccountLike {
  seniorClaim: IntLike;
  seniorLastAccrual: IntLike;
  totalPrincipalOut: IntLike;
  interestReceivable: IntLike;
  feesOwed: IntLike;
  expectedLoss: IntLike;
  seniorTargetBps: number;
  protocolFeeBps: number;
  bufferBps: number;
  minFenderBps: number;
  maxAttestationAge: IntLike;
  loosenTimelock: IntLike;
  cureWindow: IntLike;
  pausedDeposits: boolean;
  pausedDraws: boolean;
}

/** Fields of a decoded Line account that poolMath reads (Anchor camelCase names). */
export interface LineAccountLike {
  limit: IntLike;
  availFactorBps: number;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  minEquity: IntLike;
  principal: IntLike;
  interestOwed: IntLike;
  lastAccrual: IntLike;
  collateral: IntLike;
  state: EnumLike;
  frozenBy: EnumLike;
  activatesAt: IntLike;
  maturity: IntLike;
  callDeadline: IntLike;
  delinquentSince: IntLike;
  lastAttestation: IntLike;
  lastEquity: IntLike;
  bookedLoss: IntLike;
}

/** Convert a decoded Pool account (BN fields) into plain numbers for poolMath. */
export function toPoolNumbers(a: PoolAccountLike): PoolNumbers {
  return {
    seniorClaim: big(a.seniorClaim),
    seniorLastAccrual: int(a.seniorLastAccrual),
    totalPrincipalOut: big(a.totalPrincipalOut),
    interestReceivable: big(a.interestReceivable),
    feesOwed: big(a.feesOwed),
    expectedLoss: big(a.expectedLoss),
    seniorTargetBps: a.seniorTargetBps,
    protocolFeeBps: a.protocolFeeBps,
    bufferBps: a.bufferBps,
    minFenderBps: a.minFenderBps,
    maxAttestationAge: int(a.maxAttestationAge),
    loosenTimelock: int(a.loosenTimelock),
    cureWindow: int(a.cureWindow),
    pausedDeposits: a.pausedDeposits,
    pausedDraws: a.pausedDraws,
  };
}

/** Convert a decoded Line account (BN fields, enum objects) into plain numbers for poolMath. */
export function toLineNumbers(a: LineAccountLike): LineNumbers {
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
    collateral: big(a.collateral),
    state: lineStateKey(a.state),
    frozenBy: freezeReasonKey(a.frozenBy),
    activatesAt: int(a.activatesAt),
    maturity: int(a.maturity),
    callDeadline: int(a.callDeadline),
    delinquentSince: int(a.delinquentSince),
    lastAttestation: int(a.lastAttestation),
    lastEquity: big(a.lastEquity),
    bookedLoss: big(a.bookedLoss),
  };
}

// ---------------------------------------------------------------------------
// math.rs
// ---------------------------------------------------------------------------

function toU64(v: bigint): bigint {
  if (v < ZERO || v > U64_MAX) throw new PoolMathError("MathOverflow");
  return v;
}

/** `a * b / c`, floored. Throws MathOverflow on c == 0 or a u64 overflow. */
export function mulDiv(a: bigint, b: bigint, c: bigint): bigint {
  if (c === ZERO) throw new PoolMathError("MathOverflow");
  return toU64((a * b) / c);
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

/** `cash - fees_owed + principal_out + interest_receivable - expected_loss`, saturating at 0 (and u64::MAX). */
export function poolValue(
  cash: bigint,
  pool: Pick<PoolNumbers, "feesOwed" | "totalPrincipalOut" | "interestReceivable" | "expectedLoss">,
): bigint {
  const gross = cash + pool.totalPrincipalOut + pool.interestReceivable;
  const less = pool.feesOwed + pool.expectedLoss;
  const v = gross > less ? gross - less : ZERO;
  return v > U64_MAX ? U64_MAX : v;
}

/** Senior is paid first up to its claim; Fender holds the rest. */
export function split(value: bigint, seniorClaim: bigint): { senior: bigint; fender: bigint } {
  const senior = seniorClaim < value ? seniorClaim : value;
  return { senior, fender: value - senior };
}

/** Shares minted for a deposit at NAV (NAV is 1.0 when supply is zero). */
export function sharesForDeposit(amount: bigint, supply: bigint, value: bigint): bigint {
  if (supply === ZERO) return amount;
  if (value === ZERO) throw new PoolMathError("TrancheWipedOut");
  return mulDiv(amount, supply, value);
}

/** USDC paid for redeeming `shares` at NAV. */
export function payoutForRedeem(shares: bigint, supply: bigint, value: bigint): bigint {
  if (shares > supply) throw new PoolMathError("InvalidParams");
  return mulDiv(shares, value, supply);
}

/** `fender_value * 10_000 >= pool_value * min_fender_bps`. */
export function fenderOk(value: bigint, seniorClaim: bigint, minFenderBps: number): boolean {
  return ratioAtLeast(split(value, seniorClaim).fender, value, minFenderBps);
}

// ---------------------------------------------------------------------------
// Accrual (Pool::accrue, Line::accrue)
// ---------------------------------------------------------------------------

/** Pool::accrue: Senior's target yield into `seniorClaim`. Returns a new object. */
export function accruePool<P extends PoolNumbers>(pool: P, now: number): P {
  const dt = now - pool.seniorLastAccrual;
  if (dt <= 0) return pool;
  const inc = accrued(pool.seniorClaim, pool.seniorTargetBps, dt);
  if (inc > ZERO || pool.seniorClaim === ZERO) {
    return { ...pool, seniorClaim: toU64(pool.seniorClaim + inc), seniorLastAccrual: now };
  }
  return pool;
}

/** Line::accrue: borrower interest into `interestOwed` and the pool's `interestReceivable`. */
export function accrueLine<L extends LineNumbers, P extends PoolNumbers>(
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
export function accrueBoth<L extends LineNumbers, P extends PoolNumbers>(
  line: L,
  pool: P,
  now: number,
): { line: L; pool: P } {
  return accrueLine(line, accruePool(pool, now), now);
}

// ---------------------------------------------------------------------------
// Line figures
// ---------------------------------------------------------------------------

export function debt(line: Pick<LineNumbers, "principal" | "interestOwed">): bigint {
  return line.principal + line.interestOwed;
}

export function unsecured(line: Pick<LineNumbers, "principal" | "interestOwed" | "collateral">): bigint {
  const d = debt(line);
  return d > line.collateral ? d - line.collateral : ZERO;
}

/** Collateral as bps of debt, floored; null when there is no debt. */
export function collateralRatioBps(
  line: Pick<LineNumbers, "principal" | "interestOwed" | "collateral">,
): number | null {
  const d = debt(line);
  if (d === ZERO) return null;
  return Number((line.collateral * BPS_N) / d);
}

/** The line's currently available limit: `limit * avail_factor_bps / 10_000`. */
export function availableLimit(line: Pick<LineNumbers, "limit" | "availFactorBps">): bigint {
  return bpsOf(line.limit, line.availFactorBps);
}

/** Seconds since the last attestation, or null if the line was never attested. */
export function attestationAge(line: Pick<LineNumbers, "lastAttestation">, now: number): number | null {
  return line.lastAttestation > 0 ? now - line.lastAttestation : null;
}

/**
 * Unix time after which `crank` freezes an Active line for stale data
 * (`now - last_attestation > max_attestation_age`). A never-attested line is already stale.
 */
export function staleAfter(
  line: Pick<LineNumbers, "lastAttestation">,
  pool: Pick<PoolNumbers, "maxAttestationAge">,
): number {
  return line.lastAttestation + pool.maxAttestationAge;
}

// ---------------------------------------------------------------------------
// Pool snapshot and NAV
// ---------------------------------------------------------------------------

/** NAV per share as a float for display: value / supply, 1.0 when supply is 0. */
export function navPerShare(value: bigint, supply: bigint): number {
  if (supply === ZERO) return 1;
  // Scale to keep 12 significant decimals before converting.
  const scale = BigInt(1_000_000_000_000);
  return Number((value * scale) / supply) / 1e12;
}

export interface PoolSnapshot {
  /** Pool fields after `accrue_pool` at `now` (what the next deposit/redeem sees). */
  pool: PoolNumbers;
  cash: bigint;
  /** Cash not owed to the protocol: `cash - fees_owed`, saturating. */
  freeCash: bigint;
  poolValue: bigint;
  seniorValue: bigint;
  fenderValue: bigint;
  seniorSupply: bigint;
  fenderSupply: bigint;
  seniorNav: number;
  fenderNav: number;
  /** Fender value as bps of pool value (floored); null when the pool is empty. */
  fenderShareBps: number | null;
  /** True when Fender is at or above `min_fender_bps` of pool value. */
  subordinationOk: boolean;
  /** Required cash buffer: `pool_value * buffer_bps / 10_000`. */
  bufferRequired: bigint;
  /** `free_cash - buffer` (negative when below the buffer). */
  cashAboveBuffer: bigint;
  /** Principal out as bps of pool value (floored); null when the pool is empty. */
  utilizationBps: number | null;
}

/**
 * Pool figures as the program computes them in the next pool-only instruction
 * (deposit / redeem): Senior accrued to `now`; line interest counted only as far
 * as it has been accrued on-chain (`interest_receivable`).
 */
export function poolSnapshot(
  poolIn: PoolNumbers,
  cash: bigint,
  seniorSupply: bigint,
  fenderSupply: bigint,
  now: number,
): PoolSnapshot {
  const pool = accruePool(poolIn, now);
  const value = poolValue(cash, pool);
  const { senior, fender } = split(value, pool.seniorClaim);
  const freeCash = cash > pool.feesOwed ? cash - pool.feesOwed : ZERO;
  const bufferRequired = bpsOf(value, pool.bufferBps);
  return {
    pool,
    cash,
    freeCash,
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
    cashAboveBuffer: freeCash - bufferRequired,
    utilizationBps: value === ZERO ? null : Number((pool.totalPrincipalOut * BPS_N) / value),
  };
}

export type Preview<T> = ({ ok: true } & T) | ({ ok: false; error: BollardErrorName } & Partial<T>);

function attempt<T>(fn: () => Preview<T>): Preview<T> {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PoolMathError) return { ok: false, error: e.code } as Preview<T>;
    throw e;
  }
}

/** Mirror of `deposit`: shares minted, or the error the program would return. */
export function previewDeposit(
  poolIn: PoolNumbers,
  cash: bigint,
  shareSupply: bigint,
  tranche: Tranche,
  amount: bigint,
  now: number,
): Preview<{ shares: bigint }> {
  return attempt<{ shares: bigint }>(() => {
    if (amount <= ZERO) return { ok: false, error: "ZeroAmount" };
    if (tranche !== TRANCHE.SENIOR && tranche !== TRANCHE.FENDER) return { ok: false, error: "InvalidTranche" };
    if (poolIn.pausedDeposits) return { ok: false, error: "DepositsPaused" };
    const pool = accruePool(poolIn, now);
    const pv = poolValue(cash, pool);
    const { senior, fender } = split(pv, pool.seniorClaim);
    const value = tranche === TRANCHE.SENIOR ? senior : fender;
    const shares = sharesForDeposit(amount, shareSupply, value);
    if (shares === ZERO) return { ok: false, error: "ZeroAmount", shares };
    if (tranche === TRANCHE.SENIOR && !fenderOk(pv + amount, pool.seniorClaim + amount, pool.minFenderBps)) {
      return { ok: false, error: "SubordinationBreached", shares };
    }
    return { ok: true, shares };
  });
}

/** Mirror of `redeem`: USDC paid out, or the error the program would return. */
export function previewRedeem(
  poolIn: PoolNumbers,
  cash: bigint,
  seniorSupply: bigint,
  fenderSupply: bigint,
  tranche: Tranche,
  shares: bigint,
  now: number,
): Preview<{ payout: bigint }> {
  return attempt<{ payout: bigint }>(() => {
    if (shares <= ZERO) return { ok: false, error: "ZeroAmount" };
    if (tranche !== TRANCHE.SENIOR && tranche !== TRANCHE.FENDER) return { ok: false, error: "InvalidTranche" };
    const pool = accruePool(poolIn, now);
    const pv = poolValue(cash, pool);
    const { senior, fender } = split(pv, pool.seniorClaim);
    const isSenior = tranche === TRANCHE.SENIOR;
    const payout = payoutForRedeem(shares, isSenior ? seniorSupply : fenderSupply, isSenior ? senior : fender);
    if (payout === ZERO) return { ok: false, error: "ZeroAmount", payout };
    const free = cash > pool.feesOwed ? cash - pool.feesOwed : ZERO;
    if (payout > free) return { ok: false, error: "InsufficientLiquidity", payout };
    const pvAfter = pv - payout;
    if (pool.totalPrincipalOut > ZERO && free - payout < bpsOf(pvAfter, pool.bufferBps)) {
      return { ok: false, error: "BelowCashBuffer", payout };
    }
    if (!isSenior && seniorSupply > ZERO && !fenderOk(pvAfter, pool.seniorClaim, pool.minFenderBps)) {
      return { ok: false, error: "SubordinationBreached", payout };
    }
    return { ok: true, payout };
  });
}

/** Mirror of `repay`: interest first, then principal; the protocol fee is a share of interest paid. */
export function previewRepay(
  lineIn: LineNumbers,
  poolIn: PoolNumbers,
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

// ---------------------------------------------------------------------------
// Draw checks (handle_draw, in order)
// ---------------------------------------------------------------------------

export type DrawCheckKey =
  | "active"
  | "beforeMaturity"
  | "drawsOpen"
  | "withinLimit"
  | "collateral"
  | "freshAttestation"
  | "equityCovenant"
  | "fenderCover"
  | "cashBuffer";

export interface DrawCheck {
  key: DrawCheckKey;
  /** Plain-language description of the rule. */
  label: string;
  /** The program error returned when this check fails. */
  error: BollardErrorName;
  pass: boolean;
}

const DRAW_CHECK_META: Record<DrawCheckKey, { label: string; error: BollardErrorName }> = {
  active: { label: "Line is Active", error: "LineNotActive" },
  beforeMaturity: { label: "Before maturity", error: "LineMatured" },
  drawsOpen: { label: "Draws not paused", error: "DrawsPaused" },
  withinLimit: { label: "Principal within available limit", error: "ExceedsAvailableLimit" },
  collateral: { label: "Collateral at or above the minimum ratio", error: "InsufficientCollateral" },
  freshAttestation: { label: "Attestation is fresh", error: "StaleAttestation" },
  equityCovenant: { label: "Attested equity at or above covenant", error: "EquityCovenantBreached" },
  fenderCover: { label: "Unsecured amount covered by Fender", error: "ExceedsFenderCover" },
  cashBuffer: { label: "Pool keeps its cash buffer", error: "BelowCashBuffer" },
};

/**
 * Every `draw` check for `amount`, in the program's order, after accruing the
 * pool and the line to `now`. The program stops at the first failure
 * (`firstFailure`); every check is evaluated here so a UI can show them all.
 * `amount = 0` evaluates the line's current standing.
 */
export function drawChecks(
  lineIn: LineNumbers,
  poolIn: PoolNumbers,
  cash: bigint,
  amount: bigint,
  now: number,
): { checks: DrawCheck[]; firstFailure: BollardErrorName | null } {
  const { line, pool } = accrueBoth(lineIn, poolIn, now);
  const principalAfter = line.principal + amount;
  const debtAfter = debt(line) + amount;
  const pv = poolValue(cash, pool);
  const { fender } = split(pv, pool.seniorClaim);
  const unsecuredAfter = debtAfter > line.collateral ? debtAfter - line.collateral : ZERO;
  const buffer = bpsOf(pv, pool.bufferBps);
  const freeAfter = cash - amount - pool.feesOwed; // checked_sub in the program: negative fails

  const results: Record<DrawCheckKey, boolean> = {
    active: line.state === "active",
    beforeMaturity: now < line.maturity,
    drawsOpen: !pool.pausedDraws,
    withinLimit: principalAfter <= availableLimit(line),
    collateral: ratioAtLeast(line.collateral, debtAfter, line.minCollateralBps),
    freshAttestation: line.lastAttestation > 0 && now - line.lastAttestation <= pool.maxAttestationAge,
    equityCovenant: line.lastEquity >= line.minEquity,
    fenderCover: unsecuredAfter <= fender,
    cashBuffer: freeAfter >= ZERO && freeAfter >= buffer,
  };
  const checks = (Object.keys(DRAW_CHECK_META) as DrawCheckKey[]).map((key) => ({
    key,
    ...DRAW_CHECK_META[key],
    pass: results[key],
  }));
  const failed = checks.find((c) => !c.pass);
  return { checks, firstFailure: failed ? failed.error : null };
}

/**
 * Largest amount `draw` would accept right now (0 when a state, maturity, pause,
 * attestation or covenant check already fails).
 */
export function maxDraw(lineIn: LineNumbers, poolIn: PoolNumbers, cash: bigint, now: number): bigint {
  const { line, pool } = accrueBoth(lineIn, poolIn, now);
  const gate = drawChecks(lineIn, poolIn, cash, ZERO, now).checks;
  const blocking: DrawCheckKey[] = ["active", "beforeMaturity", "drawsOpen", "freshAttestation", "equityCovenant"];
  if (gate.some((c) => blocking.includes(c.key) && !c.pass)) return ZERO;

  const d = debt(line);
  const pv = poolValue(cash, pool);
  const { fender } = split(pv, pool.seniorClaim);
  const limits: bigint[] = [
    availableLimit(line) - line.principal,
    fender + line.collateral - d,
    cash - pool.feesOwed - bpsOf(pv, pool.bufferBps),
  ];
  if (line.minCollateralBps > 0) {
    limits.push((line.collateral * BPS_N) / BigInt(line.minCollateralBps) - d);
  }
  const m = limits.reduce((a, b) => (b < a ? b : a));
  return m > ZERO ? m : ZERO;
}

// ---------------------------------------------------------------------------
// Crank preview (handle_crank)
// ---------------------------------------------------------------------------

export type CrankAction = "freezeStale" | "marginCall" | "delinquent";

/** What `crank` would do to this line at `now`. */
export function crankPreview(
  lineIn: LineNumbers,
  poolIn: PoolNumbers,
  now: number,
): { line: LineNumbers; pool: PoolNumbers; actions: CrankAction[] } {
  let { line, pool } = accrueBoth(lineIn, poolIn, now);
  const actions: CrankAction[] = [];
  if (line.state === "active" && now - line.lastAttestation > pool.maxAttestationAge) {
    line = { ...line, state: "frozen", frozenBy: "staleData" };
    actions.push("freezeStale");
  }
  if (
    (line.state === "active" || line.state === "frozen") &&
    !ratioAtLeast(line.collateral, debt(line), line.callCollateralBps)
  ) {
    line = { ...line, state: "called", callDeadline: now + pool.cureWindow };
    actions.push("marginCall");
  }
  if (line.state === "called" && now > line.callDeadline) {
    const loss = unsecured(line);
    line = { ...line, state: "delinquent", bookedLoss: loss, delinquentSince: now };
    pool = { ...pool, expectedLoss: toU64(pool.expectedLoss + loss) };
    actions.push("delinquent");
  }
  return { line, pool, actions };
}
