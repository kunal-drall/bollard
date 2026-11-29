/**
 * View models: raw accounts in, display-ready figures out. All math goes
 * through the SDK's `poolMath`, which mirrors the program exactly.
 */
import type { Program } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey, SYSVAR_CLOCK_PUBKEY, type AccountInfo, type Connection } from "@solana/web3.js";
import {
  cashVaultPda,
  changeKindKey,
  decodeLabel,
  deskForLine,
  fenderMintPda,
  freezeReasonLabel,
  poolMath,
  reportHashToHex,
  seniorMintPda,
  toLineNumbers,
  toPoolNumbers,
  type Bollard,
  type ChangeKindKey,
  type CrankAction,
  type DrawCheck,
  type LineAccount,
  type LineNumbers,
  type PendingChangeAccount,
  type PoolAccount,
  type PoolNumbers,
  type PoolSnapshot,
} from "@bollard/sdk";
import { setClusterClock } from "./store";

const ZERO = BigInt(0);

// ---------------------------------------------------------------------------
// Raw decoding helpers
// ---------------------------------------------------------------------------

function dv(data: Uint8Array) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

/** SPL token account amount (offset 64), or 0 when missing. */
export function tokenAmount(info: AccountInfo<Uint8Array> | null): bigint {
  if (!info || info.data.length < 72) return ZERO;
  return dv(info.data).getBigUint64(64, true);
}

/** SPL mint supply (offset 36), or 0 when missing. */
export function mintSupply(info: AccountInfo<Uint8Array> | null): bigint {
  if (!info || info.data.length < 44) return ZERO;
  return dv(info.data).getBigUint64(36, true);
}

/** Clock sysvar unix_timestamp (offset 32). */
function clockUnix(info: AccountInfo<Uint8Array> | null): number | null {
  if (!info || info.data.length < 40) return null;
  return Number(dv(info.data).getBigInt64(32, true));
}

export const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

// ---------------------------------------------------------------------------
// Pool
// ---------------------------------------------------------------------------

export interface PoolBundle {
  address: PublicKey;
  account: PoolAccount;
  numbers: PoolNumbers;
  cash: bigint;
  seniorSupply: bigint;
  fenderSupply: bigint;
  /** Cluster unix time when this bundle was read. */
  readAt: number;
}

/** Pool, cash vault, both mints and the Clock sysvar in one RPC call. Null if the pool does not exist. */
export async function fetchPoolBundle(
  connection: Connection,
  program: Program<Bollard>,
  pool: PublicKey,
): Promise<PoolBundle | null> {
  const infos = await connection.getMultipleAccountsInfo(
    [pool, cashVaultPda(pool), seniorMintPda(pool), fenderMintPda(pool), SYSVAR_CLOCK_PUBKEY],
    "confirmed",
  );
  const [poolInfo, cashInfo, seniorInfo, fenderInfo, clockInfo] = infos;
  const now = clockUnix(clockInfo ?? null);
  if (now !== null) setClusterClock(now);
  if (!poolInfo) return null;
  const account = program.coder.accounts.decode<PoolAccount>("pool", poolInfo.data);
  return {
    address: pool,
    account,
    numbers: toPoolNumbers(account),
    cash: tokenAmount(cashInfo ?? null),
    seniorSupply: mintSupply(seniorInfo ?? null),
    fenderSupply: mintSupply(fenderInfo ?? null),
    readAt: now ?? Math.floor(Date.now() / 1000),
  };
}

export function poolFigures(pool: PoolBundle, now: number): PoolSnapshot {
  return poolMath.poolSnapshot(pool.numbers, pool.cash, pool.seniorSupply, pool.fenderSupply, Math.max(now, pool.numbers.seniorLastAccrual));
}

export type Role = "council" | "guardian" | "harbormaster";

export function rolesOf(pool: PoolBundle | undefined, wallet: PublicKey | null): Role[] {
  if (!pool || !wallet) return [];
  const out: Role[] = [];
  if (pool.account.authority.equals(wallet)) out.push("council");
  if (pool.account.guardian.equals(wallet)) out.push("guardian");
  if (pool.account.harbormaster.equals(wallet)) out.push("harbormaster");
  return out;
}

export const ROLE_LABEL: Record<Role, string> = {
  council: "Risk Council",
  guardian: "Guardian",
  harbormaster: "Harbormaster",
};

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export interface LineView {
  address: PublicKey;
  key: string;
  id: number;
  label: string;
  desk: ReturnType<typeof deskForLine>;
  borrower: PublicKey;
  drawWallet: PublicKey;
  numbers: LineNumbers;
  /** Hex sha256 of the last Harbormaster report, or null if never attested. */
  reportHash: string | null;
}

export function toLineView(address: PublicKey, account: LineAccount): LineView {
  const hex = reportHashToHex(account.lastReportHash);
  return {
    address,
    key: address.toBase58(),
    id: account.id,
    label: decodeLabel(account.label) || `Line ${account.id}`,
    desk: deskForLine(address),
    borrower: account.borrower,
    drawWallet: account.drawWallet,
    numbers: toLineNumbers(account),
    reportHash: /^0+$/.test(hex) ? null : hex,
  };
}

export async function fetchLines(program: Program<Bollard>, pool: PublicKey): Promise<LineView[]> {
  const rows = await program.account.line.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return rows.map((r) => toLineView(r.publicKey, r.account)).sort((a, b) => a.id - b.id);
}

export interface LineFigures {
  /** Line accrued to `now`, as the next instruction would see it. */
  line: LineNumbers;
  debt: bigint;
  unsecured: bigint;
  ratioBps: number | null;
  available: bigint;
  headroom: bigint;
  /** Principal as bps of the available limit; null when the available limit is 0. */
  utilizationBps: number | null;
  attestationAge: number | null;
  /** Cluster time at which the attestation goes stale (null if never attested). */
  staleAt: number | null;
  checks: DrawCheck[];
  maxDraw: bigint;
  crank: CrankAction[];
}

export function lineFigures(view: LineView, pool: PoolBundle, now: number): LineFigures {
  const t = Math.max(now, view.numbers.lastAccrual, pool.numbers.seniorLastAccrual);
  const { line } = poolMath.accrueBoth(view.numbers, pool.numbers, t);
  const available = poolMath.availableLimit(line);
  const { checks } = poolMath.drawChecks(view.numbers, pool.numbers, pool.cash, ZERO, t);
  return {
    line,
    debt: poolMath.debt(line),
    unsecured: poolMath.unsecured(line),
    ratioBps: poolMath.collateralRatioBps(line),
    available,
    headroom: available > line.principal ? available - line.principal : ZERO,
    utilizationBps: available === ZERO ? null : Number((line.principal * BigInt(10_000)) / available),
    attestationAge: poolMath.attestationAge(line, t),
    staleAt: line.lastAttestation > 0 ? poolMath.staleAfter(line, pool.numbers) : null,
    checks,
    maxDraw: poolMath.maxDraw(view.numbers, pool.numbers, pool.cash, t),
    crank: poolMath.crankPreview(view.numbers, pool.numbers, t).actions,
  };
}

/** State text with the freeze reason when there is one: "Frozen (stale data)". */
export function stateDetail(n: LineNumbers): string | null {
  if (n.state === "frozen" && n.frozenBy !== "none") return `Frozen by ${freezeReasonLabel(n.frozenBy).toLowerCase()}`;
  return null;
}

// ---------------------------------------------------------------------------
// Pending changes
// ---------------------------------------------------------------------------

export interface ChangeView {
  address: PublicKey;
  key: string;
  line: PublicKey;
  kind: ChangeKindKey;
  value: bigint;
  proposer: PublicKey;
  eta: number;
  executed: boolean;
}

export async function fetchChanges(program: Program<Bollard>, pool: PublicKey): Promise<ChangeView[]> {
  const rows = await program.account.pendingChange.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return rows
    .map(({ publicKey, account }: { publicKey: PublicKey; account: PendingChangeAccount }) => ({
      address: publicKey,
      key: publicKey.toBase58(),
      line: account.line,
      kind: changeKindKey(account.kind),
      value: BigInt(account.value.toString()),
      proposer: account.proposer,
      eta: Number(account.eta.toString()),
      executed: account.executed,
    }))
    .sort((a, b) => b.eta - a.eta);
}

// ---------------------------------------------------------------------------
// Wallet positions
// ---------------------------------------------------------------------------

export interface Positions {
  wallet: PublicKey;
  lamports: number;
  usdc: bigint;
  senior: bigint;
  fender: bigint;
  usdcAta: PublicKey;
  usdcAtaExists: boolean;
}

export async function fetchPositions(connection: Connection, pool: PoolBundle, wallet: PublicKey): Promise<Positions> {
  const usdcAta = ata(pool.account.usdcMint, wallet);
  const [u, s, f, w] = await connection.getMultipleAccountsInfo(
    [usdcAta, ata(pool.account.seniorMint, wallet), ata(pool.account.fenderMint, wallet), wallet],
    "confirmed",
  );
  return {
    wallet,
    lamports: w?.lamports ?? 0,
    usdc: tokenAmount(u ?? null),
    senior: tokenAmount(s ?? null),
    fender: tokenAmount(f ?? null),
    usdcAta,
    usdcAtaExists: !!u,
  };
}

/** Value of a share balance at NAV, floored like the program's redemption. */
export function shareValue(shares: bigint, supply: bigint, value: bigint): bigint {
  if (supply === ZERO || shares === ZERO) return ZERO;
  return (shares * value) / supply;
}
