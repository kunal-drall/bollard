/**
 * Harbormaster tick for bollard_v2 pools: `pnpm v2:tick` (root) or `pnpm --filter @bollard/scripts v2:tick`
 *
 * For every pool in packages/sdk/src/config/devnet-v2.json:
 * 1. process_epoch once the open Senior redemption epoch has ended (permissionless);
 * 2. mark_recovery for each asset holding seized collateral whose mark would move;
 * 3. for desks whose policy (`desks[].attest`) says attest: value the collateral from Pyth,
 *    measure equity (draw-wallet stable + collateral at market value), and send
 *    Memo(report JSON) + post_attestation(sha256) + the tightening the rules call for:
 *    equity below covenant -> margin call; ratio within 10% of the call ratio -> cut factor
 *    to 75%. A desk whose collateral cannot be valued (stale or missing price) is not attested;
 * 4. crank every open line with its valuation accounts: stale attestation -> freeze (the
 *    stale-data rule), cured, below call -> margin call, past the cure window -> delinquent,
 *    booked loss re-marked. Without a fresh price only the stale-data freeze runs.
 * Prints one line per credit line. Exits 0 without sending anything when the config has no
 * pools yet (bollard_v2 not set up), and 1 if any transaction failed.
 *
 * Env: HARBORMASTER_SECRET (base58; falls back to keys/harbormaster.json, the same key as v1),
 *      RPC_URL (default devnet), BOLLARD_V2_CONFIG.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { v2 } from "@bollard/sdk";
import { KEYS_DIR, connect, keypairFromSecret, loadKeypairFile, rpcUrl, short, sleep } from "../lib/env";
import { clusterNow, describeError } from "../lib/tx";
import { CONFIG_V2_PATH, readConfigV2 } from "./lib/env";
import {
  attestLineV2,
  canValue,
  crankLinesV2,
  fmtBps,
  fmtStable,
  loadPoolView,
  markRecoveries,
  poolLinesV2,
  processEpochIfDue,
  stateTextV2,
  type AttestResultV2,
  type PoolCtx,
} from "./lib/keeper";

const { poolMath } = v2;
const LOW_BALANCE_LAMPORTS = 0.01 * LAMPORTS_PER_SOL;

function loadKeeper(): { keypair: Keypair; source: string } {
  const env = process.env.HARBORMASTER_SECRET?.trim();
  if (env) return { keypair: keypairFromSecret(env), source: "HARBORMASTER_SECRET" };
  const file = path.join(KEYS_DIR, "harbormaster.json");
  if (existsSync(file)) return { keypair: loadKeypairFile(file), source: file };
  throw new Error("No keeper key: set HARBORMASTER_SECRET (base58) or create keys/harbormaster.json");
}

function ageText(line: v2.LineNumbersV2, now: number): string {
  const age = poolMath.attestationAge(line, now);
  if (age === null) return "never attested";
  return age < 120 ? `${age}s ago` : `${Math.floor(age / 60)}m ago`;
}

async function main(): Promise<number> {
  const cfg = readConfigV2();
  if (!cfg.pools.length) {
    console.log(`Harbormaster v2 tick: no v2 pools in ${path.basename(CONFIG_V2_PATH)} yet (bollard_v2 not set up); nothing to do.`);
    return 0;
  }
  const connection = connect();
  const program = v2.getReadonlyProgramV2(connection);
  const programInfo = await connection.getAccountInfo(v2.PROGRAM_ID_V2, "confirmed");
  if (!programInfo?.executable) {
    console.error(`bollard_v2 ${v2.PROGRAM_ID_V2.toBase58()} is not deployed on ${rpcUrl()}, but the config lists pools.`);
    return 1;
  }
  const { keypair: keeper, source } = loadKeeper();
  const balance = await connection.getBalance(keeper.publicKey, "confirmed");
  console.log(
    `Harbormaster v2 tick · ${rpcUrl()} · ${cfg.pools.length} pool(s) · keeper ${short(keeper.publicKey.toBase58())} · ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL`,
  );
  if (balance < LOW_BALANCE_LAMPORTS) console.warn(`  !!  keeper balance is low; top it up to keep attesting`);

  const priceAccounts = new Map(Object.values(cfg.oracle.feeds).map((f) => [f.feedId, new PublicKey(f.account)]));
  let failures = 0;
  const summaries: string[] = [];

  for (const poolCfg of cfg.pools) {
    const ctx: PoolCtx = { connection, program, pool: new PublicKey(poolCfg.pool), priceAccounts };
    let view;
    try {
      view = await loadPoolView(ctx);
    } catch (e) {
      failures++;
      summaries.push(`${poolCfg.label}: could not read the pool (${describeError(e)})`);
      continue;
    }
    const isKeeper = view.account.harbormaster.equals(keeper.publicKey);
    const priceNote = [...view.prices.entries()]
      .map(([feed, p]) => `${feed.slice(0, 6)}… ${v2.priceToNumber(p).toFixed(4)} (${view!.now - p.publishTime}s old)`)
      .concat([...view.priceErrors.entries()].map(([feed, err]) => `${feed.slice(0, 6)}… ${err}`))
      .join(", ");
    summaries.push(`\n${poolCfg.label} ${short(poolCfg.pool)} · prices ${priceNote || "none needed"}`);
    if (!isKeeper) {
      failures++;
      summaries.push(
        `  key from ${source} is not this pool's Harbormaster (${view.account.harbormaster.toBase58()}): permissionless steps only`,
      );
    }

    // 1. Senior redemption epoch.
    try {
      const e = await processEpochIfDue(ctx, view, keeper);
      if (e) summaries.push(`  processed epoch ${e.epoch} (${fmtStable(e.queued)} Senior shares queued) ${short(e.signature)}`);
    } catch (err) {
      failures++;
      summaries.push(`  process_epoch FAILED: ${describeError(err)}`);
    }

    // 2. Seized collateral marks.
    try {
      for (const m of await markRecoveries(ctx, await loadPoolView(ctx), keeper)) {
        summaries.push(
          "skipped" in m
            ? `  recovery ${short(m.mint)}: ${m.skipped}`
            : `  recovery ${short(m.mint)} marked ${fmtStable(m.from)} -> ${fmtStable(m.to)} ${short(m.signature)}`,
        );
      }
    } catch (err) {
      failures++;
      summaries.push(`  mark_recovery FAILED: ${describeError(err)}`);
    }

    // 3. Attest first, so a late run never lets the crank freeze an attested desk for stale data.
    const lines = await poolLinesV2(program, ctx.pool);
    const policy = new Map(poolCfg.desks.map((d) => [d.line, d]));
    const before = new Map(lines.map((l) => [l.publicKey.toBase58(), v2.toLineNumbersV2(l.account)]));
    const open = lines.filter((l) => !v2.isClosedOut(l.account.state));
    const attested = new Map<string, AttestResultV2 | Error>();
    const skipped = new Map<string, string>();
    if (isKeeper) {
      view = await loadPoolView(ctx);
      if (view.priceErrors.size) {
        // The devnet push feed updates about every 30 s; give it one more chance before skipping.
        await sleep(20_000);
        view = await loadPoolView(ctx);
      }
      for (const l of open) {
        const desk = policy.get(l.publicKey.toBase58());
        if (!desk?.attest) continue;
        if (!canValue(view, v2.toLineNumbersV2(l.account))) {
          // Stale or missing oracle data: no attestation. If it lasts, the crank's stale-data
          // freeze takes the line out of use once its last attestation ages out.
          skipped.set(l.publicKey.toBase58(), `not attested: collateral cannot be valued (${[...view.priceErrors.values()].join(", ")})`);
          continue;
        }
        try {
          attested.set(l.publicKey.toBase58(), await attestLineV2(ctx, view, keeper, l.publicKey));
        } catch (err) {
          failures++;
          attested.set(l.publicKey.toBase58(), err instanceof Error ? err : new Error(String(err)));
        }
      }
    }

    // 4. Crank every open line with its valuation accounts.
    view = await loadPoolView(ctx);
    const fresh = await program.account.line.fetchMultiple(open.map((l) => l.publicKey), "confirmed");
    const crank = open.length
      ? await crankLinesV2(
          ctx,
          view,
          keeper,
          open.map((l, i) => ({ publicKey: l.publicKey, account: fresh[i] ?? l.account })),
        )
      : new Map();

    // Report.
    const now = await clusterNow(connection);
    const finals = await program.account.line.fetchMultiple(lines.map((l) => l.publicKey), "confirmed");
    lines.forEach((l, i) => {
      const key = l.publicKey.toBase58();
      const prev = before.get(key)!;
      const cur = finals[i] ? v2.toLineNumbersV2(finals[i]!) : prev;
      const label = `${v2.decodeLabel(l.account.label) || "line"} #${l.account.id}`;
      if (v2.isClosedOut(prev.state)) {
        summaries.push(`  ${label} · ${stateTextV2(prev)} · closed out, skipped`);
        return;
      }
      const c = crank.get(key);
      if (c instanceof Error) failures++;
      const crankNote =
        c instanceof Error ? `crank FAILED (${describeError(c)})` : c ? `cranked${c.valued ? "" : " (no valuation)"} ${short(c.signature)}` : "not cranked";
      const { line } = poolMath.accrueBoth(cur, view!.numbers, now);
      const val = poolMath.tryValueLine(line, view!.assets, view!.prices, view!.numbers.stableDecimals);
      const ratio = val ? poolMath.collateralRatioBps(val.value, poolMath.debt(line)) : null;
      const head = `  ${label} · ${stateTextV2(prev)} -> ${stateTextV2(cur)} · ratio ${fmtBps(ratio)} (min ${fmtBps(cur.minCollateralBps)}, call ${fmtBps(cur.callCollateralBps)}) · factor ${fmtBps(cur.availFactorBps)}`;
      const a = attested.get(key);
      const desk = policy.get(key);
      if (a === undefined) {
        const why =
          skipped.get(key) ??
          (desk ? (desk.attest ? "not attested (not the keeper)" : `not attested: ${desk.reason ?? "attest disabled"}`) : "no desk policy: crank only");
        summaries.push([head, why, `attested ${ageText(cur, now)}`, crankNote].join(" · "));
      } else if (a instanceof Error) {
        summaries.push([head, `attest FAILED: ${describeError(a)}`, crankNote].join(" · "));
      } else {
        summaries.push(
          [
            head,
            `equity ${fmtStable(a.equity)} / min ${fmtStable(cur.minEquity)}`,
            `actions ${a.actions.length ? a.actions.join(",") : "none"}`,
            `attested ${short(a.signature)} (report ${a.memo.length} bytes)`,
            crankNote,
          ].join(" · "),
        );
      }
    });
    if (!lines.length) summaries.push("  no lines");
  }

  for (const s of summaries) console.log(s);
  return failures ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`Harbormaster v2 tick failed: ${describeError(err)}`);
    process.exit(1);
  },
);
