/**
 * bollard_v2 view models: raw accounts in, display-ready figures out. Every figure
 * goes through the SDK's v2 `poolMath`, which mirrors the program (valuation with
 * haircuts and max-share caps, booked cash, pending payouts, recovery value).
 */
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey, SYSVAR_CLOCK_PUBKEY, type AccountInfo, type Connection } from "@solana/web3.js";
import { v2 } from "@bollard/sdk";
import { setClusterClock } from "../store";
import type { ProgramV2 } from "./program";

const { poolMath } = v2;
const ZERO = BigInt(0);
const BPS = BigInt(10_000);

// ---------------------------------------------------------------------------
// Raw helpers (work for SPL Token and Token-2022: the base layouts are the same)
// ---------------------------------------------------------------------------

function dv(data: Uint8Array) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

export function tokenAmountV2(info: AccountInfo<Uint8Array> | null | undefined): bigint {
  if (!info || info.data.length < 72) return ZERO;
  return dv(info.data).getBigUint64(64, true);
}

export function mintSupplyV2(info: AccountInfo<Uint8Array> | null | undefined): bigint {
  if (!info || info.data.length < 44) return ZERO;
  return dv(info.data).getBigUint64(36, true);
}

function clockUnix(info: AccountInfo<Uint8Array> | null | undefined): number | null {
  if (!info || info.data.length < 40) return null;
  return Number(dv(info.data).getBigInt64(32, true));
}

const big = (v: { toString(): string }) => BigInt(v.toString());
const num = (v: { toString(): string }) => Number(v.toString());

/** Associated token account (owner may be a PDA) under `program`. */
export const ataV2 = (mint: PublicKey, owner: PublicKey, program: PublicKey) =>
  getAssociatedTokenAddressSync(mint, owner, true, program);

export const SOL_MINT = v2.NATIVE_MINT;
export const isSolMint = (m: PublicKey | string) => (typeof m === "string" ? m : m.toBase58()) === SOL_MINT.toBase58();

// ---------------------------------------------------------------------------
// Prices (Pyth PriceUpdateV2, checked exactly as `read_price`)
// ---------------------------------------------------------------------------

export interface PriceView {
  feedId: string;
  account: PublicKey;
  /** "SOL/USD". */
  label: string;
  update: v2.PriceUpdateV2 | null;
  check: v2.PriceCheck;
  /** Display float (never used for checks). */
  value: number | null;
  /** Seconds between publish and the read. */
  age: number | null;
}

/** Feed id → price account and label, from the v2 config (oracle feeds and asset entries). */
export function feedAccounts(config: v2.PoolConfigV2): Map<string, { account: PublicKey; label: string }> {
  const m = new Map<string, { account: PublicKey; label: string }>();
  for (const [label, f] of Object.entries(v2.DEVNET_V2_CONFIG.oracle.feeds)) m.set(f.feedId, { account: new PublicKey(f.account), label });
  for (const a of config.assets) {
    if (a.priceAccount && !m.has(a.feedId)) m.set(a.feedId, { account: new PublicKey(a.priceAccount), label: `${a.symbol}/USD` });
  }
  return m;
}

function priceView(
  feedId: string,
  account: PublicKey,
  label: string,
  info: AccountInfo<Uint8Array> | null | undefined,
  pool: v2.PoolNumbersV2,
  now: number,
): PriceView {
  if (!info) {
    return { feedId, account, label, update: null, check: { ok: false, error: "InvalidPriceAccount", update: null }, value: null, age: null };
  }
  const update = v2.parsePriceUpdateV2(info.data);
  const check = v2.checkPrice({ owner: info.owner, data: info.data }, v2.feedIdFromHex(feedId), pool, now);
  return {
    feedId,
    account,
    label,
    update,
    check,
    value: update ? v2.priceToNumber(update) : null,
    age: update ? now - update.publishTime : null,
  };
}

// ---------------------------------------------------------------------------
// Pool bundle
// ---------------------------------------------------------------------------

export interface PoolBundleV2 {
  key: string;
  config: v2.PoolConfigV2;
  address: PublicKey;
  account: v2.PoolAccountV2;
  numbers: v2.PoolNumbersV2;
  seniorSupply: bigint;
  fenderSupply: bigint;
  stableMint: PublicKey;
  stableProgram: PublicKey;
  fenderProgram: PublicKey;
  gated: boolean;
  symbols: { stable: string; senior: string; fender: string };
  prices: PriceView[];
  /** Cluster unix time of the read. */
  readAt: number;
}

/** Pool, both share mints, the Clock sysvar and every configured price account in one RPC call. */
export async function fetchPoolBundleV2(connection: Connection, program: ProgramV2, config: v2.PoolConfigV2): Promise<PoolBundleV2 | null> {
  const address = new PublicKey(config.pool);
  const feeds = [...feedAccounts(config).entries()];
  const infos = await connection.getMultipleAccountsInfo(
    [address, new PublicKey(config.seniorMint), new PublicKey(config.fenderMint), SYSVAR_CLOCK_PUBKEY, ...feeds.map(([, f]) => f.account)],
    "confirmed",
  );
  const [poolInfo, seniorInfo, fenderInfo, clockInfo] = infos;
  const now = clockUnix(clockInfo);
  if (now !== null) setClusterClock(now);
  if (!poolInfo) return null;
  const account = program.coder.accounts.decode<v2.PoolAccountV2>("pool", poolInfo.data);
  const numbers = v2.toPoolNumbersV2(account);
  const readAt = now ?? Math.floor(Date.now() / 1000);
  return {
    key: config.key,
    config,
    address,
    account,
    numbers,
    seniorSupply: mintSupplyV2(seniorInfo),
    fenderSupply: mintSupplyV2(fenderInfo),
    stableMint: account.stableMint,
    stableProgram: account.stableTokenProgram,
    fenderProgram: account.fenderTokenProgram,
    gated: account.fenderTokenProgram.equals(TOKEN_2022_PROGRAM_ID),
    symbols: { stable: config.stable.symbol, senior: config.shares.senior.symbol, fender: config.shares.fender.symbol },
    prices: feeds.map(([feedId, f], i) => priceView(feedId, f.account, f.label, infos[4 + i], numbers, readAt)),
    readAt,
  };
}

export function poolSnapshot(pool: PoolBundleV2, now: number): v2.PoolSnapshotV2 {
  return poolMath.poolSnapshotV2(pool.numbers, pool.seniorSupply, pool.fenderSupply, Math.max(now, pool.numbers.seniorLastAccrual));
}

/** Accepted prices by feed id (the ones `read_price` would take right now). */
export function priceBook(pool: PoolBundleV2): Map<string, v2.OraclePrice> {
  const m = new Map<string, v2.OraclePrice>();
  for (const p of pool.prices) if (p.check.ok) m.set(p.feedId, p.check);
  return m;
}

// ---------------------------------------------------------------------------
// Collateral assets
// ---------------------------------------------------------------------------

export interface AssetView {
  address: PublicKey;
  mint: PublicKey;
  mintKey: string;
  symbol: string;
  decimals: number;
  numbers: v2.AssetNumbers;
  tokenProgram: PublicKey;
  recoveryVault: PublicKey;
  ref: v2.PoolAssetRef;
  isStable: boolean;
  par: boolean;
}

export function symbolFor(config: v2.PoolConfigV2, mint: PublicKey | string): string {
  const key = typeof mint === "string" ? mint : mint.toBase58();
  if (key === config.stable.mint) return config.stable.symbol;
  const a = config.assets.find((x) => x.mint === key);
  if (a) return a.symbol;
  if (isSolMint(key)) return "SOL";
  return `${key.slice(0, 4)}…`;
}

export async function fetchAssetsV2(program: ProgramV2, config: v2.PoolConfigV2): Promise<AssetView[]> {
  const pool = new PublicKey(config.pool);
  const feeds = feedAccounts(config);
  const rows = await program.account.collateralAsset.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return rows
    .map(({ publicKey, account }) => {
      const n = v2.toAssetNumbers(account);
      const par = poolMath.isPar(n);
      return {
        address: publicKey,
        mint: account.mint,
        mintKey: n.mint,
        symbol: symbolFor(config, account.mint),
        decimals: n.decimals,
        numbers: n,
        tokenProgram: account.tokenProgram,
        recoveryVault: account.recoveryVault,
        isStable: n.mint === config.stable.mint,
        par,
        ref: {
          mint: account.mint,
          asset: publicKey,
          feedId: n.feedId,
          priceAccount: par ? null : feeds.get(n.feedId)?.account ?? null,
          tokenProgram: account.tokenProgram,
          recoveryVault: account.recoveryVault,
          decimals: n.decimals,
        },
      };
    })
    .sort((a, b) => Number(b.isStable) - Number(a.isStable) || a.symbol.localeCompare(b.symbol));
}

export function assetMap(assets: AssetView[]): Map<string, v2.AssetNumbers> {
  return new Map(assets.map((a) => [a.mintKey, a.numbers]));
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export interface LineViewV2 {
  address: PublicKey;
  key: string;
  id: number;
  label: string;
  borrower: PublicKey;
  drawWallet: PublicKey;
  application: PublicKey | null;
  numbers: v2.LineNumbersV2;
  reportHash: string | null;
  desk: v2.DeskConfigV2 | null;
}

export async function fetchLinesV2(program: ProgramV2, config: v2.PoolConfigV2): Promise<LineViewV2[]> {
  const pool = new PublicKey(config.pool);
  const rows = await program.account.line.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return rows
    .map(({ publicKey, account }) => {
      const hex = v2.reportHashToHex(account.lastReportHash);
      return {
        address: publicKey,
        key: publicKey.toBase58(),
        id: account.id,
        label: v2.decodeLabel(account.label) || `Line ${account.id}`,
        borrower: account.borrower,
        drawWallet: account.drawWallet,
        application: account.application.equals(PublicKey.default) ? null : account.application,
        numbers: v2.toLineNumbersV2(account),
        reportHash: /^0+$/.test(hex) ? null : hex,
        desk: config.desks.find((d) => d.line === publicKey.toBase58()) ?? null,
      };
    })
    .sort((a, b) => a.id - b.id);
}

export interface LineFiguresV2 {
  line: v2.LineNumbersV2;
  debt: bigint;
  /** Null when a held asset has no fresh price (the program would fail ValuationIncomplete). */
  valuation: v2.LineValuation | null;
  value: bigint | null;
  ratioBps: number | null;
  unsecured: bigint | null;
  available: bigint;
  headroom: bigint;
  utilizationBps: number | null;
  attestationAge: number | null;
  staleAt: number | null;
  checks: v2.DrawCheckV2[];
  firstFailure: v2.BollardV2ErrorName | null;
  maxDraw: bigint;
  crank: v2.CrankActionV2[];
  /** True when the line holds collateral that needs an oracle price. */
  needsOracle: boolean;
}

export function lineFiguresV2(
  view: LineViewV2,
  pool: PoolBundleV2,
  assets: Map<string, v2.AssetNumbers>,
  prices: Map<string, v2.OraclePrice>,
  now: number,
  amount = ZERO,
): LineFiguresV2 {
  const t = Math.max(now, view.numbers.lastAccrual, pool.numbers.seniorLastAccrual);
  const { line } = poolMath.accrueBoth(view.numbers, pool.numbers, t);
  const valuation = poolMath.tryValueLine(line, assets, prices, pool.numbers.stableDecimals);
  const value = valuation ? valuation.value : poolMath.unvalued(line);
  const debt = poolMath.debt(line);
  const available = poolMath.availableLimit(line);
  const { checks, firstFailure } = poolMath.drawChecksV2(view.numbers, pool.numbers, value, amount, t);
  const needsOracle = line.positions.some((p) => {
    if (p.amount === ZERO) return false;
    const a = assets.get(p.mint);
    return !!a && poolMath.needsPrice(a);
  });
  return {
    line,
    debt,
    valuation,
    value,
    ratioBps: value === null ? null : poolMath.collateralRatioBps(value, debt),
    unsecured: value === null ? null : poolMath.unsecured(debt, value),
    available,
    headroom: available > line.principal ? available - line.principal : ZERO,
    utilizationBps: available === ZERO ? null : Number((line.principal * BPS) / available),
    attestationAge: poolMath.attestationAge(line, t),
    staleAt: line.lastAttestation > 0 ? poolMath.staleAfter(line, pool.numbers) : null,
    checks,
    firstFailure,
    maxDraw: poolMath.maxDrawV2(view.numbers, pool.numbers, value, t),
    crank: poolMath.crankPreviewV2(view.numbers, pool.numbers, valuation ? valuation.value : null, t).actions,
    needsOracle,
  };
}

// ---------------------------------------------------------------------------
// Applications, changes, epochs
// ---------------------------------------------------------------------------

export interface ApplicationView {
  address: PublicKey;
  key: string;
  id: number;
  borrower: PublicKey;
  label: string;
  terms: {
    drawWallet: PublicKey;
    limit: bigint;
    rateBps: number;
    minCollateralBps: number;
    callCollateralBps: number;
    minEquity: bigint;
    maturity: number;
  };
  status: v2.ApplicationStatusKey;
  line: PublicKey | null;
  createdAt: number;
  decidedAt: number;
}

export async function fetchApplications(program: ProgramV2, config: v2.PoolConfigV2): Promise<ApplicationView[]> {
  const pool = new PublicKey(config.pool);
  const rows = await program.account.lineApplication.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return rows
    .map(({ publicKey, account: a }) => ({
      address: publicKey,
      key: publicKey.toBase58(),
      id: a.id,
      borrower: a.borrower,
      label: v2.decodeLabel(a.terms.label) || `Application ${a.id}`,
      terms: {
        drawWallet: a.terms.drawWallet,
        limit: big(a.terms.limit),
        rateBps: a.terms.rateBps,
        minCollateralBps: a.terms.minCollateralBps,
        callCollateralBps: a.terms.callCollateralBps,
        minEquity: big(a.terms.minEquity),
        maturity: num(a.terms.maturity),
      },
      status: v2.applicationStatusKey(a.status),
      line: a.line.equals(PublicKey.default) ? null : a.line,
      createdAt: num(a.createdAt),
      decidedAt: num(a.decidedAt),
    }))
    .sort((a, b) => b.id - a.id);
}

export interface ChangeViewV2 {
  address: PublicKey;
  key: string;
  target: PublicKey;
  kind: v2.ChangeKindV2;
  value: bigint;
  from: bigint;
  fromKey: PublicKey;
  version: number;
  proposer: PublicKey;
  eta: number;
  executed: boolean;
  cancelled: boolean;
}

export async function fetchChangesV2(program: ProgramV2, config: v2.PoolConfigV2): Promise<ChangeViewV2[]> {
  const pool = new PublicKey(config.pool);
  const rows = await program.account.pendingChange.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return rows
    .map(({ publicKey, account: c }) => ({
      address: publicKey,
      key: publicKey.toBase58(),
      target: c.target,
      kind: v2.changeKindKeyV2(c.kind),
      value: big(c.value),
      from: big(c.from),
      fromKey: c.fromKey,
      version: c.version,
      proposer: c.proposer,
      eta: num(c.eta),
      executed: c.executed,
      cancelled: c.cancelled,
    }))
    .sort((a, b) => b.eta - a.eta);
}

export interface EpochView {
  address: PublicKey;
  id: number;
  requestedShares: bigint;
  filledShares: bigint;
  payout: bigint;
  seniorValue: bigint;
  seniorSupply: bigint;
  processedAt: number;
}

export async function fetchEpochs(program: ProgramV2, config: v2.PoolConfigV2): Promise<EpochView[]> {
  const pool = new PublicKey(config.pool);
  const rows = await program.account.epoch.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return rows
    .map(({ publicKey, account: e }) => ({
      address: publicKey,
      id: e.id,
      requestedShares: big(e.requestedShares),
      filledShares: big(e.filledShares),
      payout: big(e.payout),
      seniorValue: big(e.seniorValue),
      seniorSupply: big(e.seniorSupply),
      processedAt: num(e.processedAt),
    }))
    .sort((a, b) => b.id - a.id);
}

// ---------------------------------------------------------------------------
// Wallet positions
// ---------------------------------------------------------------------------

export interface CredentialView {
  /** The pool sets a schema for this tranche. */
  required: boolean;
  address: PublicKey | null;
  exists: boolean;
  check: v2.CredentialCheck;
  expiry: number | null;
}

export interface RequestView {
  address: PublicKey;
  epoch: number;
  shares: bigint;
  cancellable: bigint;
  claimable: bigint;
}

export interface PositionsV2 {
  wallet: PublicKey;
  lamports: number;
  stable: bigint;
  stableAta: PublicKey;
  stableAtaExists: boolean;
  senior: bigint;
  seniorAta: PublicKey;
  fender: bigint;
  fenderAta: PublicKey;
  fenderAtaExists: boolean;
  /** The Fender account exists and is frozen (gated pools start every account frozen). */
  fenderFrozen: boolean;
  wsol: bigint;
  wsolAta: PublicKey;
  wsolAtaExists: boolean;
  request: RequestView | null;
  lock: { address: PublicKey; lockedShares: bigint; unlockAt: number } | null;
  lender: CredentialView;
  professional: CredentialView;
  /** On the Fender allowlist (null when the pool is not gated or no list is configured). */
  allowlisted: boolean | null;
}

export async function fetchPositionsV2(
  connection: Connection,
  program: ProgramV2,
  pool: PoolBundleV2,
  wallet: PublicKey,
): Promise<PositionsV2> {
  const a = pool.account;
  const stableAta = ataV2(a.stableMint, wallet, pool.stableProgram);
  const seniorAta = ataV2(a.seniorMint, wallet, TOKEN_PROGRAM_ID);
  const fenderAta = ataV2(a.fenderMint, wallet, pool.fenderProgram);
  const wsolAta = ataV2(SOL_MINT, wallet, TOKEN_PROGRAM_ID);
  const requestPda = v2.redeemRequestPda(pool.address, wallet);
  const lockPda = v2.fenderLockPda(pool.address, wallet);
  const lenderAtt = v2.depositAttestation(a, v2.TRANCHE.SENIOR, wallet);
  const proAtt = v2.depositAttestation(a, v2.TRANCHE.FENDER, wallet);
  const list = v2.DEVNET_V2.fenderAllowlist?.list ?? null;
  const entry = pool.gated && list ? v2.gateWalletEntryPda(list, wallet) : null;
  const keys = [wallet, stableAta, seniorAta, fenderAta, wsolAta, requestPda, lockPda, lenderAtt ?? PublicKey.default, proAtt ?? PublicKey.default, entry ?? PublicKey.default];
  const [w, s, sn, f, ws, rq, lk, la, pa, en] = await connection.getMultipleAccountsInfo(keys, "confirmed");
  const now = pool.readAt;
  const cred = (tranche: v2.Tranche, address: PublicKey | null, info: AccountInfo<Uint8Array> | null | undefined): CredentialView => {
    if (!address) return { required: false, address: null, exists: false, check: { ok: true }, expiry: null };
    const parsed = info ? v2.parseSasAttestation(info.data) : null;
    return {
      required: true,
      address,
      exists: !!info,
      check: v2.checkCredential(a, tranche, wallet, info ? { address, owner: info.owner, data: info.data } : null, now),
      expiry: parsed ? parsed.expiry : null,
    };
  };
  let request: RequestView | null = null;
  if (rq) {
    const r = program.coder.accounts.decode<v2.RedeemRequestAccount>("redeemRequest", rq.data);
    request = { address: requestPda, epoch: r.epoch, shares: big(r.shares), cancellable: big(r.cancellable), claimable: big(r.claimable) };
  }
  let lock: PositionsV2["lock"] = null;
  if (lk) {
    const l = program.coder.accounts.decode<v2.FenderLockAccount>("fenderLock", lk.data);
    lock = { address: lockPda, lockedShares: big(l.lockedShares), unlockAt: num(l.unlockAt) };
  }
  return {
    wallet,
    lamports: w?.lamports ?? 0,
    stable: tokenAmountV2(s),
    stableAta,
    stableAtaExists: !!s,
    senior: tokenAmountV2(sn),
    seniorAta,
    fender: tokenAmountV2(f),
    fenderAta,
    fenderAtaExists: !!f,
    fenderFrozen: !!f && v2.isFrozenTokenAccount(f.data),
    wsol: tokenAmountV2(ws),
    wsolAta,
    wsolAtaExists: !!ws,
    request,
    lock,
    lender: cred(v2.TRANCHE.SENIOR, lenderAtt, la),
    professional: cred(v2.TRANCHE.FENDER, proAtt, pa),
    allowlisted: entry ? !!en : null,
  };
}

/** Value of a share balance at NAV, floored like the program. */
export function shareValueV2(shares: bigint, supply: bigint, value: bigint): bigint {
  if (supply === ZERO || shares === ZERO) return ZERO;
  return (shares * value) / supply;
}

/** What a claim would pay now and leave queued (mirror of `claim_redeem`'s settlement). */
export function claimPreview(req: RequestView, epochs: EpochView[], openEpochId: number) {
  return poolMath.settleRequest(
    { epoch: req.epoch, shares: req.shares, cancellable: req.cancellable, claimable: req.claimable },
    epochs.map((e) => ({ id: e.id, requestedShares: e.requestedShares, filledShares: e.filledShares, payout: e.payout })),
    openEpochId,
  );
}

export type RoleV2 = "council" | "guardian" | "harbormaster" | "member";

export const ROLE_LABEL_V2: Record<RoleV2, string> = {
  council: "Risk Council key",
  member: "Council member (Squads)",
  guardian: "Guardian",
  harbormaster: "Harbormaster",
};

/** Roles of `wallet` on the pool. "member" = a member of the Squads multisig whose vault is the authority. */
export function rolesV2(pool: PoolBundleV2 | undefined, wallet: PublicKey | null): RoleV2[] {
  if (!pool || !wallet) return [];
  const out: RoleV2[] = [];
  if (pool.account.authority.equals(wallet)) out.push("council");
  const c = v2.DEVNET_V2.council;
  if (c && pool.account.authority.equals(c.vault) && c.members.some((m) => m.equals(wallet))) out.push("member");
  if (pool.account.guardian.equals(wallet)) out.push("guardian");
  if (pool.account.harbormaster.equals(wallet)) out.push("harbormaster");
  return out;
}

/** The pool authority is the configured Squads vault, so council actions go through proposals. */
export function councilIsSquads(pool: PoolBundleV2): boolean {
  const c = v2.DEVNET_V2.council;
  return !!c && pool.account.authority.equals(c.vault);
}

export { ZERO };
