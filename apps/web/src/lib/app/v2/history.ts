/**
 * bollard_v2 history from transactions: signatures for an address, each
 * transaction's logs, and the Anchor events in them (including events emitted
 * inside a Squads execution). Transactions never change, so each one is fetched
 * once per session; a poll only fetches signatures it has not seen.
 *
 * The pool charts are rebuilt from these events. Walking back from the live Pool
 * account, every event that moves booked cash, fees, pending payouts or principal
 * is undone in turn, which gives the exact state after each transaction in the
 * window. NAV points are the prices the program actually used: deposits,
 * Fender redemptions and processed epochs.
 */
import type { Connection, ParsedTransactionWithMeta, PublicKey } from "@solana/web3.js";
import { MEMO_PROGRAM_ID, v2 } from "@bollard/sdk";
import { fmtBps, fmtUsdc, shortAddr } from "../format";
import { eventParserV2, type ProgramV2 } from "./program";
import type { PoolBundleV2 } from "./models";

const ZERO = BigInt(0);

export interface ChainEventV2 {
  /** camelCase event name, e.g. "drawn". */
  name: string;
  data: Record<string, unknown>;
}

export interface ActivityItemV2 {
  signature: string;
  slot: number;
  blockTime: number | null;
  events: ChainEventV2[];
  memo: string | null;
}

const txCache = new Map<string, ActivityItemV2 | null>();
const CHUNK = 5;
const camel = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function memoOf(tx: ParsedTransactionWithMeta): string | null {
  for (const ix of tx.transaction.message.instructions) {
    if (!ix.programId.equals(MEMO_PROGRAM_ID)) continue;
    if ("parsed" in ix && typeof ix.parsed === "string") return ix.parsed;
  }
  return null;
}

function toItem(program: ProgramV2, signature: string, tx: ParsedTransactionWithMeta | null): ActivityItemV2 | null {
  if (!tx) return null;
  const events: ChainEventV2[] = [];
  try {
    for (const ev of eventParserV2(program).parseLogs(tx.meta?.logMessages ?? [])) {
      events.push({ name: camel(ev.name), data: ev.data as Record<string, unknown> });
    }
  } catch {
    // An undecodable log must not hide the rest of the history.
  }
  return { signature, slot: tx.slot, blockTime: tx.blockTime ?? null, events, memo: memoOf(tx) };
}

export interface ActivityPage {
  /** Successful transactions with at least one bollard_v2 event, newest first. */
  items: ActivityItemV2[];
  /** Every successful signature in the window was read (no gap from rate limiting). */
  complete: boolean;
  /** Oldest signature in the window, for "load older". */
  oldest: string | null;
  /** The address has no older transactions. */
  exhausted: boolean;
  /** Unix time of the oldest transaction read. */
  oldestTime: number | null;
}

/**
 * Successful transactions touching `address`, newest first, with decoded events.
 * `limit` signatures are read (in pages of up to 1,000). If the RPC rate-limits
 * part-way, the page stops at the first unread transaction and says so.
 */
export async function fetchActivityV2(
  connection: Connection,
  program: ProgramV2,
  address: PublicKey,
  limit: number,
  opts: { maxSlot?: number } = {},
): Promise<ActivityPage> {
  const sigs = await connection.getSignaturesForAddress(address, { limit: Math.min(limit, 1000) }, "confirmed");
  const ok = sigs.filter((s) => !s.err && (opts.maxSlot === undefined || s.slot <= opts.maxSlot));
  const missing = ok.map((s) => s.signature).filter((s) => !txCache.has(s));
  let rateLimited = false;
  for (let i = 0; i < missing.length; i += CHUNK) {
    const chunk = missing.slice(i, i + CHUNK);
    let txs: (ParsedTransactionWithMeta | null)[];
    try {
      txs = await connection.getParsedTransactions(chunk, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    } catch (e) {
      if (/429|Too many requests/i.test(String(e)) && (i > 0 || ok.some((s) => txCache.has(s.signature)))) {
        rateLimited = true;
        break;
      }
      throw e;
    }
    txs.forEach((tx, j) => txCache.set(chunk[j]!, toItem(program, chunk[j]!, tx)));
    if (i + CHUNK < missing.length) await new Promise((r) => setTimeout(r, 300));
  }
  // Keep the newest contiguous run of read transactions: the reconstruction needs no gaps.
  const items: ActivityItemV2[] = [];
  let complete = !rateLimited;
  let oldestTime: number | null = null;
  for (const s of ok) {
    if (!txCache.has(s.signature)) {
      complete = false;
      break;
    }
    const item = txCache.get(s.signature);
    if (item) {
      oldestTime = item.blockTime ?? oldestTime;
      if (item.events.length) items.push(item);
    }
  }
  return {
    items,
    complete,
    oldest: sigs.length ? sigs[sigs.length - 1]!.signature : null,
    exhausted: sigs.length < Math.min(limit, 1000),
    oldestTime,
  };
}

// ---------------------------------------------------------------------------
// Field helpers
// ---------------------------------------------------------------------------

type Num = { toString(): string };
export const evBig = (v: unknown): bigint => (v === undefined || v === null ? ZERO : BigInt((v as Num).toString()));
export const evKey = (v: unknown): string =>
  v && typeof (v as PublicKey).toBase58 === "function" ? (v as PublicKey).toBase58() : String(v ?? "");
const pick = (d: Record<string, unknown>, ...names: string[]) => {
  for (const n of names) if (d[n] !== undefined) return d[n];
  return undefined;
};
export const evField = pick;

// ---------------------------------------------------------------------------
// Reconstruction
// ---------------------------------------------------------------------------

export interface BookPoint {
  /** Unix time: the state holds from here until the next point. */
  t: number;
  principal: bigint;
  free: bigint;
  /** principal ÷ (principal + free cash), in bps; null when both are 0. */
  utilizationBps: number | null;
  signature: string | null;
}

export interface NavPoint {
  t: number;
  tranche: 0 | 1;
  nav: number;
  source: "deposit" | "redeem" | "epoch" | "live";
  signature: string | null;
}

function utilization(principal: bigint, free: bigint): number | null {
  const base = principal + free;
  return base === ZERO ? null : Number((principal * BigInt(10_000)) / base);
}

export interface PoolHistory {
  page: ActivityPage;
  book: BookPoint[];
  nav: NavPoint[];
  /** False if an undo went below zero (a transaction was missed); the series stops there. */
  consistent: boolean;
  readSlot: number;
}

/**
 * The pool's recent history. The Pool account and both share mints are read with
 * their slot first, and only signatures up to that slot are used, so the
 * reconstruction starts from exactly the state those transactions produced.
 */
export async function fetchPoolHistory(connection: Connection, program: ProgramV2, pool: PoolBundleV2, limit: number): Promise<PoolHistory> {
  const res = await connection.getMultipleAccountsInfoAndContext([pool.address, pool.account.seniorMint, pool.account.fenderMint], "confirmed");
  const [poolInfo, seniorInfo, fenderInfo] = res.value;
  if (!poolInfo) throw new Error("Pool account not found");
  const account = program.coder.accounts.decode<v2.PoolAccountV2>("pool", poolInfo.data);
  const numbers = v2.toPoolNumbersV2(account);
  const supply = (i: typeof seniorInfo) => (i && i.data.length >= 44 ? new DataView(i.data.buffer, i.data.byteOffset, i.data.byteLength).getBigUint64(36, true) : ZERO);
  const now = Math.max(pool.readAt, numbers.seniorLastAccrual);
  const snap = v2.poolMath.poolSnapshotV2(numbers, supply(seniorInfo), supply(fenderInfo), now);
  const page = await fetchActivityV2(connection, program, pool.address, limit, { maxSlot: res.context.slot });
  const r = reconstructPool(page.items, { numbers, stableMint: account.stableMint.toBase58(), readAt: now }, { seniorNav: snap.seniorNav, fenderNav: snap.fenderNav });
  return { page, ...r, readSlot: res.context.slot };
}

/**
 * Exact book history over the window, rebuilt backwards from the pool state the
 * transactions produced, plus the NAV at every deposit, Fender redemption and
 * processed epoch in the window. Points come back oldest first.
 */
export function reconstructPool(
  items: ActivityItemV2[],
  pool: { numbers: v2.PoolNumbersV2; stableMint: string; readAt: number },
  live: { seniorNav: number; fenderNav: number },
) {
  const stable = pool.stableMint;
  let cash = pool.numbers.cash;
  let fees = pool.numbers.feesOwed;
  let pending = pool.numbers.pendingPayouts;
  let principal = pool.numbers.totalPrincipalOut;
  const sat = (v: bigint) => (v < ZERO ? ZERO : v);
  const freeOf = () => sat(sat(cash - fees) - pending);
  const book: BookPoint[] = [{ t: pool.readAt, principal, free: freeOf(), utilizationBps: utilization(principal, freeOf()), signature: null }];
  const nav: NavPoint[] = [
    { t: pool.readAt, tranche: 0, nav: live.seniorNav, source: "live", signature: null },
    { t: pool.readAt, tranche: 1, nav: live.fenderNav, source: "live", signature: null },
  ];
  let consistent = true;
  for (const item of items) {
    // A transaction without a block time still has to be undone; it just gets no point of its own.
    const t = item.blockTime ?? book[book.length - 1]!.t;
    if (item.blockTime !== null) {
      book.push({ t, principal, free: freeOf(), utilizationBps: utilization(principal, freeOf()), signature: item.signature });
    }
    for (const ev of [...item.events].reverse()) {
      const d = ev.data;
      switch (ev.name) {
        case "deposited": {
          cash -= evBig(d.amount);
          const shares = evBig(d.shares);
          if (shares > ZERO) {
            nav.push({ t, tranche: Number(d.tranche) === 0 ? 0 : 1, nav: Number((evBig(d.amount) * BigInt(1_000_000)) / shares) / 1e6, source: "deposit", signature: item.signature });
          }
          break;
        }
        case "redeemed": {
          cash += evBig(d.amount);
          const shares = evBig(d.shares);
          if (shares > ZERO) nav.push({ t, tranche: 1, nav: Number((evBig(d.amount) * BigInt(1_000_000)) / shares) / 1e6, source: "redeem", signature: item.signature });
          break;
        }
        case "redeemClaimed":
          cash += evBig(d.amount);
          pending += evBig(d.amount);
          break;
        case "epochProcessed": {
          pending -= evBig(d.payout);
          const supply = evBig(pick(d, "seniorSupply", "senior_supply"));
          if (supply > ZERO) {
            nav.push({ t, tranche: 0, nav: Number((evBig(pick(d, "seniorValue", "senior_value")) * BigInt(1_000_000)) / supply) / 1e6, source: "epoch", signature: item.signature });
          }
          break;
        }
        case "drawn":
          cash += evBig(d.amount);
          principal -= evBig(d.amount);
          break;
        case "repaid": {
          const interest = evBig(pick(d, "interestPaid", "interest_paid"));
          const paid = evBig(pick(d, "principalPaid", "principal_paid"));
          cash -= interest + paid;
          fees -= evBig(d.fee);
          principal += paid;
          break;
        }
        case "collateralSeized":
          if (evKey(d.mint) === stable) cash -= evBig(d.amount);
          break;
        case "recoveryRecorded":
          cash -= evBig(d.proceeds);
          break;
        case "feesWithdrawn":
          cash += evBig(d.amount);
          fees += evBig(d.amount);
          break;
        case "lineDefaulted":
          principal += evBig(pick(d, "principalWrittenOff", "principal_written_off"));
          break;
        default:
          break;
      }
    }
    if (cash < ZERO || fees < ZERO || pending < ZERO || principal < ZERO) {
      // Only possible if a transaction in the window was missed; stop rather than chart a guess.
      consistent = false;
      break;
    }
  }
  return {
    book: book.reverse(),
    nav: nav.sort((a, b) => a.t - b.t),
    consistent,
  };
}

// ---------------------------------------------------------------------------
// Event descriptions
// ---------------------------------------------------------------------------

export type EventToneV2 = "neutral" | "ok" | "warn" | "breach" | "rope";

export interface EventLineV2 {
  kind: string;
  text: string;
  tone: EventToneV2;
  line?: string;
}

const tranche = (v: unknown) => (Number(v) === 0 ? "Senior" : "Fender");

/** Plain-language description of one v2 event. `lineName` resolves a line address; `asset` resolves a mint to its symbol. */
export function describeEventV2(
  ev: ChainEventV2,
  ctx: { lineName: (addr: string) => string; symbol: (mint: string) => string; stable: string; decimals: (mint: string) => number },
): EventLineV2 {
  const d = ev.data;
  const line = d.line !== undefined ? evKey(d.line) : undefined;
  const ln = line ? ctx.lineName(line) : "";
  const s = ctx.stable;
  const amt = (mint: string, v: bigint) => fmtAmount(v, ctx.decimals(mint));
  switch (ev.name) {
    case "deposited": {
      const unlock = Number(evBig(pick(d, "unlockAt", "unlock_at")));
      return {
        kind: "Deposit",
        tone: "rope",
        text: `${shortAddr(evKey(d.lender))} deposited ${fmtUsdc(evBig(d.amount))} ${s} into ${tranche(d.tranche)} for ${fmtUsdc(evBig(d.shares))} shares${unlock ? ", locked" : ""}`,
      };
    }
    case "redeemed":
      return { kind: "Redeem", tone: "neutral", text: `${shortAddr(evKey(d.lender))} redeemed ${fmtUsdc(evBig(d.shares))} Fender shares for ${fmtUsdc(evBig(d.amount))} ${s}` };
    case "redeemRequested": {
      const sh = evBig(d.shares);
      const neg = sh < ZERO;
      return {
        kind: neg ? "Cancel" : "Queue",
        tone: "neutral",
        text: `${shortAddr(evKey(d.owner))} ${neg ? "took back" : "queued"} ${fmtUsdc(neg ? -sh : sh)} Senior shares ${neg ? "from" : "into"} epoch ${String(d.epoch)}`,
      };
    }
    case "epochProcessed":
      return {
        kind: "Epoch",
        tone: "ok",
        text: `Epoch ${String(d.epoch)} filled ${fmtUsdc(evBig(pick(d, "filledShares", "filled_shares")))} of ${fmtUsdc(evBig(pick(d, "requestedShares", "requested_shares")))} queued shares for ${fmtUsdc(evBig(d.payout))} ${s}`,
      };
    case "redeemClaimed":
      return { kind: "Claim", tone: "ok", text: `${shortAddr(evKey(d.owner))} claimed ${fmtUsdc(evBig(d.amount))} ${s} for ${fmtUsdc(evBig(pick(d, "filledShares", "filled_shares")))} filled Senior shares` };
    case "fenderUnlocked":
      return { kind: "Unlock", tone: "neutral", text: `${shortAddr(evKey(d.owner))} unlocked ${fmtUsdc(evBig(d.shares))} Fender shares` };
    case "drawn":
      return { kind: "Draw", tone: "rope", line, text: `${ln} drew ${fmtUsdc(evBig(d.amount))} ${s}; principal now ${fmtUsdc(evBig(d.principal))}` };
    case "repaid":
      return {
        kind: "Repay",
        tone: "ok",
        line,
        text: `${ln} repaid ${fmtUsdc(evBig(pick(d, "interestPaid", "interest_paid")))} interest and ${fmtUsdc(evBig(pick(d, "principalPaid", "principal_paid")))} principal`,
      };
    case "collateralPosted": {
      const m = evKey(d.mint);
      return { kind: "Collateral", tone: "ok", line, text: `${amt(m, evBig(d.amount))} ${ctx.symbol(m)} posted to ${ln}` };
    }
    case "collateralWithdrawn": {
      const m = evKey(d.mint);
      return { kind: "Collateral", tone: "neutral", line, text: `${amt(m, evBig(d.amount))} ${ctx.symbol(m)} withdrawn from ${ln}` };
    }
    case "collateralSeized": {
      const m = evKey(d.mint);
      return { kind: "Seized", tone: "breach", line, text: `${amt(m, evBig(d.amount))} ${ctx.symbol(m)} seized from ${ln}, booked at ${fmtUsdc(evBig(d.booked))} ${s}` };
    }
    case "attestationPosted":
      return { kind: "Attestation", tone: "neutral", line, text: `Harbormaster attested ${ln}: equity ${fmtUsdc(evBig(d.equity), 0)} ${s}` };
    case "lineStateChanged": {
      const to = v2.lineStateLabel(d.to as Record<string, unknown>);
      const from = v2.lineStateLabel(d.from as Record<string, unknown>);
      const why = pick(d, "frozenBy", "frozen_by");
      let reason = "";
      try {
        if (to === "Frozen" && why) reason = ` (${v2.freezeReasonLabel(why as Record<string, unknown>).toLowerCase()})`;
      } catch {
        reason = "";
      }
      const tone: EventToneV2 = to === "Active" ? "ok" : to === "Frozen" || to === "Called" ? "warn" : to === "Delinquent" || to === "Defaulted" ? "breach" : "neutral";
      return { kind: "State", tone, line, text: `${ln} moved from ${from} to ${to}${reason}` };
    }
    case "factorChanged":
      return { kind: "Factor", tone: "warn", line, text: `${ln} available factor changed from ${fmtBps(Number(d.from), 0)} to ${fmtBps(Number(d.to), 0)}` };
    case "changeQueued":
      return { kind: "Queued", tone: "neutral", text: `${v2.changeKindLabelV2(d.kind as Record<string, unknown>)} queued (value ${evBig(d.value).toString()})` };
    case "changeExecuted":
      return {
        kind: d.executed === false ? "Cancelled" : "Executed",
        tone: d.executed === false ? "neutral" : "ok",
        text: `${v2.changeKindLabelV2(d.kind as Record<string, unknown>)} ${d.executed === false ? "cancelled" : "executed"}`,
      };
    case "lineRequested":
      return { kind: "Application", tone: "rope", text: `${shortAddr(evKey(d.borrower))} applied for a line of ${fmtUsdc(evBig(d.limit), 0)} ${s} (application ${String(d.id)})` };
    case "lineDecided":
      return { kind: d.approved ? "Approved" : "Rejected", tone: d.approved ? "ok" : "neutral", text: `Application ${shortAddr(evKey(d.application))} ${d.approved ? "approved by the Risk Council" : "rejected by the Risk Council"}` };
    case "lineOpened":
      return { kind: "Opened", tone: "rope", line: evKey(d.line), text: `Line ${String(d.id)} opened for ${shortAddr(evKey(d.borrower))} with SWL ${fmtUsdc(evBig(d.limit), 0)} ${s}` };
    case "lineDefaulted":
      return {
        kind: "Default",
        tone: "breach",
        line,
        text: `${ln} defaulted: ${fmtUsdc(evBig(pick(d, "collateralSeized", "collateral_seized")), 0)} ${s} of collateral booked, ${fmtUsdc(evBig(pick(d, "principalWrittenOff", "principal_written_off")), 0)} principal written off`,
      };
    case "lossRebooked":
      return { kind: "Loss", tone: "breach", line, text: `${ln} booked loss now ${fmtUsdc(evBig(pick(d, "bookedLoss", "booked_loss")), 0)} ${s}` };
    case "recoveryMarked":
      return { kind: "Mark", tone: "neutral", text: `Seized collateral marked to ${fmtUsdc(evBig(pick(d, "recoveryValue", "recovery_value")))} ${s}; pool recovery value ${fmtUsdc(evBig(pick(d, "poolRecoveryValue", "pool_recovery_value")))}` };
    case "recoveryRecorded": {
      const m = evKey(d.mint);
      return { kind: "Sale", tone: "ok", text: `${amt(m, evBig(d.amount))} seized ${ctx.symbol(m)} sold for ${fmtUsdc(evBig(d.proceeds))} ${s}` };
    }
    case "collateralAssetSet": {
      const m = evKey(d.mint);
      return {
        kind: "Asset",
        tone: "neutral",
        text: `${ctx.symbol(m)} collateral: haircut ${fmtBps(Number(pick(d, "haircutBps", "haircut_bps")), 0)}, max share ${fmtBps(Number(pick(d, "maxShareBps", "max_share_bps")), 0)}, ${d.enabled ? "enabled" : "not enabled"}`,
      };
    }
    case "pauseSet":
      return { kind: "Pause", tone: "warn", text: `Deposits ${d.deposits ? "paused" : "open"}, draws ${d.draws ? "paused" : "open"}` };
    case "feesWithdrawn":
      return { kind: "Fees", tone: "neutral", text: `${fmtUsdc(evBig(d.amount))} ${s} of protocol fees withdrawn` };
    case "fenderGated":
      return { kind: "Gate", tone: "rope", text: `Fender gated by Token ACL with ${String(d.lists)} allowlist${Number(d.lists) === 1 ? "" : "s"}` };
    case "roleRemoved":
      return { kind: "Role", tone: "warn", text: `${Number(d.role) === 0 ? "Guardian" : "Harbormaster"} ${shortAddr(evKey(d.removed))} removed` };
    case "shareMetadataSet":
      return { kind: "Metadata", tone: "neutral", text: `${tranche(d.tranche)} share metadata ${d.created ? "created" : "updated"}` };
    case "poolInitialized":
      return { kind: "Pool", tone: "rope", text: "Pool initialized" };
    default:
      return { kind: ev.name, tone: "neutral", line, text: ev.name };
  }
}

/** Base units of any decimals as a short decimal: SOL (9) to 4 places, 6-decimal tokens to 2. */
export function fmtAmount(v: bigint, decimals: number, dp?: number): string {
  if (decimals === 6) return fmtUsdc(v, (dp ?? 2) as 0 | 2 | 6);
  const unit = BigInt(10) ** BigInt(decimals);
  const places = dp ?? Math.min(4, decimals);
  const neg = v < ZERO;
  const a = neg ? -v : v;
  const whole = (a / unit).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (places === 0) return `${neg ? "-" : ""}${whole}`;
  const frac = (a % unit).toString().padStart(decimals, "0").slice(0, places);
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/** Parse a decimal amount into base units of `decimals`; null when malformed. */
export function parseAmount(input: string, decimals: number): bigint | null {
  const s = input.replace(/[,_\s]/g, "");
  const re = new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`);
  if (!re.test(s) || s === "" || s === ".") return null;
  const [w, f = ""] = s.split(".");
  const unit = BigInt(10) ** BigInt(decimals);
  return BigInt(w || "0") * unit + BigInt((f + "0".repeat(decimals)).slice(0, decimals));
}

/** Base units to an input string without grouping. */
export function toAmountInput(v: bigint, decimals: number): string {
  const unit = BigInt(10) ** BigInt(decimals);
  const whole = (v / unit).toString();
  const frac = (v % unit).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}
