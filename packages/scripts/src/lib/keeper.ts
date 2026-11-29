/**
 * Harbormaster keeper logic, shared by the scheduled tick (`harbormaster.ts`)
 * and the devnet seed. Harbormaster can only tighten: it attests, freezes,
 * cuts the available factor and margin-calls. It never loosens anything.
 */
import {
  Connection,
  Keypair,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { Program } from "@anchor-lang/core";
import {
  MEMO_PROGRAM_ID,
  toBN,
  TIGHTEN,
  USDC_UNIT,
  decodeLabel,
  encodeReport,
  freezeReasonLabel,
  hashReport,
  isClosedOut,
  lineStateLabel,
  poolMath,
  toLineNumbers,
  toPoolNumbers,
  type Bollard,
  type HarbormasterReport,
  type LineAccount,
  type LineNumbers,
} from "@bollard/sdk";
import { clusterNow, send, tokenBalance } from "./tx";

/** CutFactor target when a line's collateral ratio is within 10% of its call ratio. */
export const CUT_FACTOR_TO_BPS = 7_500;
export const EQUITY_SOURCE = "v0: draw-wallet USDC ATA + line collateral";

/** Upper edge of the "near call" band: within 10% (relative) of the call ratio. */
export function callBandBps(callBps: number): number {
  return callBps + Math.floor(callBps / 10);
}

export function fmtUsdc(v: bigint): string {
  const neg = v < BigInt(0);
  const a = neg ? -v : v;
  const unit = BigInt(USDC_UNIT);
  const whole = (a / unit).toLocaleString("en-US");
  const cents = ((a % unit) / BigInt(10_000)).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${cents}`;
}

export function fmtBps(bps: number | null): string {
  return bps === null ? "n/a" : `${(bps / 100).toFixed(2)}%`;
}

export type KeeperAction = "cut_factor" | "margin_call";

export interface Evaluation {
  equity: bigint;
  debt: bigint;
  ratioBps: number | null;
  checks: HarbormasterReport["checks"];
  actions: KeeperAction[];
}

/**
 * Apply the v0 rules to a line that has been accrued to `now`:
 * - equity below `min_equity` -> MarginCall (only possible from Active or Frozen);
 * - collateral ratio within 10% of the call ratio -> CutFactor to 7,500 bps (only if that tightens).
 */
export function evaluate(line: LineNumbers, equity: bigint): Evaluation {
  const ratioBps = poolMath.collateralRatioBps(line);
  const checks = {
    equity: equity >= line.minEquity,
    ratio_min: ratioBps === null || ratioBps >= line.minCollateralBps,
    ratio_clear_of_call: ratioBps === null || ratioBps > callBandBps(line.callCollateralBps),
  };
  const actions: KeeperAction[] = [];
  if (!isClosedOut(line.state)) {
    if (!checks.ratio_clear_of_call && line.availFactorBps > CUT_FACTOR_TO_BPS) actions.push("cut_factor");
    if (!checks.equity && (line.state === "active" || line.state === "frozen")) actions.push("margin_call");
  }
  return { equity, debt: poolMath.debt(line), ratioBps, checks, actions };
}

/** v0 equity: USDC in the draw wallet's associated token account plus the line's collateral. */
export async function measureEquity(
  connection: Connection,
  usdcMint: PublicKey,
  drawWallet: PublicKey,
  collateral: bigint,
): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(usdcMint, drawWallet, true);
  return (await tokenBalance(connection, ata)) + collateral;
}

export interface LineCtx {
  connection: Connection;
  program: Program<Bollard>;
  pool: PublicKey;
  usdcMint: PublicKey;
}

export function memoIx(text: string): TransactionInstruction {
  return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(text, "utf8") });
}

export interface AttestResult {
  signature: string;
  report: HarbormasterReport;
  memo: string;
  evaluation: Evaluation;
  before: LineNumbers;
  after: LineNumbers;
  label: string;
}

/**
 * Measure equity, build the report, and send one transaction:
 * Memo(report JSON) + post_attestation(equity, sha256(JSON)) + any tightening the rules call for.
 */
export async function attestLine(
  ctx: LineCtx,
  harbormaster: Keypair,
  lineKey: PublicKey,
  opts: { payer?: Keypair; allowActions?: boolean } = {},
): Promise<AttestResult> {
  const { connection, program, pool } = ctx;
  const [poolAcc, lineAcc] = await Promise.all([
    program.account.pool.fetch(pool, "confirmed"),
    program.account.line.fetch(lineKey, "confirmed"),
  ]);
  const now = await clusterNow(connection);
  const before = toLineNumbers(lineAcc);
  const accrued = poolMath.accrueBoth(before, toPoolNumbers(poolAcc), now).line;
  const equity = await measureEquity(connection, ctx.usdcMint, lineAcc.drawWallet, accrued.collateral);
  const evaluation = evaluate(accrued, equity);
  if (opts.allowActions === false) evaluation.actions = [];

  const report: HarbormasterReport = {
    v: 1,
    line: lineKey.toBase58(),
    id: lineAcc.id,
    equity: equity.toString(),
    min_equity: accrued.minEquity.toString(),
    collateral: accrued.collateral.toString(),
    debt: evaluation.debt.toString(),
    ratio_bps: evaluation.ratioBps,
    min_ratio_bps: accrued.minCollateralBps,
    call_ratio_bps: accrued.callCollateralBps,
    checks: evaluation.checks,
    actions: evaluation.actions,
    src: EQUITY_SOURCE,
    ts: now,
  };
  const memo = encodeReport(report);
  const hash = hashReport(memo);

  const common = { pool, line: lineKey, instructions: SYSVAR_INSTRUCTIONS_PUBKEY };
  const ixs: TransactionInstruction[] = [
    memoIx(memo),
    await program.methods
      .postAttestation(toBN(equity), hash)
      .accountsStrict({ harbormaster: harbormaster.publicKey, ...common })
      .instruction(),
  ];
  for (const action of evaluation.actions) {
    const [code, value] =
      action === "cut_factor" ? [TIGHTEN.CUT_FACTOR, CUT_FACTOR_TO_BPS] : [TIGHTEN.MARGIN_CALL, 0];
    ixs.push(
      await program.methods
        .tighten(code, value)
        .accountsStrict({ signer: harbormaster.publicKey, ...common })
        .instruction(),
    );
  }

  const label = decodeLabel(lineAcc.label);
  const what = ["attest", ...evaluation.actions].join("+");
  const signature = await send(connection, `${what} ${label}`, ixs, opts.payer ?? harbormaster, [harbormaster]);
  const after = toLineNumbers(await program.account.line.fetch(lineKey, "confirmed"));
  return { signature, report, memo, evaluation, before, after, label };
}

/** Crank lines (permissionless), several per transaction; falls back to one per tx on failure. */
export async function crankLines(
  ctx: LineCtx,
  payer: Keypair,
  lines: PublicKey[],
): Promise<Map<string, string | Error>> {
  const out = new Map<string, string | Error>();
  const CHUNK = 6;
  for (let i = 0; i < lines.length; i += CHUNK) {
    const chunk = lines.slice(i, i + CHUNK);
    const ixs = await Promise.all(
      chunk.map((line) => ctx.program.methods.crank().accountsStrict({ pool: ctx.pool, line }).instruction()),
    );
    try {
      const sig = await send(ctx.connection, `crank ${chunk.length} line(s)`, ixs, payer);
      chunk.forEach((l) => out.set(l.toBase58(), sig));
    } catch {
      for (let j = 0; j < chunk.length; j++) {
        try {
          out.set(chunk[j]!.toBase58(), await send(ctx.connection, `crank ${chunk[j]!.toBase58()}`, [ixs[j]!], payer));
        } catch (e) {
          out.set(chunk[j]!.toBase58(), e instanceof Error ? e : new Error(String(e)));
        }
      }
    }
  }
  return out;
}

/** Every Line account that belongs to `pool`, sorted by id. */
export async function poolLines(
  program: Program<Bollard>,
  pool: PublicKey,
): Promise<Array<{ publicKey: PublicKey; account: LineAccount }>> {
  const all = await program.account.line.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return all.sort((a, b) => a.account.id - b.account.id);
}

export function stateText(line: LineNumbers): string {
  const s = lineStateLabel(line.state);
  return line.state === "frozen" ? `${s} (${freezeReasonLabel(line.frozenBy)})` : s;
}
