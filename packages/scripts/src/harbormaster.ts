/**
 * Harbormaster tick: `pnpm --filter @bollard/scripts tick`
 *
 * 1. For lines whose desk policy (devnet.json `desks[].attest`) says attest: measure
 *    v0 equity, send Memo(report JSON) + post_attestation(sha256) and apply the
 *    tightening rules in the same transaction.
 * 2. Crank every open line in the pool (stale data -> freeze, below call ratio ->
 *    margin call, past cure deadline -> delinquent).
 * Prints one line per credit line. Exits 1 if any transaction failed.
 *
 * Env: HARBORMASTER_SECRET (base58 secret key; falls back to keys/harbormaster.json),
 *      RPC_URL (default https://api.devnet.solana.com).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import {
  decodeLabel,
  getReadonlyProgram,
  isClosedOut,
  poolMath,
  toLineNumbers,
  type LineNumbers,
} from "@bollard/sdk";
import { KEYS_DIR, connect, keypairFromSecret, loadKeypairFile, readConfig, rpcUrl, short } from "./lib/env";
import { attestLine, crankLines, fmtBps, fmtUsdc, poolLines, stateText, type AttestResult, type LineCtx } from "./lib/keeper";
import { clusterNow, describeError } from "./lib/tx";

const LOW_BALANCE_LAMPORTS = 0.005 * LAMPORTS_PER_SOL;

function loadKeeper(): { keypair: Keypair; source: string } {
  const env = process.env.HARBORMASTER_SECRET?.trim();
  if (env) return { keypair: keypairFromSecret(env), source: "HARBORMASTER_SECRET" };
  const file = path.join(KEYS_DIR, "harbormaster.json");
  if (existsSync(file)) return { keypair: loadKeypairFile(file), source: file };
  throw new Error("No keeper key: set HARBORMASTER_SECRET (base58) or run the seed to create keys/harbormaster.json");
}

function ageText(line: LineNumbers, now: number): string {
  const age = poolMath.attestationAge(line, now);
  if (age === null) return "never attested";
  return age < 120 ? `${age}s ago` : `${Math.floor(age / 60)}m ago`;
}

async function main(): Promise<number> {
  const cfg = readConfig();
  if (!cfg.pool || !cfg.usdcMint) {
    console.error(`No pool in config: run the seed first (pnpm --filter @bollard/scripts seed).`);
    return 1;
  }
  const connection = connect();
  const program = getReadonlyProgram(connection);
  const { keypair: keeper, source } = loadKeeper();
  const pool = new PublicKey(cfg.pool);
  const ctx: LineCtx = { connection, program, pool, usdcMint: new PublicKey(cfg.usdcMint) };

  const poolAcc = await program.account.pool.fetch(pool, "confirmed");
  if (!poolAcc.harbormaster.equals(keeper.publicKey)) {
    console.error(
      `Key from ${source} (${keeper.publicKey.toBase58()}) is not the pool's Harbormaster (${poolAcc.harbormaster.toBase58()}).`,
    );
    return 1;
  }
  const balance = await connection.getBalance(keeper.publicKey, "confirmed");
  console.log(
    `Harbormaster tick · ${rpcUrl()} · pool ${short(pool.toBase58())} · keeper ${short(keeper.publicKey.toBase58())} · ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL`,
  );
  if (balance < LOW_BALANCE_LAMPORTS) console.warn(`  !!  keeper balance is low; top it up to keep attesting`);

  const lines = await poolLines(program, pool);
  const policy = new Map(cfg.desks.map((d) => [d.line, d]));
  const before = new Map(lines.map((l) => [l.publicKey.toBase58(), toLineNumbers(l.account)]));
  const open = lines.filter((l) => !isClosedOut(l.account.state));

  // 1. Attest first, so a late run never lets the crank freeze an attested desk for stale data.
  let failures = 0;
  const attested = new Map<string, AttestResult | Error>();
  for (const l of open) {
    const desk = policy.get(l.publicKey.toBase58());
    if (!desk?.attest) continue;
    try {
      attested.set(l.publicKey.toBase58(), await attestLine(ctx, keeper, l.publicKey));
    } catch (err) {
      failures++;
      attested.set(l.publicKey.toBase58(), err instanceof Error ? err : new Error(String(err)));
    }
  }

  // 2. Crank every open line (permissionless; the keeper pays the fee).
  const crank = open.length
    ? await crankLines(ctx, keeper, open.map((l) => l.publicKey))
    : new Map<string, string | Error>();

  // 3. Report final state per line.
  const now = await clusterNow(connection);
  const finals = await program.account.line.fetchMultiple(lines.map((l) => l.publicKey), "confirmed");
  const summaries: string[] = [];
  lines.forEach((l, i) => {
    const key = l.publicKey.toBase58();
    const prev = before.get(key)!;
    const finalAcc = finals[i];
    const cur = finalAcc ? toLineNumbers(finalAcc) : prev;
    const label = `${decodeLabel(l.account.label) || "line"} #${l.account.id}`;
    const desk = policy.get(key);
    if (isClosedOut(prev.state)) {
      summaries.push(`${label} · ${stateText(prev)} · closed out, skipped`);
      return;
    }
    const crankRes = crank.get(key);
    if (crankRes instanceof Error) failures++;
    const crankNote =
      crankRes instanceof Error ? `crank FAILED (${describeError(crankRes)})` : crankRes ? `cranked ${short(crankRes)}` : "not cranked";
    const head = `${label} · ${stateText(prev)} -> ${stateText(cur)}`;
    const a = attested.get(key);
    if (a === undefined) {
      const why = desk ? `not attested: ${desk.reason ?? "attest disabled"}` : "no desk policy: crank only";
      summaries.push([head, why, `attested ${ageText(cur, now)}`, crankNote].join(" · "));
    } else if (a instanceof Error) {
      summaries.push([head, `attest FAILED: ${describeError(a)}`, crankNote].join(" · "));
    } else {
      const e = a.evaluation;
      summaries.push(
        [
          head,
          `equity ${fmtUsdc(e.equity)} / min ${fmtUsdc(cur.minEquity)}`,
          `ratio ${fmtBps(e.ratioBps)} (min ${fmtBps(cur.minCollateralBps)}, call ${fmtBps(cur.callCollateralBps)})`,
          `factor ${fmtBps(cur.availFactorBps)}`,
          `actions ${e.actions.length ? e.actions.join(",") : "none"}`,
          `attested ${short(a.signature)} (report ${a.memo.length} bytes)`,
          crankNote,
        ].join(" · "),
      );
    }
  });

  console.log("");
  for (const s of summaries) console.log(s);
  if (!lines.length) console.log("No lines in the pool.");
  return failures ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`Harbormaster tick failed: ${describeError(err)}`);
    process.exit(1);
  },
);
