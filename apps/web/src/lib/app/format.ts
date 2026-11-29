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

/** USDC base units (6 decimals) as "1,250,000.00". Floors, like the program. */
export function fmtUsdc(v: bigint | null | undefined, dp: 0 | 2 | 6 = 2): string {
  if (v === null || v === undefined) return "–";
  const neg = v < ZERO;
  const a = neg ? -v : v;
  const whole = group(a / UNIT);
  if (dp === 0) return `${neg ? "-" : ""}${whole}`;
  const frac = (a % UNIT).toString().padStart(6, "0").slice(0, dp);
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/** Compact USDC: "1.25M", "250K", "980". */
export function fmtUsdcCompact(v: bigint | null | undefined): string {
  if (v === null || v === undefined) return "–";
  const n = Number(v) / 1e6;
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1e9) return `${sign}${trim((a / 1e9).toFixed(2))}B`;
  if (a >= 1e6) return `${sign}${trim((a / 1e6).toFixed(2))}M`;
  if (a >= 1e3) return `${sign}${trim((a / 1e3).toFixed(1))}K`;
  return `${sign}${trim(a.toFixed(2))}`;
}

function trim(s: string): string {
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** USDC base units to a float, for gauges and widths only. */
export function usdcFloat(v: bigint): number {
  return Number(v) / 1e6;
}

/** Basis points as a percentage: 3500 -> "35.0%". */
export function fmtBps(bps: number | null | undefined, dp = 1): string {
  if (bps === null || bps === undefined) return "–";
  return `${(bps / 100).toFixed(dp)}%`;
}

export function fmtPct(fraction: number, dp = 1): string {
  return `${(fraction * 100).toFixed(dp)}%`;
}

export function fmtNav(n: number): string {
  return n.toFixed(6);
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
