import { hashReport, hashReportHex, reportHashToHex } from "../report";

export { hashReport, hashReportHex, reportHashToHex };

/**
 * Harbormaster attestation report, version 2 (bollard_v2 pools). As in v1, the
 * keeper sends the exact JSON from `encodeReportV2` as a Memo in the same
 * transaction as `post_attestation`, whose `report_hash` is `sha256(json)`.
 *
 * Amounts are decimal strings of stable base units (6 decimals). Prices are the
 * Pyth integers the valuation used (`price × 10^expo`), so anyone can recompute
 * the collateral value from the line's positions.
 */
export interface HarbormasterReportV2 {
  v: 2;
  pool: string;
  line: string;
  id: number;
  /** Equity: draw-wallet stable balance + line collateral at market value. */
  equity: string;
  min_equity: string;
  /** Draw-wallet stable balance (part of equity). */
  wallet: string;
  /** Collateral at market value (no haircut). */
  collateral_market: string;
  /** Collateral value as the program counts it (haircut, concentration-capped). */
  collateral_value: string;
  /** Debt (principal + interest) accrued to `ts`. */
  debt: string;
  ratio_bps: number | null;
  min_ratio_bps: number;
  call_ratio_bps: number;
  /** Pyth prices used, by feed id (hex). */
  prices: Array<{ feed: string; price: string; expo: number; t: number }>;
  checks: { equity: boolean; ratio_min: boolean; ratio_clear_of_call: boolean };
  actions: Array<"cut_factor" | "margin_call">;
  src: string;
  ts: number;
}

/** Compact JSON with a fixed key order, so the same report always hashes the same. */
export function encodeReportV2(r: HarbormasterReportV2): string {
  return JSON.stringify({
    v: r.v,
    pool: r.pool,
    line: r.line,
    id: r.id,
    equity: r.equity,
    min_equity: r.min_equity,
    wallet: r.wallet,
    collateral_market: r.collateral_market,
    collateral_value: r.collateral_value,
    debt: r.debt,
    ratio_bps: r.ratio_bps,
    min_ratio_bps: r.min_ratio_bps,
    call_ratio_bps: r.call_ratio_bps,
    prices: r.prices.map((p) => ({ feed: p.feed, price: p.price, expo: p.expo, t: p.t })),
    checks: {
      equity: r.checks.equity,
      ratio_min: r.checks.ratio_min,
      ratio_clear_of_call: r.checks.ratio_clear_of_call,
    },
    actions: r.actions,
    src: r.src,
    ts: r.ts,
  });
}

/** True when `json` (a memo string) hashes to the on-chain `last_report_hash`. */
export function verifyReportV2(json: string, onchainHash: ArrayLike<number>): boolean {
  return hashReportHex(json) === reportHashToHex(onchainHash);
}
