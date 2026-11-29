/**
 * Instruction builders for every action the app can send. Accounts are passed
 * explicitly with `accountsStrict` (see docs/dev/program-notes.md §10): the
 * cash vault and mints come from the pool account, guarded instructions get the
 * instructions sysvar, and share/USDC accounts are associated token accounts.
 */
import type { Program } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
} from "@solana/spl-token";
import {
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  TransactionInstruction,
  type Connection,
} from "@solana/web3.js";
import {
  MEMO_PROGRAM_ID,
  TIGHTEN,
  TRANCHE,
  changePda,
  collateralVaultPda,
  encodeLabel,
  encodeReport,
  hashReport,
  linePda,
  poolMath,
  toBN,
  type Bollard,
  type HarbormasterReport,
  type TightenAction,
  type Tranche,
} from "@bollard/sdk";
import { ata, tokenAmount, type LineView, type PoolBundle } from "./models";

type P = Program<Bollard>;

function ensureAta(payer: PublicKey, mint: PublicKey, owner: PublicKey): TransactionInstruction {
  return createAssociatedTokenAccountIdempotentInstruction(payer, ata(mint, owner), owner, mint, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
}

// ---------------------------------------------------------------------------
// Lenders
// ---------------------------------------------------------------------------

export async function depositIxs(program: P, pool: PoolBundle, lender: PublicKey, tranche: Tranche, amount: bigint) {
  const a = pool.account;
  const shareMint = tranche === TRANCHE.SENIOR ? a.seniorMint : a.fenderMint;
  return [
    await program.methods
      .deposit(tranche, toBN(amount))
      .accountsStrict({
        lender,
        pool: pool.address,
        cashVault: a.cashVault,
        shareMint,
        lenderUsdc: ata(a.usdcMint, lender),
        lenderShares: ata(shareMint, lender),
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  ];
}

export async function redeemIxs(program: P, pool: PoolBundle, lender: PublicKey, tranche: Tranche, shares: bigint) {
  const a = pool.account;
  const shareMint = tranche === TRANCHE.SENIOR ? a.seniorMint : a.fenderMint;
  return [
    ensureAta(lender, a.usdcMint, lender),
    await program.methods
      .redeem(tranche, toBN(shares))
      .accountsStrict({
        lender,
        pool: pool.address,
        cashVault: a.cashVault,
        seniorMint: a.seniorMint,
        fenderMint: a.fenderMint,
        lenderShares: ata(shareMint, lender),
        lenderUsdc: ata(a.usdcMint, lender),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction(),
  ];
}

// ---------------------------------------------------------------------------
// Borrowers (draw and withdraw need the borrower; repay and post work for anyone)
// ---------------------------------------------------------------------------

export async function drawIxs(program: P, pool: PoolBundle, line: LineView, borrower: PublicKey, amount: bigint) {
  const a = pool.account;
  return [
    ensureAta(borrower, a.usdcMint, line.drawWallet),
    await program.methods
      .draw(toBN(amount))
      .accountsStrict({
        borrower,
        pool: pool.address,
        cashVault: a.cashVault,
        line: line.address,
        destination: ata(a.usdcMint, line.drawWallet),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction(),
  ];
}

export async function repayIxs(program: P, pool: PoolBundle, line: LineView, payer: PublicKey, amount: bigint) {
  const a = pool.account;
  return [
    await program.methods
      .repay(toBN(amount))
      .accountsStrict({
        payer,
        pool: pool.address,
        cashVault: a.cashVault,
        line: line.address,
        source: ata(a.usdcMint, payer),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction(),
  ];
}

export async function postCollateralIxs(program: P, pool: PoolBundle, line: LineView, payer: PublicKey, amount: bigint) {
  return [
    await program.methods
      .postCollateral(toBN(amount))
      .accountsStrict({
        payer,
        pool: pool.address,
        line: line.address,
        collateralVault: collateralVaultPda(line.address),
        source: ata(pool.account.usdcMint, payer),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction(),
  ];
}

export async function withdrawCollateralIxs(program: P, pool: PoolBundle, line: LineView, borrower: PublicKey, amount: bigint) {
  const a = pool.account;
  return [
    ensureAta(borrower, a.usdcMint, borrower),
    await program.methods
      .withdrawCollateral(toBN(amount))
      .accountsStrict({
        borrower,
        pool: pool.address,
        cashVault: a.cashVault,
        line: line.address,
        collateralVault: collateralVaultPda(line.address),
        destination: ata(a.usdcMint, borrower),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction(),
  ];
}

// ---------------------------------------------------------------------------
// Permissionless
// ---------------------------------------------------------------------------

export async function activateIxs(program: P, line: PublicKey) {
  return [await program.methods.activateLine().accountsStrict({ line }).instruction()];
}

export async function crankIxs(program: P, pool: PoolBundle, lines: PublicKey[]) {
  return Promise.all(lines.map((line) => program.methods.crank().accountsStrict({ pool: pool.address, line }).instruction()));
}

export async function executeChangeIxs(program: P, pool: PoolBundle, change: PublicKey, line: PublicKey) {
  return [await program.methods.executeChange().accountsStrict({ pool: pool.address, line, change }).instruction()];
}

// ---------------------------------------------------------------------------
// Risk Council (pool authority). All nonce-guarded: they take the instructions sysvar.
// ---------------------------------------------------------------------------

export interface OpenLineInput {
  borrower: PublicKey;
  drawWallet: PublicKey;
  label: string;
  limit: bigint;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  minEquity: bigint;
  maturity: number;
}

export async function openLineIxs(program: P, pool: PoolBundle, authority: PublicKey, input: OpenLineInput) {
  const line = linePda(pool.address, pool.account.lineCount);
  return [
    await program.methods
      .openLine({
        borrower: input.borrower,
        drawWallet: input.drawWallet,
        label: encodeLabel(input.label),
        limit: toBN(input.limit),
        rateBps: input.rateBps,
        minCollateralBps: input.minCollateralBps,
        callCollateralBps: input.callCollateralBps,
        minEquity: toBN(input.minEquity),
        maturity: toBN(input.maturity),
      })
      .accountsStrict({
        authority,
        pool: pool.address,
        usdcMint: pool.account.usdcMint,
        line,
        collateralVault: collateralVaultPda(line),
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  ];
}

export type ChangeKindInput = "raiseLimit" | "restoreFactor";

export async function queueChangeIxs(program: P, pool: PoolBundle, authority: PublicKey, line: PublicKey, kind: ChangeKindInput, value: bigint) {
  const change = changePda(pool.address, pool.account.changeCount);
  const kindArg = (kind === "raiseLimit" ? { raiseLimit: {} } : { restoreFactor: {} }) as never;
  return [
    await program.methods
      .queueChange(kindArg, toBN(value))
      .accountsStrict({
        authority,
        pool: pool.address,
        line,
        change,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  ];
}

export async function restoreIxs(program: P, pool: PoolBundle, authority: PublicKey, line: PublicKey) {
  return [
    await program.methods
      .councilRestore()
      .accountsStrict({ authority, pool: pool.address, line, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

export async function declareDefaultIxs(program: P, pool: PoolBundle, authority: PublicKey, line: PublicKey) {
  return [
    await program.methods
      .declareDefault()
      .accountsStrict({
        authority,
        pool: pool.address,
        cashVault: pool.account.cashVault,
        line,
        collateralVault: collateralVaultPda(line),
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction(),
  ];
}

export async function setPausedIxs(program: P, pool: PoolBundle, signer: PublicKey, deposits: boolean, draws: boolean) {
  return [
    await program.methods
      .setPaused(deposits, draws)
      .accountsStrict({ signer, pool: pool.address, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

// ---------------------------------------------------------------------------
// Harbormaster (tighten also accepts the Risk Council)
// ---------------------------------------------------------------------------

export async function tightenIxs(program: P, pool: PoolBundle, signer: PublicKey, line: PublicKey, action: TightenAction, value = 0) {
  return [
    await program.methods
      .tighten(action, value)
      .accountsStrict({ signer, pool: pool.address, line, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

export { TIGHTEN };

/** Same equity source the keeper uses in v0. */
export const EQUITY_SOURCE = "v0: draw-wallet USDC ATA + line collateral";

/**
 * A manual Harbormaster attestation, built exactly like the keeper's: measure
 * equity (draw-wallet USDC + collateral), write the report JSON as a Memo, and
 * post its sha256 with `post_attestation` in the same transaction. No
 * tightening is attached; use the tighten actions for that.
 */
export async function attestIxs(
  connection: Connection,
  program: P,
  pool: PoolBundle,
  harbormaster: PublicKey,
  line: LineView,
  now: number,
): Promise<{ ixs: TransactionInstruction[]; report: HarbormasterReport }> {
  const walletInfo = await connection.getAccountInfo(ata(pool.account.usdcMint, line.drawWallet), "confirmed");
  const accrued = poolMath.accrueBoth(line.numbers, pool.numbers, Math.max(now, line.numbers.lastAccrual)).line;
  const equity = tokenAmount(walletInfo) + accrued.collateral;
  const debt = poolMath.debt(accrued);
  const ratioBps = poolMath.collateralRatioBps(accrued);
  const callBand = accrued.callCollateralBps + Math.floor(accrued.callCollateralBps / 10);
  const report: HarbormasterReport = {
    v: 1,
    line: line.key,
    id: line.id,
    equity: equity.toString(),
    min_equity: accrued.minEquity.toString(),
    collateral: accrued.collateral.toString(),
    debt: debt.toString(),
    ratio_bps: ratioBps,
    min_ratio_bps: accrued.minCollateralBps,
    call_ratio_bps: accrued.callCollateralBps,
    checks: {
      equity: equity >= accrued.minEquity,
      ratio_min: ratioBps === null || ratioBps >= accrued.minCollateralBps,
      ratio_clear_of_call: ratioBps === null || ratioBps > callBand,
    },
    actions: [],
    src: EQUITY_SOURCE,
    ts: now,
  };
  const memo = encodeReport(report);
  const memoIx = new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: new TextEncoder().encode(memo) as unknown as Buffer });
  const attest = await program.methods
    .postAttestation(toBN(equity), hashReport(memo))
    .accountsStrict({ harbormaster, pool: pool.address, line: line.address, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
    .instruction();
  return { ixs: [memoIx, attest], report };
}
