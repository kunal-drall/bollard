/**
 * Harbormaster v2 keeper logic, shared by `v2/tick.ts` and `v2/setup.ts`. The
 * Harbormaster can only tighten: it attests (memo-backed), margin-calls and cuts
 * the available factor. Everything else here is permissionless: crank, mark_recovery
 * and process_epoch.
 */
import {
  Connection,
  Keypair,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import type { Program } from "@anchor-lang/core";
import { MEMO_PROGRAM_ID, toBN, v2 } from "@bollard/sdk";
import { clusterNow, send } from "../../lib/tx";
import { ataOf, tokenAmount } from "./env";

const { poolMath } = v2;
type BollardV2 = v2.BollardV2;

export const EQUITY_SOURCE_V2 = "v2: draw-wallet stable + collateral at Pyth market value";

export interface PoolCtx {
  connection: Connection;
  program: Program<BollardV2>;
  pool: PublicKey;
  /** PriceUpdateV2 account per hex feed id (from devnet-v2.json `oracle.feeds`). */
  priceAccounts: Map<string, PublicKey>;
}

export interface PoolView {
  account: v2.PoolAccountV2;
  numbers: v2.PoolNumbersV2;
  /** On-chain assets by mint. */
  assets: Map<string, v2.AssetNumbers>;
  assetKeys: Map<string, PublicKey>;
  refs: v2.PoolAssetRef[];
  /** Fresh, accepted prices by hex feed id. */
  prices: Map<string, v2.OraclePrice>;
  /** Why a feed's price was refused (stale, wide, missing). */
  priceErrors: Map<string, string>;
  now: number;
}

export function memoIx(text: string): TransactionInstruction {
  return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(text, "utf8") });
}

export function fmtStable(v: bigint): string {
  const neg = v < BigInt(0);
  const a = neg ? -v : v;
  const whole = (a / BigInt(1_000_000)).toLocaleString("en-US");
  const cents = ((a % BigInt(1_000_000)) / BigInt(10_000)).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${cents}`;
}

export function fmtBps(bps: number | null): string {
  return bps === null ? "n/a" : `${(bps / 100).toFixed(2)}%`;
}

/** Read the pool, its registered assets and the prices they need, and check each price as the program would. */
export async function loadPoolView(ctx: PoolCtx): Promise<PoolView> {
  const [account, assetList, now] = await Promise.all([
    ctx.program.account.pool.fetch(ctx.pool, "confirmed"),
    ctx.program.account.collateralAsset.all([{ memcmp: { offset: 8, bytes: ctx.pool.toBase58() } }]),
    clusterNow(ctx.connection),
  ]);
  const numbers = v2.toPoolNumbersV2(account);
  const assets = new Map<string, v2.AssetNumbers>();
  const assetKeys = new Map<string, PublicKey>();
  const refs: v2.PoolAssetRef[] = [];
  for (const a of assetList) {
    const n = v2.toAssetNumbers(a.account);
    assets.set(n.mint, n);
    assetKeys.set(n.mint, a.publicKey);
    refs.push({
      mint: a.account.mint,
      asset: a.publicKey,
      feedId: n.feedId,
      priceAccount: ctx.priceAccounts.get(n.feedId) ?? null,
      tokenProgram: a.account.tokenProgram,
      recoveryVault: a.account.recoveryVault,
      decimals: n.decimals,
    });
  }
  const prices = new Map<string, v2.OraclePrice>();
  const priceErrors = new Map<string, string>();
  const feeds = [...new Set([...assets.values()].filter((a) => poolMath.needsPrice(a)).map((a) => a.feedId))];
  const infos = await ctx.connection.getMultipleAccountsInfo(
    feeds.map((f) => ctx.priceAccounts.get(f) ?? PublicKey.default),
    "confirmed",
  );
  feeds.forEach((feed, i) => {
    const info = infos[i];
    if (!ctx.priceAccounts.has(feed) || !info) {
      priceErrors.set(feed, "no price account");
      return;
    }
    const r = v2.checkPrice({ owner: info.owner, data: info.data }, v2.feedIdFromHex(feed), numbers, now);
    if (r.ok) prices.set(feed, r);
    else {
      const age = r.update ? ` (published ${now - r.update.publishTime}s ago)` : "";
      priceErrors.set(feed, `${r.error}${age}`);
    }
  });
  return { account, numbers, assets, assetKeys, refs, prices, priceErrors, now };
}

/** Every Line of the pool, by id. */
export async function poolLinesV2(program: Program<BollardV2>, pool: PublicKey) {
  const all = await program.account.line.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]);
  return all.sort((a, b) => a.account.id - b.account.id);
}

/** True when every oracle feed the line's held collateral needs has a fresh price. */
export function canValue(view: PoolView, line: v2.LineNumbersV2): boolean {
  return poolMath.tryValueLine(line, view.assets, view.prices, view.numbers.stableDecimals) !== null;
}

/** Valuation accounts for the line, or [] when a needed price is not fresh (crank then only checks staleness). */
export function valuationOrNone(view: PoolView, lineAcc: v2.LineAccountV2) {
  const n = v2.toLineNumbersV2(lineAcc);
  if (!canValue(view, n)) return [];
  return v2.valuationAccounts(lineAcc, view.refs);
}

export interface AttestResultV2 {
  signature: string;
  report: v2.HarbormasterReportV2;
  memo: string;
  equity: bigint;
  value: bigint;
  ratioBps: number | null;
  actions: v2.KeeperActionV2[];
  after: v2.LineNumbersV2;
  label: string;
}

/**
 * Measure the desk, build the report, and send one transaction: Memo(report JSON) +
 * post_attestation(equity, sha256(JSON)) + any tightening the rules call for.
 * Throws (and attests nothing) when the collateral cannot be valued, so a stale
 * oracle leads to the crank's stale-data freeze rather than to an attestation.
 */
export async function attestLineV2(
  ctx: PoolCtx,
  view: PoolView,
  harbormaster: Keypair,
  lineKey: PublicKey,
  opts: { payer?: Keypair; allowActions?: boolean } = {},
): Promise<AttestResultV2> {
  const lineAcc = await ctx.program.account.line.fetch(lineKey, "confirmed");
  const now = await clusterNow(ctx.connection);
  const { line } = poolMath.accrueBoth(v2.toLineNumbersV2(lineAcc), view.numbers, now);
  const valuation = poolMath.tryValueLine(line, view.assets, view.prices, view.numbers.stableDecimals);
  if (!valuation) {
    throw new Error(`cannot value collateral: ${[...view.priceErrors.values()].join(", ") || "missing asset"}`);
  }
  const stableProgram = view.account.stableTokenProgram;
  const wallet = await tokenAmount(ctx.connection, ataOf(view.account.stableMint, lineAcc.drawWallet, stableProgram));
  const equity = wallet + valuation.market;
  const d = poolMath.debt(line);
  const ratioBps = poolMath.collateralRatioBps(valuation.value, d);
  const rules = poolMath.keeperRules(line, equity, ratioBps);
  const actions = opts.allowActions === false ? [] : rules.actions;
  const usedFeeds = new Set(
    valuation.slots.map((s) => view.assets.get(s.mint)!).filter((a) => poolMath.needsPrice(a)).map((a) => a.feedId),
  );
  const report: v2.HarbormasterReportV2 = {
    v: 2,
    pool: ctx.pool.toBase58(),
    line: lineKey.toBase58(),
    id: lineAcc.id,
    equity: equity.toString(),
    min_equity: line.minEquity.toString(),
    wallet: wallet.toString(),
    collateral_market: valuation.market.toString(),
    collateral_value: valuation.value.toString(),
    debt: d.toString(),
    ratio_bps: ratioBps,
    min_ratio_bps: line.minCollateralBps,
    call_ratio_bps: line.callCollateralBps,
    prices: [...usedFeeds].map((feed) => {
      const p = view.prices.get(feed)!;
      return { feed, price: p.price.toString(), expo: p.expo, t: p.publishTime };
    }),
    checks: rules.checks,
    actions,
    src: EQUITY_SOURCE_V2,
    ts: now,
  };
  const memo = v2.encodeReportV2(report);
  const common = { pool: ctx.pool, line: lineKey, instructions: SYSVAR_INSTRUCTIONS_PUBKEY };
  const ixs: TransactionInstruction[] = [
    memoIx(memo),
    await ctx.program.methods
      .postAttestation(toBN(equity), v2.hashReport(memo))
      .accountsStrict({ harbormaster: harbormaster.publicKey, ...common })
      .instruction(),
  ];
  for (const action of actions) {
    const [code, value] =
      action === "cut_factor" ? [v2.TIGHTEN.CUT_FACTOR, poolMath.CUT_FACTOR_TO_BPS] : [v2.TIGHTEN.MARGIN_CALL, 0];
    ixs.push(
      await ctx.program.methods
        .tighten(code, value)
        .accountsStrict({ signer: harbormaster.publicKey, ...common })
        .instruction(),
    );
  }
  const label = v2.decodeLabel(lineAcc.label);
  const signature = await send(
    ctx.connection,
    `${["attest", ...actions].join("+")} ${label}`,
    ixs,
    opts.payer ?? harbormaster,
    [harbormaster],
  );
  const after = v2.toLineNumbersV2(await ctx.program.account.line.fetch(lineKey, "confirmed"));
  return { signature, report, memo, equity, value: valuation.value, ratioBps, actions, after, label };
}

/** Crank lines (permissionless) with their valuation accounts, three per transaction; one by one on failure. */
export async function crankLinesV2(
  ctx: PoolCtx,
  view: PoolView,
  payer: Keypair,
  lines: Array<{ publicKey: PublicKey; account: v2.LineAccountV2 }>,
): Promise<Map<string, { signature: string; valued: boolean } | Error>> {
  const out = new Map<string, { signature: string; valued: boolean } | Error>();
  const built = await Promise.all(
    lines.map(async (l) => {
      const remaining = valuationOrNone(view, l.account);
      const ix = await ctx.program.methods
        .crank()
        .accountsStrict({ pool: ctx.pool, line: l.publicKey })
        .remainingAccounts(remaining)
        .instruction();
      return { key: l.publicKey.toBase58(), ix, valued: remaining.length > 0 || !l.account.positions.some((p) => !p.amount.isZero()) };
    }),
  );
  const CHUNK = 3;
  for (let i = 0; i < built.length; i += CHUNK) {
    const chunk = built.slice(i, i + CHUNK);
    try {
      const sig = await send(ctx.connection, `crank ${chunk.length} line(s)`, chunk.map((c) => c.ix), payer);
      chunk.forEach((c) => out.set(c.key, { signature: sig, valued: c.valued }));
    } catch {
      for (const c of chunk) {
        try {
          out.set(c.key, { signature: await send(ctx.connection, `crank ${c.key.slice(0, 4)}…`, [c.ix], payer), valued: c.valued });
        } catch (e) {
          out.set(c.key, e instanceof Error ? e : new Error(String(e)));
        }
      }
    }
  }
  return out;
}

/**
 * mark_recovery for every asset holding seized collateral whose mark would move
 * (both ways, never above the book). Skips assets whose price is not fresh.
 */
export async function markRecoveries(
  ctx: PoolCtx,
  view: PoolView,
  payer: Keypair,
): Promise<Array<{ mint: string; from: bigint; to: bigint; signature: string } | { mint: string; skipped: string }>> {
  const out: Array<{ mint: string; from: bigint; to: bigint; signature: string } | { mint: string; skipped: string }> = [];
  for (const [mint, asset] of view.assets) {
    if (asset.recoveryAmount === BigInt(0)) continue;
    const price = poolMath.needsPrice(asset) ? view.prices.get(asset.feedId) ?? null : null;
    if (poolMath.needsPrice(asset) && !price) {
      out.push({ mint, skipped: view.priceErrors.get(asset.feedId) ?? "no fresh price" });
      continue;
    }
    const to = poolMath.markRecoveryValue(asset, price, view.numbers.stableDecimals);
    if (to === asset.recoveryValue) {
      out.push({ mint, skipped: "mark unchanged" });
      continue;
    }
    const ref = view.refs.find((r) => r.mint.toBase58() === mint)!;
    const ix = await ctx.program.methods
      .markRecovery()
      .accountsStrict({ pool: ctx.pool, asset: view.assetKeys.get(mint)! })
      .remainingAccounts(v2.recoveryAccounts(ref))
      .instruction();
    const signature = await send(ctx.connection, `mark_recovery ${mint.slice(0, 4)}…`, [ix], payer);
    out.push({ mint, from: asset.recoveryValue, to, signature });
  }
  return out;
}

/** process_epoch once the open epoch has ended (permissionless; the payer pays the Epoch rent if shares are queued). */
export async function processEpochIfDue(
  ctx: PoolCtx,
  view: PoolView,
  payer: Keypair,
): Promise<{ signature: string; epoch: number; queued: bigint } | null> {
  if (view.now < view.numbers.epochEndsAt) return null;
  const epoch = view.numbers.epochId;
  const ix = await ctx.program.methods
    .processEpoch()
    .accountsStrict({
      payer: payer.publicKey,
      pool: ctx.pool,
      seniorMint: view.account.seniorMint,
      seniorEscrow: view.account.seniorEscrow,
      epoch: v2.epochPda(ctx.pool, epoch),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  const signature = await send(ctx.connection, `process epoch ${epoch}`, [ix], payer);
  return { signature, epoch, queued: view.numbers.queuedShares };
}

export function stateTextV2(line: v2.LineNumbersV2): string {
  const s = v2.lineStateLabel(line.state);
  return line.state === "frozen" ? `${s} (${v2.freezeReasonLabel(line.frozenBy)})` : s;
}
