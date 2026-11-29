/**
 * Share-token metadata: `pnpm --filter @bollard/scripts metadata [--dry-run] [--skip-uri-check]`
 *
 * Calls `set_share_metadata` for both share mints, so wallets and explorers show
 * a name, symbol and logo instead of an unknown token. The program creates the
 * Metaplex metadata account on the first call (pool PDA signs as mint authority,
 * the pool authority becomes update authority) and updates it on later calls.
 * Mints whose metadata already matches are skipped.
 *
 * Before sending it fetches each URI and checks that the JSON is live and names
 * the same token; `--skip-uri-check` turns that off. `--dry-run` simulates the
 * transactions and sends nothing.
 *
 * Signs with the deployer / pool authority (~/.config/solana/id.json, or DEPLOYER_KEYPAIR).
 * Env: RPC_URL (default devnet), BOLLARD_CONFIG (default packages/sdk/src/config/devnet.json).
 */
import { PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY, SystemProgram, Transaction } from "@solana/web3.js";
import {
  TOKEN_METADATA_PROGRAM_ID,
  TRANCHE,
  errorName,
  getReadonlyProgram,
  shareMetadataPda,
  type Tranche,
} from "@bollard/sdk";
import { connect, loadDeployer, readConfig, rpcUrl, short } from "./lib/env";
import { printSentSummary, send } from "./lib/tx";

interface ShareToken {
  tranche: Tranche;
  label: string;
  mint: PublicKey;
  name: string;
  symbol: string;
  uri: string;
}

/** Name, symbol and URI as Token Metadata stores them (NUL padding trimmed), or null if absent. */
function decodeMetadata(data: Buffer): { updateAuthority: PublicKey; name: string; symbol: string; uri: string } | null {
  if (data.length < 65 || data[0] !== 4) return null; // Key::MetadataV1
  let at = 65;
  const next = () => {
    const len = data.readUInt32LE(at);
    const s = data.subarray(at + 4, at + 4 + len).toString("utf8").replace(/\0+$/, "");
    at += 4 + len;
    return s;
  };
  const updateAuthority = new PublicKey(data.subarray(1, 33));
  return { updateAuthority, name: next(), symbol: next(), uri: next() };
}

async function checkUri(t: ShareToken): Promise<string | null> {
  try {
    const res = await fetch(t.uri, { redirect: "follow" });
    if (!res.ok) return `HTTP ${res.status}`;
    const json = (await res.json()) as { name?: unknown; symbol?: unknown };
    if (json.name !== t.name || json.symbol !== t.symbol) {
      return `JSON names ${JSON.stringify(json.name)} / ${JSON.stringify(json.symbol)}, expected ${t.name} / ${t.symbol}`;
    }
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function main(): Promise<number> {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const skipUriCheck = args.has("--skip-uri-check");

  const cfg = readConfig();
  if (!cfg.pool || !cfg.seniorMint || !cfg.fenderMint) {
    console.error("No pool in config: run the seed first.");
    return 1;
  }
  const connection = connect();
  const program = getReadonlyProgram(connection);
  const { keypair: authority, file } = loadDeployer();
  const pool = new PublicKey(cfg.pool);
  const poolAcc = await program.account.pool.fetch(pool, "confirmed");
  if (!poolAcc.authority.equals(authority.publicKey)) {
    console.error(`Key from ${file} (${authority.publicKey.toBase58()}) is not the pool authority (${poolAcc.authority.toBase58()}).`);
    return 1;
  }

  const tokens: ShareToken[] = [
    {
      tranche: TRANCHE.SENIOR,
      label: "Senior",
      mint: poolAcc.seniorMint,
      name: "Bollard Senior USDC",
      symbol: "blUSDC",
      uri: "https://bollard.credit/tokens/blusdc.json",
    },
    {
      tranche: TRANCHE.FENDER,
      label: "Fender",
      mint: poolAcc.fenderMint,
      name: "Bollard Fender USDC",
      symbol: "bfUSDC",
      uri: "https://bollard.credit/tokens/bfusdc.json",
    },
  ];
  console.log(`Bollard share metadata · ${rpcUrl()} · pool ${pool.toBase58()}${dryRun ? " · dry run" : ""}`);

  if (!skipUriCheck) {
    const problems = (await Promise.all(tokens.map(async (t) => [t, await checkUri(t)] as const))).filter(([, p]) => p);
    for (const [t, p] of problems) console.error(`  ${t.label}: ${t.uri} is not ready (${p})`);
    if (problems.length) {
      console.error("Publish the token JSON first, or pass --skip-uri-check.");
      return 1;
    }
  }

  let failed = 0;
  for (const t of tokens) {
    const metadata = shareMetadataPda(t.mint);
    const info = await connection.getAccountInfo(metadata, "confirmed");
    const current = info?.owner.equals(TOKEN_METADATA_PROGRAM_ID) ? decodeMetadata(info.data) : null;
    if (current && current.name === t.name && current.symbol === t.symbol && current.uri === t.uri) {
      console.log(`  ${t.label.padEnd(7)} ${short(t.mint.toBase58())} already set (${t.symbol}, ${t.uri})`);
      continue;
    }
    const ix = await program.methods
      .setShareMetadata(t.tranche, t.name, t.symbol, t.uri)
      .accountsStrict({
        authority: authority.publicKey,
        pool,
        shareMint: t.mint,
        metadata,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    const what = `${current ? "update" : "create"} ${t.label} metadata (${t.symbol})`;
    if (dryRun) {
      const tx = new Transaction().add(ix);
      tx.feePayer = authority.publicKey;
      tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
      const sim = await connection.simulateTransaction(tx);
      const err = sim.value.err;
      const custom = /"Custom":(\d+)/.exec(JSON.stringify(err ?? ""));
      console.log(
        `  ${t.label.padEnd(7)} ${what}: ${err ? `FAILS ${custom ? errorName(Number(custom[1])) ?? custom[1] : JSON.stringify(err)}` : "simulates OK"}` +
          ` · ${sim.value.unitsConsumed ?? "?"} CU`,
      );
      if (err) {
        failed++;
        for (const l of sim.value.logs ?? []) console.log(`      ${l}`);
      }
      continue;
    }
    try {
      await send(connection, what, [ix], authority);
    } catch (e) {
      failed++;
      console.error(`  ${t.label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!dryRun) printSentSummary();
  return failed ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`Metadata failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
