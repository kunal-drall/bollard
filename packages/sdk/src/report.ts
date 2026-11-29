import { utils } from "@anchor-lang/core";

/**
 * Harbormaster attestation report, version 1. The keeper sends the exact JSON
 * string from `encodeReport` as a Memo in the same transaction as
 * `post_attestation`, whose `report_hash` is `sha256(json)`. Anyone can fetch the
 * transaction, read the memo and recompute the hash with `hashReport`.
 *
 * Amounts are decimal strings of USDC base units (6 decimals).
 */
export interface HarbormasterReport {
  v: 1;
  /** Line account address. */
  line: string;
  /** Line id. */
  id: number;
  /** v0 equity: USDC balance of the draw wallet's ATA + line collateral. */
  equity: string;
  min_equity: string;
  collateral: string;
  /** Debt (principal + interest) accrued to `ts`. */
  debt: string;
  /** Collateral as bps of debt; null when the line has no debt. */
  ratio_bps: number | null;
  min_ratio_bps: number;
  call_ratio_bps: number;
  checks: {
    /** equity >= min_equity */
    equity: boolean;
    /** ratio >= min ratio (or no debt) */
    ratio_min: boolean;
    /** ratio is more than 10% above the call ratio (or no debt) */
    ratio_clear_of_call: boolean;
  };
  /** Tightening applied in the same transaction. */
  actions: Array<"cut_factor" | "margin_call">;
  /** How equity was measured. */
  src: string;
  /** Unix seconds when the keeper built the report. */
  ts: number;
}

/** Compact JSON with a fixed key order, so the same report always hashes the same. */
export function encodeReport(r: HarbormasterReport): string {
  return JSON.stringify({
    v: r.v,
    line: r.line,
    id: r.id,
    equity: r.equity,
    min_equity: r.min_equity,
    collateral: r.collateral,
    debt: r.debt,
    ratio_bps: r.ratio_bps,
    min_ratio_bps: r.min_ratio_bps,
    call_ratio_bps: r.call_ratio_bps,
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

/** sha256 of the UTF-8 memo string, as hex. */
export function hashReportHex(json: string): string {
  return utils.sha256.hash(json);
}

/** sha256 of the UTF-8 memo string, as the 32 bytes `post_attestation` takes. */
export function hashReport(json: string): number[] {
  const hex = hashReportHex(json);
  const out: number[] = [];
  for (let i = 0; i < 64; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

/** Hex form of an on-chain `last_report_hash` ([u8; 32]). */
export function reportHashToHex(bytes: ArrayLike<number>): string {
  return Array.prototype.map.call(bytes, (b: number) => b.toString(16).padStart(2, "0")).join("");
}

/** True when `json` (a memo string) hashes to the on-chain `last_report_hash`. */
export function verifyReport(json: string, onchainHash: ArrayLike<number>): boolean {
  return hashReportHex(json) === reportHashToHex(onchainHash);
}
