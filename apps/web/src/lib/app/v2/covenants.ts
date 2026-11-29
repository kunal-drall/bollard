/**
 * The v2 draw checklist with a reason per check, and the collateral what-ifs the
 * console needs. Pass/fail comes from the SDK's `drawChecksV2` (the program's
 * order and formulas); the reasons recompute the same figures so the numbers
 * shown are the ones the program compares. Collateral is the line's valuation:
 * oracle (or par) value after each asset's haircut, capped at its max share.
 */
import { v2 } from "@bollard/sdk";
import { fmtBps, fmtDate, fmtDuration, fmtRatioBps, fmtUsdc, ratioBpsOf } from "../format";
import type { LineViewV2, PoolBundleV2 } from "./models";

const { poolMath } = v2;
const ZERO = BigInt(0);
const BPS = BigInt(10_000);

export interface CheckRowV2 {
  key: v2.DrawCheckKeyV2;
  n: number;
  label: string;
  pass: boolean;
  reason: string;
  error: v2.BollardV2ErrorName;
}

export function drawChecklistV2(
  view: LineViewV2,
  pool: PoolBundleV2,
  assets: Map<string, v2.AssetNumbers>,
  prices: Map<string, v2.OraclePrice>,
  amount: bigint,
  nowIn: number,
): { rows: CheckRowV2[]; firstFailure: CheckRowV2 | null; firstError: v2.BollardV2ErrorName | null } {
  const now = Math.max(nowIn, view.numbers.lastAccrual, pool.numbers.seniorLastAccrual);
  const { line, pool: p } = poolMath.accrueBoth(view.numbers, pool.numbers, now);
  const valuation = poolMath.tryValueLine(line, assets, prices, pool.numbers.stableDecimals);
  const value = valuation ? valuation.value : poolMath.unvalued(line);
  const { checks, firstFailure } = poolMath.drawChecksV2(view.numbers, pool.numbers, value, amount, now);
  const sym = pool.symbols.stable;
  const available = poolMath.availableLimit(line);
  const debtAfter = poolMath.debt(line) + amount;
  const pv = poolMath.poolValue(p);
  const { fender } = poolMath.split(pv, p.seniorClaim);
  const free = poolMath.freeCash(p);
  const buffer = poolMath.bpsOf(pv, p.bufferBps);
  const after = amount > ZERO ? " after this draw" : "";
  const age = line.lastAttestation > 0 ? now - line.lastAttestation : null;
  const v = value ?? ZERO;
  const unsecuredAfter = debtAfter > v ? debtAfter - v : ZERO;

  const reasons: Record<v2.DrawCheckKeyV2, string> = {
    active:
      line.state === "active"
        ? "The line is Active."
        : `The line is ${v2.lineStateLabel(line.state)}${line.state === "frozen" && line.frozenBy !== "none" ? ` (${v2.freezeReasonLabel(line.frozenBy).toLowerCase()})` : ""}; only Active lines can draw.`,
    beforeMaturity:
      now < line.maturity ? `Matures ${fmtDate(line.maturity)}, in ${fmtDuration(line.maturity - now)}.` : `Matured ${fmtDuration(now - line.maturity)} ago. It can be repaid, not drawn.`,
    drawsOpen: p.pausedDraws ? "Draws are paused for the whole pool." : "Draws are open.",
    withinLimit: `Principal${after} ${fmtUsdc(line.principal + amount, 0)} of ${fmtUsdc(available, 0)} available (${fmtBps(line.availFactorBps, 0)} of SWL ${fmtUsdc(line.limit, 0)}).`,
    collateral:
      value === null
        ? "The collateral cannot be valued right now: a held asset's Pyth price is missing or older than the pool allows."
        : debtAfter === ZERO
          ? `No debt yet; collateral value ${fmtUsdc(v, 0)} ${sym}.`
          : `Collateral value ${fmtUsdc(v, 0)} is ${fmtRatioBps(ratioBpsOf(v, debtAfter))} of debt${after}; minimum ${fmtRatioBps(line.minCollateralBps)}.`,
    freshAttestation:
      age === null
        ? "Never attested. A line needs a fresh Harbormaster attestation to draw."
        : age <= p.maxAttestationAge
          ? `Attested ${fmtDuration(age)} ago; stale after ${fmtDuration(p.maxAttestationAge)}.`
          : `Last attestation is ${fmtDuration(age)} old; the limit is ${fmtDuration(p.maxAttestationAge)}.`,
    equityCovenant: `Attested equity ${fmtUsdc(line.lastEquity, 0)} against a covenant of ${fmtUsdc(line.minEquity, 0)} ${sym}.`,
    fenderCover: `Unsecured${after} ${fmtUsdc(unsecuredAfter, 0)} against Fender ${fmtUsdc(fender, 0)}.`,
    cashBuffer:
      free < amount
        ? `The pool has ${fmtUsdc(free, 0)} of free cash; this draw is larger.`
        : `Free cash${after} ${fmtUsdc(free - amount, 0)} against a buffer of ${fmtUsdc(buffer, 0)}.`,
  };
  const rows = checks.map((c, i) => ({ key: c.key, n: i + 1, label: c.label, pass: c.pass, reason: reasons[c.key], error: c.error }));
  return { rows, firstFailure: rows.find((r) => !r.pass) ?? null, firstError: firstFailure };
}

/** The line's positions with `delta` base units of `mint` added (negative to remove); a new mint takes the first free slot. */
export function withDelta(line: Pick<v2.LineNumbersV2, "positions">, mint: string, delta: bigint): v2.LineNumbersV2["positions"] {
  const out = line.positions.map((p) => ({ ...p }));
  const i = out.findIndex((p) => p.mint === mint);
  if (i >= 0) {
    out[i]!.amount = out[i]!.amount + delta;
    return out;
  }
  const free = out.findIndex((p) => p.amount === ZERO);
  if (free >= 0 && delta > ZERO) out[free] = { mint, amount: delta };
  return out;
}

/** Collateral value after posting (`delta` > 0) or withdrawing (< 0) `mint`; null when it cannot be valued. */
export function valueAfter(
  view: LineViewV2,
  pool: PoolBundleV2,
  assets: Map<string, v2.AssetNumbers>,
  prices: Map<string, v2.OraclePrice>,
  mint: string,
  delta: bigint,
): bigint | null {
  const positions = withDelta(view.numbers, mint, delta);
  return poolMath.tryValueLine({ positions }, assets, prices, pool.numbers.stableDecimals)?.value ?? null;
}

/**
 * Most of `mint` the borrower can withdraw now: with debt, the value after must meet
 * the minimum ratio and leave the unsecured part within Fender (found by bisection,
 * since max-share caps make value non-linear in the amount). With no debt, all of it.
 */
export function maxWithdrawV2(
  view: LineViewV2,
  pool: PoolBundleV2,
  assets: Map<string, v2.AssetNumbers>,
  prices: Map<string, v2.OraclePrice>,
  mint: string,
  nowIn: number,
): bigint | null {
  const held = view.numbers.positions.find((p) => p.mint === mint)?.amount ?? ZERO;
  if (held === ZERO) return ZERO;
  const now = Math.max(nowIn, view.numbers.lastAccrual, pool.numbers.seniorLastAccrual);
  const { line, pool: p } = poolMath.accrueBoth(view.numbers, pool.numbers, now);
  const debt = poolMath.debt(line);
  if (line.state !== "active" && line.state !== "defaulted") return ZERO;
  if (debt === ZERO) return held;
  if (line.state !== "active") return ZERO;
  const { fender } = poolMath.split(poolMath.poolValue(p), p.seniorClaim);
  const ok = (x: bigint): boolean | null => {
    const v = valueAfter(view, pool, assets, prices, mint, -x);
    if (v === null) return null;
    return v * BPS >= debt * BigInt(line.minCollateralBps) && (debt > v ? debt - v : ZERO) <= fender;
  };
  const base = ok(ZERO);
  if (base === null) return null;
  if (!base) return ZERO;
  let lo = ZERO;
  let hi = held;
  if (ok(hi)) return hi;
  while (hi - lo > BigInt(1)) {
    const mid = (lo + hi) / BigInt(2);
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** A line can close once debt, booked loss and every position are zero (and it is not Closed). */
export function canClose(n: v2.LineNumbersV2): boolean {
  return n.state !== "closed" && n.principal === ZERO && n.interestOwed === ZERO && n.bookedLoss === ZERO && n.positions.every((p) => p.amount === ZERO);
}
