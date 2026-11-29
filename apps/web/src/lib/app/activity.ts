/**
 * On-chain history: signatures for an address, their transactions, and the
 * Anchor events in each one's logs. Transactions never change, so each is
 * fetched once and kept in memory; a poll only fetches new signatures.
 */
import type { Program } from "@anchor-lang/core";
import type { Connection, ParsedTransactionWithMeta, PublicKey } from "@solana/web3.js";
import { MEMO_PROGRAM_ID, lineStateLabel, freezeReasonLabel, changeKindLabel, reportHashToHex, type Bollard } from "@bollard/sdk";
import { eventParser } from "./program";
import { fmtBps, fmtUsdc, shortAddr } from "./format";

export interface ChainEvent {
  /** camelCase event name, e.g. "drawn". */
  name: string;
  data: Record<string, unknown>;
}

export interface ActivityItem {
  signature: string;
  slot: number;
  blockTime: number | null;
  events: ChainEvent[];
  memo: string | null;
}

const txCache = new Map<string, ActivityItem>();
const CHUNK = 5;

const camel = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function memoOf(tx: ParsedTransactionWithMeta): string | null {
  for (const ix of tx.transaction.message.instructions) {
    if (!ix.programId.equals(MEMO_PROGRAM_ID)) continue;
    if ("parsed" in ix && typeof ix.parsed === "string") return ix.parsed;
  }
  return null;
}

function toItem(program: Program<Bollard>, signature: string, tx: ParsedTransactionWithMeta | null): ActivityItem | null {
  if (!tx) return null;
  const events: ChainEvent[] = [];
  const logs = tx.meta?.logMessages ?? [];
  try {
    for (const ev of eventParser(program).parseLogs(logs)) {
      events.push({ name: camel(ev.name), data: ev.data as Record<string, unknown> });
    }
  } catch {
    // A log the coder cannot decode should not hide the rest of the history.
  }
  return { signature, slot: tx.slot, blockTime: tx.blockTime ?? null, events, memo: memoOf(tx) };
}

/** Successful program transactions touching `address`, newest first, with decoded events. */
export async function fetchActivity(
  connection: Connection,
  program: Program<Bollard>,
  address: PublicKey,
  limit: number,
): Promise<ActivityItem[]> {
  const sigs = await connection.getSignaturesForAddress(address, { limit }, "confirmed");
  const ok = sigs.filter((s) => !s.err);
  const missing = ok.map((s) => s.signature).filter((s) => !txCache.has(s));
  // Public devnet rate-limits getTransaction per IP. Fetch in small chunks and,
  // if refused, show what is already known; the next poll fills in the rest.
  for (let i = 0; i < missing.length; i += CHUNK) {
    const chunk = missing.slice(i, i + CHUNK);
    let txs: (ParsedTransactionWithMeta | null)[];
    try {
      txs = await connection.getParsedTransactions(chunk, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    } catch (e) {
      const haveSome = ok.some((s) => txCache.has(s.signature));
      if (haveSome && /429|Too many requests/i.test(String(e))) break;
      throw e;
    }
    txs.forEach((tx, j) => {
      const item = toItem(program, chunk[j], tx);
      if (item) txCache.set(chunk[j], item);
    });
    if (i + CHUNK < missing.length) await new Promise((r) => setTimeout(r, 300));
  }
  return ok.map((s) => txCache.get(s.signature)).filter((x): x is ActivityItem => !!x && x.events.length > 0);
}

// ---------------------------------------------------------------------------
// Event descriptions
// ---------------------------------------------------------------------------

type Num = { toString(): string };
const big = (v: unknown): bigint => (v === undefined || v === null ? BigInt(0) : BigInt((v as Num).toString()));
const key = (v: unknown): string => (v && typeof (v as PublicKey).toBase58 === "function" ? (v as PublicKey).toBase58() : String(v ?? ""));
const pick = (d: Record<string, unknown>, ...names: string[]) => {
  for (const n of names) if (d[n] !== undefined) return d[n];
  return undefined;
};
const tranche = (v: unknown) => (Number(v) === 0 ? "Senior" : "Fender");

export type EventTone = "neutral" | "ok" | "warn" | "breach" | "rope";

export interface EventLine {
  /** Short verb phrase for the event type, e.g. "Draw". */
  kind: string;
  text: string;
  tone: EventTone;
  /** Line address the event concerns, if any. */
  line?: string;
  reportHash?: string;
}

/** Plain-language description of one program event. `lineName` resolves a line address to its label. */
export function describeEvent(ev: ChainEvent, lineName: (addr: string) => string): EventLine {
  const d = ev.data;
  const line = d.line !== undefined ? key(d.line) : undefined;
  const ln = line ? lineName(line) : "";
  switch (ev.name) {
    case "deposited":
      return { kind: "Deposit", tone: "rope", text: `${shortAddr(key(d.lender))} deposited ${fmtUsdc(big(d.amount))} USDC into ${tranche(d.tranche)} for ${fmtUsdc(big(d.shares))} shares` };
    case "redeemed":
      return { kind: "Redeem", tone: "neutral", text: `${shortAddr(key(d.lender))} redeemed ${fmtUsdc(big(d.shares))} ${tranche(d.tranche)} shares for ${fmtUsdc(big(d.amount))} USDC` };
    case "drawn":
      return { kind: "Draw", tone: "rope", line, text: `${ln} drew ${fmtUsdc(big(d.amount))} USDC; principal now ${fmtUsdc(big(d.principal))}` };
    case "repaid":
      return {
        kind: "Repay",
        tone: "ok",
        line,
        text: `${ln} repaid ${fmtUsdc(big(pick(d, "interestPaid", "interest_paid")))} interest and ${fmtUsdc(big(pick(d, "principalPaid", "principal_paid")))} principal`,
      };
    case "collateralPosted":
      return { kind: "Collateral", tone: "ok", line, text: `${fmtUsdc(big(d.amount))} USDC collateral posted to ${ln}; ${fmtUsdc(big(d.collateral))} held` };
    case "collateralWithdrawn":
      return { kind: "Collateral", tone: "neutral", line, text: `${fmtUsdc(big(d.amount))} USDC collateral withdrawn from ${ln}; ${fmtUsdc(big(d.collateral))} held` };
    case "attestationPosted": {
      const raw = pick(d, "reportHash", "report_hash") as ArrayLike<number> | undefined;
      return {
        kind: "Attestation",
        tone: "neutral",
        line,
        reportHash: raw ? reportHashToHex(raw) : undefined,
        text: `Harbormaster attested ${ln}: equity ${fmtUsdc(big(d.equity), 0)} USDC`,
      };
    }
    case "lineStateChanged": {
      const to = lineStateLabel(d.to as Record<string, unknown>);
      const from = lineStateLabel(d.from as Record<string, unknown>);
      const why = pick(d, "frozenBy", "frozen_by");
      let reason = "";
      try {
        if (to === "Frozen" && why) reason = ` (${freezeReasonLabel(why as Record<string, unknown>).toLowerCase()})`;
      } catch {
        reason = "";
      }
      const tone: EventTone = to === "Active" ? "ok" : to === "Frozen" || to === "Called" ? "warn" : to === "Delinquent" || to === "Defaulted" ? "breach" : "neutral";
      return { kind: "State", tone, line, text: `${ln} moved from ${from} to ${to}${reason}` };
    }
    case "factorChanged":
      return { kind: "Factor", tone: "warn", line, text: `${ln} available factor changed from ${fmtBps(Number(d.from), 0)} to ${fmtBps(Number(d.to), 0)}` };
    case "changeQueued":
      return {
        kind: "Queued",
        tone: "neutral",
        line,
        text: `${changeKindLabel(d.kind as Record<string, unknown>)} queued for ${ln}: ${changeValueText(d.kind, big(d.value))}`,
      };
    case "changeExecuted":
      return {
        kind: "Executed",
        tone: "ok",
        line,
        text: `${changeKindLabel(d.kind as Record<string, unknown>)} executed on ${ln}: ${changeValueText(d.kind, big(d.value))}`,
      };
    case "lineOpened":
      return { kind: "Opened", tone: "rope", line, text: `Line ${String(d.id)} opened for ${shortAddr(key(d.borrower))} with SWL ${fmtUsdc(big(d.limit), 0)} USDC` };
    case "lineDefaulted":
      return {
        kind: "Default",
        tone: "breach",
        line,
        text: `${ln} defaulted: ${fmtUsdc(big(pick(d, "collateralSeized", "collateral_seized")), 0)} collateral seized, ${fmtUsdc(
          big(pick(d, "principalWrittenOff", "principal_written_off")),
          0,
        )} principal written off`,
      };
    case "lossRebooked":
      return { kind: "Loss", tone: "breach", line, text: `${ln} booked loss now ${fmtUsdc(big(pick(d, "bookedLoss", "booked_loss")), 0)} USDC` };
    case "pauseSet":
      return { kind: "Pause", tone: "warn", text: `Deposits ${d.deposits ? "paused" : "open"}, draws ${d.draws ? "paused" : "open"}` };
    case "feesWithdrawn":
      return { kind: "Fees", tone: "neutral", text: `${fmtUsdc(big(d.amount))} USDC of protocol fees withdrawn` };
    case "poolInitialized":
      return { kind: "Pool", tone: "rope", text: "Pool initialized" };
    default:
      return { kind: ev.name, tone: "neutral", line, text: ev.name };
  }
}

function changeValueText(kind: unknown, value: bigint): string {
  const k = kind && typeof kind === "object" ? Object.keys(kind)[0] : String(kind);
  return /restore/i.test(k ?? "") ? `factor to ${fmtBps(Number(value), 0)}` : `SWL to ${fmtUsdc(value, 0)} USDC`;
}
