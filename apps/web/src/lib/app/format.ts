import type { PublicKey } from "@solana/web3.js";

const ZERO = BigInt(0);
const UNIT = BigInt(1_000_000);

function group(n: bigint): string {
  const s = n.toString();
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ",";
    out += s[i];
  }
  return out;
}

/**
 * Drop the minus sign from a formatted number whose digits are all zero, so a
 * tiny negative amount or a float -0 reads "0.00", never "-0.00".
 */
export function unsignZero(s: string): string {
  return s.startsWith("-") && !/[1-9]/.test(s) ? s.slice(1) : s;
}

/** USDC base units (6 decimals) as "1,250,000.00". Floors, like the program. */
export function fmtUsdc(v: bigint | null | undefined, dp: 0 | 2 | 6 = 2): string {
  if (v === null || v === undefined) return "–";
  const neg = v < ZERO;
  const a = neg ? -v : v;
  const whole = group(a / UNIT);
  const sign = neg ? "-" : "";
  if (dp === 0) return unsignZero(`${sign}${whole}`);
  const frac = (a % UNIT).toString().padStart(6, "0").slice(0, dp);
  return unsignZero(`${sign}${whole}.${frac}`);
}

/** Compact USDC: "1.25M", "250K", "980". */
export function fmtUsdcCompact(v: bigint | null | undefined): string {
  if (v === null || v === undefined) return "–";
  const n = Number(v) / 1e6;
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1e9) return unsignZero(`${sign}${trim((a / 1e9).toFixed(2))}B`);
  if (a >= 1e6) return unsignZero(`${sign}${trim((a / 1e6).toFixed(2))}M`);
  if (a >= 1e3) return unsignZero(`${sign}${trim((a / 1e3).toFixed(1))}K`);
  return unsignZero(`${sign}${trim(a.toFixed(2))}`);
}

function trim(s: string): string {
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** USDC base units to a float, for gauges and widths only. */
export function usdcFloat(v: bigint): number {
  return Number(v) / 1e6;
}

/**
 * Basis points as a percentage: 3500 -> "35.0%". Rounds to `dp`, so use it for
 * parameters (rates, marks, factors). A measured ratio that is compared with a
 * mark goes through `fmtRatioBps`, which never rounds across the mark.
 */
export function fmtBps(bps: number | null | undefined, dp = 1): string {
  if (bps === null || bps === undefined) return "–";
  return unsignZero(`${(bps / 100).toFixed(dp)}%`);
}

export function fmtPct(fraction: number, dp = 1): string {
  return unsignZero(`${(fraction * 100).toFixed(dp)}%`);
}

/**
 * `x / y` in whole basis points, rounded down (or up), from base units; null
 * when `y` is 0. Round down for a ratio that must stay at or above a mark
 * (collateral, Fender share) and up for one that must stay at or below a mark
 * (unsecured against Fender), so the shown figure never crosses the mark the
 * program checks.
 */
export function ratioBpsOf(x: bigint, y: bigint, round: "down" | "up" = "down"): number | null {
  if (y <= ZERO) return null;
  const n = x * BigInt(10_000);
  return Number(round === "up" ? (n + y - BigInt(1)) / y : n / y);
}

/**
 * A ratio in basis points as a percentage with two decimals, truncated rather
 * than rounded: 3499 -> "34.99%", never "35.0%" while the 35% check fails.
 * Pass bps that were already rounded in the safe direction (see `ratioBpsOf`).
 */
export function fmtRatioBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "–";
  const b = Math.trunc(bps);
  const a = Math.abs(b);
  return `${b < 0 ? "-" : ""}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}%`;
}

export function fmtNav(n: number): string {
  return unsignZero(n.toFixed(6));
}

/** "3d 4h", "4h 12m", "12m 05s", "45s". */
export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  const sec = s % 60;
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
  if (m > 0) return sec ? `${m}m ${String(sec).padStart(2, "0")}s` : `${m}m`;
  return `${sec}s`;
}

/** A timelock or deadline as text: "in 1m 30s" or "1m 30s ago". */
export function fmtRelative(target: number, now: number): string {
  const d = target - now;
  return d >= 0 ? `in ${fmtDuration(d)}` : `${fmtDuration(-d)} ago`;
}

export function shortAddr(a: PublicKey | string | null | undefined, n = 4): string {
  if (!a) return "–";
  const s = typeof a === "string" ? a : a.toBase58();
  return s.length <= n * 2 + 1 ? s : `${s.slice(0, n)}…${s.slice(-n)}`;
}

export function shortHash(hex: string, n = 6): string {
  return hex.length <= n * 2 ? hex : `${hex.slice(0, n)}…${hex.slice(-n)}`;
}

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** Unix seconds as a short local date-time: "29 Nov, 14:03:22". */
export function fmtTime(unix: number | null | undefined): string {
  if (!unix) return "–";
  return dateFmt.format(new Date(unix * 1000));
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
export function fmtDate(unix: number | null | undefined): string {
  if (!unix) return "–";
  return dayFmt.format(new Date(unix * 1000));
}

/**
 * Parse a typed USDC amount ("1,000.5") into base units. Returns null for
 * anything that is not a plain non-negative decimal with at most 6 places.
 */
export function parseUsdc(input: string): bigint | null {
  const s = input.replace(/[,_\s]/g, "");
  if (!/^\d*(\.\d{0,6})?$/.test(s) || s === "" || s === ".") return null;
  const [w, f = ""] = s.split(".");
  return BigInt(w || "0") * UNIT + BigInt((f + "000000").slice(0, 6));
}

/** Base units back to an input string without grouping: 1000500000 -> "1000.5". */
export function toUsdcInput(v: bigint): string {
  const whole = (v / UNIT).toString();
  const frac = (v % UNIT).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

/** Parse a percentage ("35", "35.5") into basis points. */
export function parsePctToBps(input: string): number | null {
  const s = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
