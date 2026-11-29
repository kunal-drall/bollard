/**
 * Instruction builders for bollard_v2 (docs/dev/v2-program-notes.md "Accounts the
 * client must pass explicitly"). Every account is passed with `accountsStrict`:
 * mints, vaults and escrows come from the Pool account, token programs from the
 * pool and asset, and the line's valuation accounts go in as remaining accounts.
 *
 * Council builders take `authority`: the pool's authority key, which on devnet is
 * the Squads vault. They return the bare instructions; `squads.ts` wraps them in
 * a proposal when the authority is a vault.
 */
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createSyncNativeInstruction,
} from "@solana/spl-token";
import { PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY, SystemProgram, type AccountMeta, type TransactionInstruction } from "@solana/web3.js";
import { MEMO_PROGRAM_ID, toBN, v2 } from "@bollard/sdk";
import type { ProgramV2 } from "./program";
import { ataV2, isSolMint, type AssetView, type ChangeViewV2, type LineViewV2, type PoolBundleV2, type PositionsV2 } from "./models";

const ZERO = BigInt(0);
const common = { instructions: SYSVAR_INSTRUCTIONS_PUBKEY, systemProgram: SystemProgram.programId };

function ensureAta(payer: PublicKey, mint: PublicKey, owner: PublicKey, program: PublicKey): TransactionInstruction {
  return createAssociatedTokenAccountIdempotentInstruction(payer, ataV2(mint, owner, program), owner, mint, program, ASSOCIATED_TOKEN_PROGRAM_ID);
}

/** `valuationAccounts` from a line's numbers (string mints) and the pool's asset refs. */
export function valuationMetas(line: Pick<v2.LineNumbersV2, "positions">, assets: AssetView[], extraMint?: PublicKey): AccountMeta[] {
  return v2.valuationAccounts(
    { positions: line.positions.map((p) => ({ mint: new PublicKey(p.mint), amount: p.amount })) },
    assets.map((a) => a.ref),
    { extraMint },
  );
}

// ---------------------------------------------------------------------------
// Lenders
// ---------------------------------------------------------------------------

/** Create the lender's Token-2022 Fender account (frozen by default) and thaw it through Token ACL and the gate. */
export function thawFenderIxs(pool: PoolBundleV2, owner: PublicKey): TransactionInstruction[] {
  const list = v2.DEVNET_V2.fenderAllowlist?.list;
  if (!list) throw new Error("No Fender allowlist is configured for this pool.");
  return v2.fenderThawIxs({ payer: owner, owner, fenderMint: pool.account.fenderMint, lists: [list] });
}

export async function depositIxsV2(
  program: ProgramV2,
  pool: PoolBundleV2,
  lender: PublicKey,
  tranche: v2.Tranche,
  amount: bigint,
  minShares: bigint,
): Promise<TransactionInstruction[]> {
  const a = pool.account;
  const senior = tranche === v2.TRANCHE.SENIOR;
  const shareMint = senior ? a.seniorMint : a.fenderMint;
  const shareProgram = senior ? TOKEN_PROGRAM_ID : pool.fenderProgram;
  return [
    await program.methods
      .deposit(tranche, toBN(amount), toBN(minShares))
      .accountsStrict({
        lender,
        pool: pool.address,
        stableMint: a.stableMint,
        cashVault: a.cashVault,
        shareMint,
        lenderStable: ataV2(a.stableMint, lender, pool.stableProgram),
        lenderShares: ataV2(shareMint, lender, shareProgram),
        fenderEscrow: a.fenderEscrow,
        fenderLock: v2.fenderLockPda(pool.address, lender),
        attestation: v2.depositAttestation(a, tranche, lender),
        stableTokenProgram: pool.stableProgram,
        shareTokenProgram: shareProgram,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  ];
}

export async function redeemFenderIxs(program: ProgramV2, pool: PoolBundleV2, lender: PublicKey, shares: bigint, minPayout: bigint) {
  const a = pool.account;
  return [
    ensureAta(lender, a.stableMint, lender, pool.stableProgram),
    await program.methods
      .redeem(v2.TRANCHE.FENDER, toBN(shares), toBN(minPayout))
      .accountsStrict({
        lender,
        pool: pool.address,
        stableMint: a.stableMint,
        cashVault: a.cashVault,
        seniorMint: a.seniorMint,
        fenderMint: a.fenderMint,
        lenderShares: ataV2(a.fenderMint, lender, pool.fenderProgram),
        lenderStable: ataV2(a.stableMint, lender, pool.stableProgram),
        stableTokenProgram: pool.stableProgram,
        fenderTokenProgram: pool.fenderProgram,
      })
      .instruction(),
  ];
}

export async function unlockFenderIxs(program: ProgramV2, pool: PoolBundleV2, owner: PublicKey, positions: PositionsV2 | undefined) {
  const a = pool.account;
  const ixs: TransactionInstruction[] = [];
  // In a gated pool the destination must be thawed before the shares can land in it.
  if (pool.gated && (!positions?.fenderAtaExists || positions.fenderFrozen)) ixs.push(...thawFenderIxs(pool, owner));
  ixs.push(
    await program.methods
      .unlockFender()
      .accountsStrict({
        owner,
        pool: pool.address,
        fenderMint: a.fenderMint,
        fenderEscrow: a.fenderEscrow,
        fenderLock: v2.fenderLockPda(pool.address, owner),
        ownerShares: ataV2(a.fenderMint, owner, pool.fenderProgram),
        tokenProgram: pool.fenderProgram,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  );
  return ixs;
}

/** Epoch accounts a claim settles against: the request's epoch, then each later processed one (up to `max`). */
function claimEpochs(pool: PoolBundleV2, requestEpoch: number, max = 8): { first: PublicKey | null; rest: AccountMeta[] } {
  const open = pool.numbers.epochId;
  if (requestEpoch >= open) return { first: null, rest: [] };
  const ids: number[] = [];
  for (let id = requestEpoch; id < open && ids.length < max; id++) ids.push(id);
  return {
    first: v2.epochPda(pool.address, ids[0]!),
    rest: ids.slice(1).map((id) => ({ pubkey: v2.epochPda(pool.address, id), isSigner: false, isWritable: false })),
  };
}

export async function claimRedeemIxs(program: ProgramV2, pool: PoolBundleV2, owner: PublicKey, requestEpoch: number, minPayout: bigint) {
  const a = pool.account;
  const { first, rest } = claimEpochs(pool, requestEpoch);
  return [
    ensureAta(owner, a.stableMint, owner, pool.stableProgram),
    await program.methods
      .claimRedeem(toBN(minPayout))
      .accountsStrict({
        owner,
        pool: pool.address,
        stableMint: a.stableMint,
        cashVault: a.cashVault,
        ownerStable: ataV2(a.stableMint, owner, pool.stableProgram),
        request: v2.redeemRequestPda(pool.address, owner),
        epoch: first,
        stableTokenProgram: pool.stableProgram,
      })
      .remainingAccounts(rest)
      .instruction(),
  ];
}

/**
 * Queue Senior shares into the open epoch. If the request still holds shares from
 * a processed epoch, the claim goes first in the same transaction (`SettleRequestFirst`).
 */
export async function requestRedeemIxs(
  program: ProgramV2,
  pool: PoolBundleV2,
  owner: PublicKey,
  shares: bigint,
  positions: PositionsV2 | undefined,
): Promise<TransactionInstruction[]> {
  const a = pool.account;
  const ixs: TransactionInstruction[] = [];
  const r = positions?.request;
  if (r && r.shares > ZERO && r.epoch < pool.numbers.epochId) ixs.push(...(await claimRedeemIxs(program, pool, owner, r.epoch, ZERO)));
  ixs.push(
    await program.methods
      .requestRedeem(toBN(shares))
      .accountsStrict({
        owner,
        pool: pool.address,
        seniorMint: a.seniorMint,
        ownerShares: ataV2(a.seniorMint, owner, TOKEN_PROGRAM_ID),
        seniorEscrow: a.seniorEscrow,
        request: v2.redeemRequestPda(pool.address, owner),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  );
  return ixs;
}

export async function cancelRedeemIxs(program: ProgramV2, pool: PoolBundleV2, owner: PublicKey, shares: bigint) {
  const a = pool.account;
  return [
    await program.methods
      .cancelRedeem(toBN(shares))
      .accountsStrict({
        owner,
        pool: pool.address,
        seniorMint: a.seniorMint,
        seniorEscrow: a.seniorEscrow,
        ownerShares: ataV2(a.seniorMint, owner, TOKEN_PROGRAM_ID),
        request: v2.redeemRequestPda(pool.address, owner),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction(),
  ];
}

/** Permissionless: close the open epoch once it has ended (the payer pays the Epoch rent when shares were queued). */
export async function processEpochIxs(program: ProgramV2, pool: PoolBundleV2, payer: PublicKey) {
  const a = pool.account;
  return [
    await program.methods
      .processEpoch()
      .accountsStrict({
        payer,
        pool: pool.address,
        seniorMint: a.seniorMint,
        seniorEscrow: a.seniorEscrow,
        epoch: v2.epochPda(pool.address, pool.numbers.epochId),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  ];
}

// ---------------------------------------------------------------------------
// Borrowers
// ---------------------------------------------------------------------------

export interface LineTermsInput {
  drawWallet: PublicKey;
  label: string;
  limit: bigint;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  minEquity: bigint;
  maturity: number;
}

function termsArg(t: LineTermsInput) {
  return {
    drawWallet: t.drawWallet,
    label: v2.encodeLabel(t.label),
    limit: toBN(t.limit),
    rateBps: t.rateBps,
    minCollateralBps: t.minCollateralBps,
    callCollateralBps: t.callCollateralBps,
    minEquity: toBN(t.minEquity),
    maturity: toBN(t.maturity),
  };
}

export async function requestLineIxs(program: ProgramV2, pool: PoolBundleV2, borrower: PublicKey, terms: LineTermsInput) {
  return [
    await program.methods
      .requestLine(termsArg(terms))
      .accountsStrict({
        borrower,
        pool: pool.address,
        application: v2.applicationPda(pool.address, pool.account.applicationCount),
        systemProgram: SystemProgram.programId,
      })
      .instruction(),
  ];
}

export async function drawIxsV2(program: ProgramV2, pool: PoolBundleV2, assets: AssetView[], line: LineViewV2, borrower: PublicKey, amount: bigint) {
  const a = pool.account;
  return [
    ensureAta(borrower, a.stableMint, line.drawWallet, pool.stableProgram),
    await program.methods
      .draw(toBN(amount))
      .accountsStrict({
        borrower,
        pool: pool.address,
        stableMint: a.stableMint,
        cashVault: a.cashVault,
        line: line.address,
        destination: ataV2(a.stableMint, line.drawWallet, pool.stableProgram),
        stableTokenProgram: pool.stableProgram,
      })
      .remainingAccounts(valuationMetas(line.numbers, assets))
      .instruction(),
  ];
}

/** Repay; with `valued` the valuation goes along, so a repay that restores the ratio also cures a call. */
export async function repayIxsV2(
  program: ProgramV2,
  pool: PoolBundleV2,
  assets: AssetView[],
  line: LineViewV2,
  payer: PublicKey,
  amount: bigint,
  valued: boolean,
) {
  const a = pool.account;
  return [
    await program.methods
      .repay(toBN(amount))
      .accountsStrict({
        payer,
        pool: pool.address,
        stableMint: a.stableMint,
        cashVault: a.cashVault,
        line: line.address,
        source: ataV2(a.stableMint, payer, pool.stableProgram),
        stableTokenProgram: pool.stableProgram,
      })
      .remainingAccounts(valued ? valuationMetas(line.numbers, assets) : [])
      .instruction(),
  ];
}

/**
 * Post collateral of one asset. SOL is wrapped first (only what the wallet's wSOL
 * account lacks) and a wSOL account this transaction created is closed afterwards,
 * so its rent comes back. With `valued`, the valuation goes along (cures a call).
 */
export async function postCollateralIxsV2(
  program: ProgramV2,
  pool: PoolBundleV2,
  assets: AssetView[],
  line: LineViewV2,
  asset: AssetView,
  payer: PublicKey,
  amount: bigint,
  positions: PositionsV2 | undefined,
  valued: boolean,
) {
  const ixs: TransactionInstruction[] = [];
  const sol = isSolMint(asset.mint);
  const source = ataV2(asset.mint, payer, asset.tokenProgram);
  if (sol) {
    const have = positions?.wsol ?? ZERO;
    ixs.push(ensureAta(payer, NATIVE_MINT, payer, TOKEN_PROGRAM_ID));
    if (amount > have) {
      ixs.push(SystemProgram.transfer({ fromPubkey: payer, toPubkey: source, lamports: Number(amount - have) }));
      ixs.push(createSyncNativeInstruction(source, TOKEN_PROGRAM_ID));
    }
  }
  const held = line.numbers.positions.some((p) => p.mint === asset.mintKey && p.amount > ZERO);
  ixs.push(
    await program.methods
      .postCollateral(toBN(amount))
      .accountsStrict({
        payer,
        pool: pool.address,
        line: line.address,
        asset: asset.address,
        mint: asset.mint,
        collateralVault: v2.collateralVaultPda(line.address, asset.mint),
        source,
        tokenProgram: asset.tokenProgram,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(valued ? valuationMetas(line.numbers, assets, held ? undefined : asset.mint) : [])
      .instruction(),
  );
  if (sol && !positions?.wsolAtaExists) ixs.push(createCloseAccountInstruction(source, payer, payer, [], TOKEN_PROGRAM_ID));
  return ixs;
}

/** Withdraw collateral (borrower). Withdrawn SOL is unwrapped when the wallet had no wrapped SOL before. */
export async function withdrawCollateralIxsV2(
  program: ProgramV2,
  pool: PoolBundleV2,
  assets: AssetView[],
  line: LineViewV2,
  asset: AssetView,
  borrower: PublicKey,
  amount: bigint,
  positions: PositionsV2 | undefined,
) {
  const sol = isSolMint(asset.mint);
  const destination = ataV2(asset.mint, borrower, asset.tokenProgram);
  const ixs: TransactionInstruction[] = [ensureAta(borrower, asset.mint, borrower, asset.tokenProgram)];
  const hasDebt = line.numbers.principal > ZERO || line.numbers.interestOwed > ZERO;
  ixs.push(
    await program.methods
      .withdrawCollateral(toBN(amount))
      .accountsStrict({
        borrower,
        pool: pool.address,
        line: line.address,
        asset: asset.address,
        mint: asset.mint,
        collateralVault: v2.collateralVaultPda(line.address, asset.mint),
        destination,
        tokenProgram: asset.tokenProgram,
      })
      .remainingAccounts(hasDebt ? valuationMetas(line.numbers, assets) : [])
      .instruction(),
  );
  if (sol && (positions?.wsol ?? ZERO) === ZERO) ixs.push(createCloseAccountInstruction(destination, borrower, borrower, [], TOKEN_PROGRAM_ID));
  return ixs;
}

export async function closeLineIxs(program: ProgramV2, pool: PoolBundleV2, signer: PublicKey, line: PublicKey) {
  return [await program.methods.closeLine().accountsStrict({ signer, pool: pool.address, line }).instruction()];
}

// ---------------------------------------------------------------------------
// Permissionless
// ---------------------------------------------------------------------------

export async function activateIxsV2(program: ProgramV2, line: PublicKey) {
  return [await program.methods.activateLine().accountsStrict({ line }).instruction()];
}

/** Crank lines; each gets its valuation when every held asset has a fresh price (else only the stale-data freeze runs). */
export async function crankIxsV2(program: ProgramV2, pool: PoolBundleV2, assets: AssetView[], targets: Array<{ line: LineViewV2; valued: boolean }>) {
  return Promise.all(
    targets.map((t) =>
      program.methods
        .crank()
        .accountsStrict({ pool: pool.address, line: t.line.address })
        .remainingAccounts(t.valued ? valuationMetas(t.line.numbers, assets) : [])
        .instruction(),
    ),
  );
}

export async function executeChangeIxsV2(program: ProgramV2, pool: PoolBundleV2, change: ChangeViewV2) {
  const poolKind = v2.changeTarget(change.kind) === "pool";
  return [
    await program.methods
      .executeChange()
      .accountsStrict({ pool: pool.address, target: poolKind ? pool.address : change.target, change: change.address })
      .instruction(),
  ];
}

export async function markRecoveryIxs(program: ProgramV2, pool: PoolBundleV2, asset: AssetView) {
  return [
    await program.methods
      .markRecovery()
      .accountsStrict({ pool: pool.address, asset: asset.address })
      .remainingAccounts(v2.recoveryAccounts(asset.ref))
      .instruction(),
  ];
}

// ---------------------------------------------------------------------------
// Risk Council (authority = the pool's authority; the Squads vault on devnet)
// ---------------------------------------------------------------------------

export async function approveLineIxs(program: ProgramV2, pool: PoolBundleV2, authority: PublicKey, application: PublicKey, lineId: number) {
  return [
    await program.methods
      .approveLine()
      .accountsStrict({ authority, pool: pool.address, application, line: v2.linePda(pool.address, lineId), ...common })
      .instruction(),
  ];
}

export async function rejectLineIxs(program: ProgramV2, pool: PoolBundleV2, authority: PublicKey, application: PublicKey) {
  return [
    await program.methods
      .rejectLine()
      .accountsStrict({ authority, pool: pool.address, application, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

export async function restoreIxsV2(program: ProgramV2, pool: PoolBundleV2, authority: PublicKey, line: PublicKey) {
  return [
    await program.methods
      .councilRestore()
      .accountsStrict({ authority, pool: pool.address, line, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

export async function declareDefaultIxsV2(program: ProgramV2, pool: PoolBundleV2, assets: AssetView[], authority: PublicKey, line: LineViewV2) {
  const positions = line.numbers.positions.map((p) => ({ mint: new PublicKey(p.mint), amount: p.amount }));
  return [
    await program.methods
      .declareDefault()
      .accountsStrict({ authority, pool: pool.address, line: line.address, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .remainingAccounts(v2.defaultAccounts(line.address, { positions }, assets.map((a) => a.ref)))
      .instruction(),
  ];
}

/** Queue a timelocked change. `target` is the Line, the CollateralAsset or the new key; `changeId` is `pool.change_count` at execution. */
export async function queueChangeIxsV2(
  program: ProgramV2,
  pool: PoolBundleV2,
  authority: PublicKey,
  kind: v2.ChangeKindV2,
  target: PublicKey,
  value: bigint,
  changeId: number,
) {
  return [
    await program.methods
      .queueChange(v2.changeKindArg(kind) as never, toBN(value))
      .accountsStrict({ authority, pool: pool.address, target, change: v2.changePda(pool.address, changeId), ...common })
      .instruction(),
  ];
}

export async function cancelChangeIxsV2(program: ProgramV2, pool: PoolBundleV2, authority: PublicKey, change: PublicKey) {
  return [
    await program.methods
      .cancelChange()
      .accountsStrict({ authority, pool: pool.address, change, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

export async function setPausedIxsV2(program: ProgramV2, pool: PoolBundleV2, signer: PublicKey, deposits: boolean, draws: boolean) {
  return [
    await program.methods
      .setPaused(deposits, draws)
      .accountsStrict({ signer, pool: pool.address, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

export async function tightenIxsV2(program: ProgramV2, pool: PoolBundleV2, signer: PublicKey, line: PublicKey, action: v2.TightenAction, value = 0) {
  return [
    await program.methods
      .tighten(action, value)
      .accountsStrict({ signer, pool: pool.address, line, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
      .instruction(),
  ];
}

export { MEMO_PROGRAM_ID };
