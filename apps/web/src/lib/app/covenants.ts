/**
 * The draw checklist with a reason for every line. Pass/fail comes from the
 * SDK's `poolMath.drawChecks` (the program's own order and formulas); the
 * reason text recomputes the same figures so the numbers shown are the ones
 * the program compares.
 */
import { poolMath, lineStateLabel, freezeReasonLabel, type BollardErrorName, type DrawCheckKey } from "@bollard/sdk";
import type { LineView, PoolBundle } from "./models";
import { fmtBps, fmtDate, fmtDuration, fmtRatioBps, fmtUsdc, ratioBpsOf } from "./format";

const ZERO = BigInt(0);
const BPS = BigInt(10_000);

export interface CheckRow {
  key: DrawCheckKey;
  /** Program order, 1-9 (matches the error messages "Draw check N"). */
  n: number;
  label: string;
  pass: boolean;
  reason: string;
  error: BollardErrorName;
}

export function drawChecklist(
  view: LineView,
  pool: PoolBundle,
  amount: bigint,
  nowIn: number,
): { rows: CheckRow[]; firstFailure: CheckRow | null } {
  const now = Math.max(nowIn, view.numbers.lastAccrual, pool.numbers.seniorLastAccrual);
  const { checks } = poolMath.drawChecks(view.numbers, pool.numbers, pool.cash, amount, now);
  const { line, pool: p } = poolMath.accrueBoth(view.numbers, pool.numbers, now);

  const available = poolMath.availableLimit(line);
  const principalAfter = line.principal + amount;
  const debtAfter = poolMath.debt(line) + amount;
  const pv = poolMath.poolValue(pool.cash, p);
  const { fender } = poolMath.split(pv, p.seniorClaim);
  const unsecuredAfter = debtAfter > line.collateral ? debtAfter - line.collateral : ZERO;
  const buffer = poolMath.bpsOf(pv, p.bufferBps);
  const freeAfter = pool.cash - amount - p.feesOwed;
  const after = amount > ZERO ? " after this draw" : "";
  const age = line.lastAttestation > 0 ? now - line.lastAttestation : null;

  const reasons: Record<DrawCheckKey, string> = {
    active:
      line.state === "active"
        ? "The line is Active."
        : `The line is ${lineStateLabel(line.state)}${
            line.state === "frozen" && line.frozenBy !== "none" ? ` (${freezeReasonLabel(line.frozenBy).toLowerCase()})` : ""
          }; only Active lines can draw.`,
    beforeMaturity:
      now < line.maturity
        ? `Matures ${fmtDate(line.maturity)}, in ${fmtDuration(line.maturity - now)}.`
        : `Matured ${fmtDuration(now - line.maturity)} ago. It can be repaid, not drawn.`,
    drawsOpen: p.pausedDraws ? "Draws are paused for the whole pool." : "Draws are open.",
    withinLimit: `Principal${after} ${fmtUsdc(principalAfter, 0)} of ${fmtUsdc(available, 0)} available (${fmtBps(
      line.availFactorBps,
      0,
    )} of SWL ${fmtUsdc(line.limit, 0)}).`,
    collateral:
      debtAfter === ZERO
        ? `No debt yet; ${fmtUsdc(line.collateral, 0)} collateral posted.`
        : `Collateral ${fmtUsdc(line.collateral, 0)} is ${fmtRatioBps(ratioBpsOf(line.collateral, debtAfter))} of debt${after}; minimum ${fmtRatioBps(
            line.minCollateralBps,
          )}.`,
    freshAttestation:
      age === null
        ? "Never attested. A line needs a fresh Harbormaster attestation to draw."
        : age <= p.maxAttestationAge
          ? `Attested ${fmtDuration(age)} ago; stale after ${fmtDuration(p.maxAttestationAge)}.`
          : `Last attestation is ${fmtDuration(age)} old; the limit is ${fmtDuration(p.maxAttestationAge)}.`,
    equityCovenant: `Attested equity ${fmtUsdc(line.lastEquity, 0)} against a covenant of ${fmtUsdc(line.minEquity, 0)}.`,
    fenderCover: `Unsecured${after} ${fmtUsdc(unsecuredAfter, 0)} against Fender ${fmtUsdc(fender, 0)}.`,
    cashBuffer:
      freeAfter < ZERO
        ? `The pool has ${fmtUsdc(pool.cash - p.feesOwed, 0)} of free cash; this draw is larger.`
        : `Free cash${after} ${fmtUsdc(freeAfter, 0)} against a buffer of ${fmtUsdc(buffer, 0)}.`,
  };

  const rows = checks.map((c, i) => ({ key: c.key, n: i + 1, label: c.label, pass: c.pass, reason: reasons[c.key], error: c.error }));
  return { rows, firstFailure: rows.find((r) => !r.pass) ?? null };
}

/**
 * Largest collateral withdrawal the program would accept now: the line must
 * stay at or above its minimum ratio, and its unsecured debt within Fender.
 * Only Active (or Defaulted, with leftover collateral) lines can withdraw.
 */
export function maxWithdraw(view: LineView, pool: PoolBundle, nowIn: number): bigint {
  const now = Math.max(nowIn, view.numbers.lastAccrual, pool.numbers.seniorLastAccrual);
  const { line, pool: p } = poolMath.accrueBoth(view.numbers, pool.numbers, now);
  if (line.state !== "active" && line.state !== "defaulted") return ZERO;
  const debt = poolMath.debt(line);
  const { fender } = poolMath.split(poolMath.poolValue(pool.cash, p), p.seniorClaim);
  const forRatio = (debt * BigInt(line.minCollateralBps) + BPS - BigInt(1)) / BPS;
  const forFender = debt > fender ? debt - fender : ZERO;
  const keep = forRatio > forFender ? forRatio : forFender;
  return line.collateral > keep ? line.collateral - keep : ZERO;
}
