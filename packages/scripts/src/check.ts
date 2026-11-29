/**
 * Read-only devnet check: `pnpm --filter @bollard/scripts check`
 *
 * Prints the pool figures (via poolMath) and every line's state, and verifies that
 * each line's on-chain `last_report_hash` equals sha256 of the Memo carried in the
 * transaction that posted it. Sends nothing. Exits 1 if a hash does not verify.
 *
 * Env: RPC_URL (default devnet), BOLLARD_CONFIG (default packages/sdk/src/config/devnet.json).
 */
import { PublicKey } from "@solana/web3.js";
import {
  MEMO_PROGRAM_ID,
  decodeLabel,
  getReadonlyProgram,
  poolMath,
  reportHashToHex,
  toLineNumbers,
  toPoolNumbers,
  verifyReport,
} from "@bollard/sdk";
import { connect, explorerTx, readConfig, rpcUrl } from "./lib/env";
import { fmtBps, fmtUsdc, poolLines, stateText } from "./lib/keeper";
import { clusterNow, mintSupply, tokenBalance } from "./lib/tx";

async function main(): Promise<number> {
  const cfg = readConfig();
  if (!cfg.pool || !cfg.cashVault || !cfg.seniorMint || !cfg.fenderMint) {
    console.error("No pool in config: run the seed first.");
    return 1;
  }
  const connection = connect();
  const program = getReadonlyProgram(connection);
  const pool = new PublicKey(cfg.pool);
  const now = await clusterNow(connection);
  const [poolAcc, cash, seniorSupply, fenderSupply, lines] = await Promise.all([
    program.account.pool.fetch(pool, "confirmed"),
    tokenBalance(connection, new PublicKey(cfg.cashVault)),
    mintSupply(connection, new PublicKey(cfg.seniorMint)),
    mintSupply(connection, new PublicKey(cfg.fenderMint)),
    poolLines(program, pool),
  ]);
  const snap = poolMath.poolSnapshot(toPoolNumbers(poolAcc), cash, seniorSupply, fenderSupply, now);
  console.log(`Bollard check · ${rpcUrl()} · pool ${pool.toBase58()}`);
  console.log(
    `  value ${fmtUsdc(snap.poolValue)} · Senior ${fmtUsdc(snap.seniorValue)} (NAV ${snap.seniorNav.toFixed(6)}) · ` +
      `Fender ${fmtUsdc(snap.fenderValue)} (NAV ${snap.fenderNav.toFixed(6)}, ${fmtBps(snap.fenderShareBps)} of pool, ` +
      `min ${fmtBps(snap.pool.minFenderBps)}${snap.subordinationOk ? "" : ", BELOW MINIMUM"})`,
  );
  console.log(
    `  cash ${fmtUsdc(cash)} · buffer ${fmtUsdc(snap.bufferRequired)} · principal out ${fmtUsdc(snap.pool.totalPrincipalOut)} · ` +
      `expected loss ${fmtUsdc(snap.pool.expectedLoss)} · utilization ${fmtBps(snap.utilizationBps)}`,
  );
  console.log(
    `  timings: loosen timelock ${snap.pool.loosenTimelock}s · cure window ${snap.pool.cureWindow}s · max attestation age ${snap.pool.maxAttestationAge}s`,
  );

  let bad = 0;
  for (const l of lines) {
    const n = toLineNumbers(l.account);
    const age = poolMath.attestationAge(n, now);
    console.log(
      `\n#${l.account.id} ${decodeLabel(l.account.label)} · ${stateText(n)} · drawn ${fmtUsdc(n.principal)} / SWL ${fmtUsdc(n.limit)} · ` +
        `collateral ${fmtUsdc(n.collateral)} (${fmtBps(poolMath.collateralRatioBps(n))}) · equity ${fmtUsdc(n.lastEquity)} / min ${fmtUsdc(n.minEquity)} · ` +
        `factor ${fmtBps(n.availFactorBps)} · booked loss ${fmtUsdc(n.bookedLoss)} · attested ${age === null ? "never" : `${age}s ago`}` +
        (n.callDeadline ? ` · cure deadline ${new Date(n.callDeadline * 1000).toISOString()}` : ""),
    );
    console.log(`   line ${l.publicKey.toBase58()}`);
    if (age === null) continue;
    // Find the transaction whose memo hashes to last_report_hash.
    const sigs = await connection.getSignaturesForAddress(l.publicKey, { limit: 25 }, "confirmed");
    let found: string | null = null;
    for (const s of sigs) {
      if (s.err) continue;
      const tx = await connection.getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      if (!tx) continue;
      const keys = tx.transaction.message.staticAccountKeys;
      const memo = tx.transaction.message.compiledInstructions.find((ix) => keys[ix.programIdIndex]?.equals(MEMO_PROGRAM_ID));
      if (memo && verifyReport(Buffer.from(memo.data).toString("utf8"), l.account.lastReportHash)) {
        found = s.signature;
        break;
      }
    }
    if (found) console.log(`   report ${reportHashToHex(l.account.lastReportHash)} verified in ${explorerTx(found)}`);
    else {
      bad++;
      console.log(`   report ${reportHashToHex(l.account.lastReportHash)} NOT FOUND in the last 25 transactions`);
    }
  }
  return bad ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`Check failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
