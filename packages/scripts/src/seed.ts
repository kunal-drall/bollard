/**
 * Devnet seed: `pnpm --filter @bollard/scripts seed`   (add `-- --wait-stale` to wait for Birch's freeze)
 *
 * Idempotent: every step checks chain state first, so re-running continues
 * where a previous run stopped and changes nothing once the demo is in place.
 *
 * Not idempotent, on purpose: `-- --fender-topup <whole USDC>` deposits that much more
 * Fender from the demo Fender lender every time it is passed. Fender starts at exactly
 * 20% of the pool, so Senior deposits fail (SubordinationBreached) until Fender grows.
 *
 * Builds the demo: a 6-decimal test USDC mint, the pool with demo timings,
 * Fender 200,000 then Senior 800,000 deposits, and three fictional devnet demo
 * desks (Alder healthy and drawn; Birch drawn, then frozen for stale data because
 * Harbormaster does not attest it; Cedar margin-called after its attested equity
 * falls below its covenant). Writes packages/sdk/src/config/devnet.json.
 *
 * Authority: the deployer key ~/.config/solana/id.json (or DEPLOYER_KEYPAIR). It pays all
 * seed fees and rent. The test USDC mint authority is a separate key, keys/faucet.json,
 * so the web faucet (FAUCET_SECRET) never holds the deployer / Risk Council key.
 * Demo keys: keys/*.json (gitignored, mode 600; secrets are never printed).
 * Env: RPC_URL (default devnet). For local dry runs only: BOLLARD_KEYS_DIR, BOLLARD_CONFIG,
 *      SEED_LOOSEN_TIMELOCK, SEED_MAX_ATTESTATION_AGE, SEED_CURE_WINDOW (seconds).
 */
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createBurnInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  getMinimumBalanceForRentExemptMint,
  unpackMint,
} from "@solana/spl-token";
import {
  PROGRAM_ID,
  TRANCHE,
  USDC_DECIMALS,
  USDC_UNIT,
  collateralVaultPda,
  decodeLabel,
  encodeLabel,
  getReadonlyProgram,
  linePda,
  poolAddresses,
  poolMath,
  toBN,
  toLineNumbers,
  toPoolNumbers,
  type DevnetConfigJson,
  type LineNumbers,
} from "@bollard/sdk";
import {
  CONFIG_PATH,
  DEFAULT_RPC,
  KEYS_DIR,
  connect,
  loadDeployer,
  loadOrCreateKeypair,
  readConfig,
  rpcUrl,
  sleep,
  writeConfig,
} from "./lib/env";
import { attestLine, crankLines, fmtBps, fmtUsdc, measureEquity, poolLines, stateText, type LineCtx } from "./lib/keeper";
import { clusterNow, describeError, mintSupply, printSentSummary, send, tokenBalance } from "./lib/tx";

const usdc = (whole: number) => BigInt(whole) * BigInt(USDC_UNIT);
const sol = (n: number) => Math.round(n * LAMPORTS_PER_SOL);
const envInt = (name: string, fallback: number) => {
  const v = process.env[name]?.trim();
  return v ? Number.parseInt(v, 10) : fallback;
};

// --- Demo parameters ---------------------------------------------------------

const POOL_PARAMS = {
  seniorTargetBps: 700,
  protocolFeeBps: 1100,
  bufferBps: 1500,
  minFenderBps: 2000,
  maxAttestationAge: envInt("SEED_MAX_ATTESTATION_AGE", 1800),
  loosenTimelock: envInt("SEED_LOOSEN_TIMELOCK", 120),
  cureWindow: envInt("SEED_CURE_WINDOW", 600),
};
const FENDER_DEPOSIT = usdc(200_000);
const SENIOR_DEPOSIT = usdc(800_000);
const MATURITY_SECONDS = 180 * 86_400;

interface DeskPlan {
  key: string;
  label: string;
  limit: bigint;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  /** Covenant: attested equity must stay at or above this. */
  minEquity: bigint;
  collateral: bigint;
  /** USDC the desk's draw wallet holds before it draws (counts toward v0 equity). */
  walletBase: bigint;
  draw: bigint;
  attest: boolean;
  reason: string | null;
  /** Cedar only: draw-wallet balance after its simulated trading loss (test USDC burned). */
  walletAfterLoss?: bigint;
}

// Fictional devnet demo desks. Equity = draw-wallet USDC + collateral.
const DESKS: DeskPlan[] = [
  {
    key: "desk-alder",
    label: "Desk Alder",
    limit: usdc(250_000),
    rateBps: 1100,
    minCollateralBps: 3500,
    callCollateralBps: 3000,
    minEquity: usdc(400_000),
    collateral: usdc(60_000), // 40% of the 150,000 draw
    walletBase: usdc(400_000), // equity 460,000 before the draw, 610,000 after
    draw: usdc(150_000),
    attest: true,
    reason: null,
  },
  {
    key: "desk-birch",
    label: "Desk Birch",
    limit: usdc(150_000),
    rateBps: 1200,
    minCollateralBps: 3500,
    callCollateralBps: 3000,
    minEquity: usdc(200_000),
    collateral: usdc(32_000), // 40% of the 80,000 draw
    walletBase: usdc(250_000),
    draw: usdc(80_000),
    attest: false,
    reason: "read-only data key revoked (demo)",
  },
  {
    key: "desk-cedar",
    label: "Desk Cedar",
    limit: usdc(120_000),
    rateBps: 1250,
    minCollateralBps: 3500,
    callCollateralBps: 3000,
    minEquity: usdc(150_000),
    collateral: usdc(35_000), // exactly 35% of the 100,000 draw
    walletBase: usdc(150_000), // equity 185,000 before the draw
    draw: usdc(100_000),
    attest: true,
    reason: null,
    walletAfterLoss: usdc(90_000), // equity 125,000 < 150,000 covenant -> margin call
  },
];

// SOL each demo wallet is topped up to (lamports). The deployer pays every seed
// fee and all rent, so these only cover the wallets' own later use.
const SOL_TARGETS: Record<string, number> = {
  harbormaster: sol(0.03), // ~2,160,000 lamports/day at one tick every 10 minutes
  faucet: sol(0.05), // web faucet fees + ATA rent: ~0.00204 SOL per new wallet
  guardian: sol(0.002),
  "lender-fender": sol(0.003),
  "lender-senior": sol(0.003),
  "desk-alder": sol(0.003),
  "desk-birch": sol(0.003),
  "desk-cedar": sol(0.003),
};
/** Refuse to start a fresh seed below this deployer balance (estimated spend is ~0.14 SOL). */
const MIN_FRESH_SEED_LAMPORTS = sol(0.145);

// --- Helpers -------------------------------------------------------------------

const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, false);

function step(title: string) {
  console.log(`\n== ${title}`);
}

async function main(): Promise<number> {
  const waitStale = process.argv.includes("--wait-stale");
  const topupArg = process.argv.indexOf("--fender-topup");
  const fenderTopup = topupArg >= 0 ? usdc(Number.parseInt(process.argv[topupArg + 1] ?? "", 10)) : BigInt(0);
  if (topupArg >= 0 && !(fenderTopup > BigInt(0))) throw new Error("--fender-topup needs a positive whole USDC amount");
  const connection = connect();
  const { keypair: deployer, file: deployerFile } = loadDeployer();
  const program = getReadonlyProgram(connection);

  console.log(`Bollard seed · ${rpcUrl()}`);
  console.log(`  program   ${PROGRAM_ID.toBase58()}`);
  console.log(`  authority ${deployer.publicKey.toBase58()} (${deployerFile})`);
  console.log(`  keys      ${KEYS_DIR}`);
  console.log(`  config    ${CONFIG_PATH}`);

  const programInfo = await connection.getAccountInfo(PROGRAM_ID, "confirmed");
  if (!programInfo?.executable) {
    console.error(
      `\nProgram ${PROGRAM_ID.toBase58()} is not deployed on this cluster. Deploy it first:\n` +
        `  source tools/env.sh && solana program deploy target/deploy/bollard.so --program-id target/deploy/bollard-keypair.json ` +
        `--max-len 388121 --keypair ~/.config/solana/id.json --url devnet`,
    );
    return 1;
  }
  const startLamports = await connection.getBalance(deployer.publicKey, "confirmed");
  console.log(`  balance   ${(startLamports / LAMPORTS_PER_SOL).toFixed(6)} SOL`);

  // 1. Keys ---------------------------------------------------------------------
  step("Demo keys");
  const names = [
    "harbormaster",
    "guardian",
    "faucet",
    "lender-fender",
    "lender-senior",
    ...DESKS.map((d) => d.key),
    "usdc-mint",
  ];
  const k: Record<string, Keypair> = {};
  for (const name of names) {
    const { keypair, created } = loadOrCreateKeypair(name);
    k[name] = keypair;
    console.log(`  ${created ? "new " : "have"} ${name.padEnd(14)} ${keypair.publicKey.toBase58()}`);
  }
  const harbormaster = k.harbormaster!;
  const guardian = k.guardian!;
  const lenderFender = k["lender-fender"]!;
  const lenderSenior = k["lender-senior"]!;
  const faucet = k.faucet!;
  const usdcMint = k["usdc-mint"]!.publicKey;
  const addrs = poolAddresses(usdcMint);
  const pool = addrs.pool;
  const ctx: LineCtx = { connection, program, pool, usdcMint };

  const poolExisting = await program.account.pool.fetchNullable(pool, "confirmed");
  if (!poolExisting && startLamports < MIN_FRESH_SEED_LAMPORTS) {
    console.error(
      `\nDeployer has ${(startLamports / LAMPORTS_PER_SOL).toFixed(4)} SOL; a fresh seed needs about ` +
        `${(MIN_FRESH_SEED_LAMPORTS / LAMPORTS_PER_SOL).toFixed(2)} SOL. Fund ${deployer.publicKey.toBase58()} first.`,
    );
    return 1;
  }

  // 2. Test USDC mint -------------------------------------------------------------
  step("Test USDC mint");
  const mintInfo = await connection.getAccountInfo(usdcMint, "confirmed");
  if (!mintInfo) {
    const lamports = await getMinimumBalanceForRentExemptMint(connection);
    await send(
      connection,
      "create test USDC mint (6 decimals)",
      [
        SystemProgram.createAccount({
          fromPubkey: deployer.publicKey,
          newAccountPubkey: usdcMint,
          space: MINT_SIZE,
          lamports,
          programId: TOKEN_PROGRAM_ID,
        }),
        createInitializeMint2Instruction(usdcMint, USDC_DECIMALS, faucet.publicKey, null),
      ],
      deployer,
      [k["usdc-mint"]!],
    );
  } else {
    const mint = unpackMint(usdcMint, mintInfo, TOKEN_PROGRAM_ID);
    if (mint.decimals !== USDC_DECIMALS || !mint.mintAuthority?.equals(faucet.publicKey)) {
      throw new Error(`Mint ${usdcMint.toBase58()} exists but is not a 6-decimal mint with keys/faucet.json as authority`);
    }
    console.log(`  have test USDC mint ${usdcMint.toBase58()}`);
  }
  const mintIx = (owner: PublicKey, amount: bigint) =>
    createMintToInstruction(usdcMint, ata(usdcMint, owner), faucet.publicKey, amount);

  // 3. SOL for demo wallets -------------------------------------------------------
  step("SOL for demo wallets");
  const fund: TransactionInstruction[] = [];
  for (const [name, target] of Object.entries(SOL_TARGETS)) {
    const bal = await connection.getBalance(k[name]!.publicKey, "confirmed");
    if (bal < target / 2) {
      fund.push(SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: k[name]!.publicKey, lamports: target - bal }));
      console.log(`  fund ${name.padEnd(14)} ${((target - bal) / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
    }
  }
  if (fund.length) await send(connection, `fund ${fund.length} demo wallet(s) with SOL`, fund, deployer);
  else console.log("  all demo wallets funded");

  // 4. Pool -------------------------------------------------------------------------
  step("Pool");
  if (!poolExisting) {
    const ix = await program.methods
      .initializePool({
        guardian: guardian.publicKey,
        harbormaster: harbormaster.publicKey,
        seniorTargetBps: POOL_PARAMS.seniorTargetBps,
        protocolFeeBps: POOL_PARAMS.protocolFeeBps,
        bufferBps: POOL_PARAMS.bufferBps,
        minFenderBps: POOL_PARAMS.minFenderBps,
        maxAttestationAge: toBN(POOL_PARAMS.maxAttestationAge),
        loosenTimelock: toBN(POOL_PARAMS.loosenTimelock),
        cureWindow: toBN(POOL_PARAMS.cureWindow),
      })
      .accountsStrict({
        authority: deployer.publicKey,
        usdcMint,
        pool,
        cashVault: addrs.cashVault,
        seniorMint: addrs.seniorMint,
        fenderMint: addrs.fenderMint,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    await send(connection, "initialize pool", [ix], deployer);
  } else {
    const ok =
      poolExisting.authority.equals(deployer.publicKey) &&
      poolExisting.harbormaster.equals(harbormaster.publicKey) &&
      poolExisting.guardian.equals(guardian.publicKey);
    if (!ok) throw new Error(`Pool ${pool.toBase58()} exists with a different authority, Harbormaster or guardian`);
    console.log(
      `  have pool ${pool.toBase58()} (timelock ${poolExisting.loosenTimelock}s, cure ${poolExisting.cureWindow}s, max attestation age ${poolExisting.maxAttestationAge}s)`,
    );
  }

  // 5. Token accounts ---------------------------------------------------------------
  step("Token accounts");
  const wanted: Array<[string, PublicKey, PublicKey]> = [
    ["lender-fender USDC", lenderFender.publicKey, usdcMint],
    ["lender-senior USDC", lenderSenior.publicKey, usdcMint],
    ["lender-fender bfUSDC", lenderFender.publicKey, addrs.fenderMint],
    ["lender-senior blUSDC", lenderSenior.publicKey, addrs.seniorMint],
    ...DESKS.map((d): [string, PublicKey, PublicKey] => [`${d.key} USDC`, k[d.key]!.publicKey, usdcMint]),
  ];
  const infos = await connection.getMultipleAccountsInfo(wanted.map(([, o, m]) => ata(m, o)), "confirmed");
  const missing = wanted.filter((_, i) => !infos[i]);
  for (let i = 0; i < missing.length; i += 4) {
    const chunk = missing.slice(i, i + 4);
    await send(
      connection,
      `create ${chunk.length} token account(s)`,
      chunk.map(([, owner, mint]) =>
        createAssociatedTokenAccountIdempotentInstruction(
          deployer.publicKey,
          ata(mint, owner),
          owner,
          mint,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID,
        ),
      ),
      deployer,
    );
  }
  if (!missing.length) console.log("  all token accounts exist");

  // 6. Deposits: Fender first, then Senior -----------------------------------------
  step("Deposits");
  for (const [lender, tranche, amount, shareMint, name] of [
    [lenderFender, TRANCHE.FENDER, FENDER_DEPOSIT, addrs.fenderMint, "Fender"],
    [lenderSenior, TRANCHE.SENIOR, SENIOR_DEPOSIT, addrs.seniorMint, "Senior"],
  ] as const) {
    const shares = await tokenBalance(connection, ata(shareMint, lender.publicKey));
    if (shares > BigInt(0)) {
      console.log(`  ${name}: lender already holds ${fmtUsdc(shares)} shares`);
      continue;
    }
    const ixs: TransactionInstruction[] = [];
    const have = await tokenBalance(connection, ata(usdcMint, lender.publicKey));
    if (have < amount) ixs.push(mintIx(lender.publicKey, amount - have));
    ixs.push(
      await program.methods
        .deposit(tranche, toBN(amount))
        .accountsStrict({
          lender: lender.publicKey,
          pool,
          cashVault: addrs.cashVault,
          shareMint,
          lenderUsdc: ata(usdcMint, lender.publicKey),
          lenderShares: ata(shareMint, lender.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction(),
    );
    await send(connection, `deposit ${name} ${fmtUsdc(amount)}`, ixs, deployer, [lender, faucet]);
  }

  if (fenderTopup > BigInt(0)) {
    const ixs: TransactionInstruction[] = [];
    const have = await tokenBalance(connection, ata(usdcMint, lenderFender.publicKey));
    if (have < fenderTopup) ixs.push(mintIx(lenderFender.publicKey, fenderTopup - have));
    ixs.push(
      await program.methods
        .deposit(TRANCHE.FENDER, toBN(fenderTopup))
        .accountsStrict({
          lender: lenderFender.publicKey,
          pool,
          cashVault: addrs.cashVault,
          shareMint: addrs.fenderMint,
          lenderUsdc: ata(usdcMint, lenderFender.publicKey),
          lenderShares: ata(addrs.fenderMint, lenderFender.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction(),
    );
    await send(connection, `top up Fender ${fmtUsdc(fenderTopup)}`, ixs, deployer, [lenderFender, faucet]);
  }

  // 7. Lines ---------------------------------------------------------------------------
  step("Credit lines (fictional devnet demo desks)");
  let lines = await poolLines(program, pool);
  const findLine = (label: string) => lines.find((l) => decodeLabel(l.account.label) === label);
  for (const d of DESKS) {
    const existing = findLine(d.label);
    if (existing) {
      if (!existing.account.borrower.equals(k[d.key]!.publicKey)) {
        throw new Error(`${d.label} exists (line ${existing.account.id}) with a different borrower than keys/${d.key}.json`);
      }
      console.log(`  have ${d.label} as line #${existing.account.id}`);
      continue;
    }
    const poolAcc = await program.account.pool.fetch(pool, "confirmed");
    const line = linePda(pool, poolAcc.lineCount);
    const now = await clusterNow(connection);
    const borrower = k[d.key]!.publicKey;
    const ix = await program.methods
      .openLine({
        borrower,
        drawWallet: borrower,
        label: encodeLabel(d.label),
        limit: toBN(d.limit),
        rateBps: d.rateBps,
        minCollateralBps: d.minCollateralBps,
        callCollateralBps: d.callCollateralBps,
        minEquity: toBN(d.minEquity),
        maturity: toBN(now + MATURITY_SECONDS),
      })
      .accountsStrict({
        authority: deployer.publicKey,
        pool,
        usdcMint,
        line,
        collateralVault: collateralVaultPda(line),
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    await send(connection, `open line #${poolAcc.lineCount} ${d.label} (SWL ${fmtUsdc(d.limit)})`, [ix], deployer);
  }
  lines = await poolLines(program, pool);
  const desks = DESKS.map((d) => ({ plan: d, kp: k[d.key]!, key: findLine(d.label)!.publicKey, id: findLine(d.label)!.account.id }));
  const fetchLine = async (key: PublicKey): Promise<LineNumbers> =>
    toLineNumbers(await program.account.line.fetch(key, "confirmed"));

  // 8. Timelock, then activate ---------------------------------------------------------
  step("Activation (loosen timelock)");
  const approved: typeof desks = [];
  for (const d of desks) if ((await fetchLine(d.key)).state === "approved") approved.push(d);
  if (approved.length) {
    const latest = Math.max(...(await Promise.all(approved.map(async (d) => (await fetchLine(d.key)).activatesAt))));
    for (;;) {
      const wait = latest - (await clusterNow(connection));
      if (wait < 0) break;
      console.log(`  waiting ${wait + 1}s for the timelock (cluster clock)`);
      await sleep(Math.min(wait + 1, 30) * 1000);
    }
    const ixs = await Promise.all(
      approved.map((d) => program.methods.activateLine().accountsStrict({ line: d.key }).instruction()),
    );
    for (let attempt = 1; ; attempt++) {
      try {
        await send(connection, `activate ${approved.map((d) => d.plan.label).join(", ")}`, ixs, deployer);
        break;
      } catch (e) {
        if (attempt >= 5 || !describeError(e).includes("TimelockNotElapsed")) throw e;
        await sleep(5000);
      }
    }
  } else console.log("  no lines waiting for activation");

  // 9. Collateral -----------------------------------------------------------------------
  step("Collateral");
  for (const d of desks) {
    const line = await fetchLine(d.key);
    const need = d.plan.collateral - line.collateral;
    if (need <= BigInt(0)) {
      console.log(`  ${d.plan.label}: ${fmtUsdc(line.collateral)} posted`);
      continue;
    }
    const ixs: TransactionInstruction[] = [];
    const have = await tokenBalance(connection, ata(usdcMint, d.kp.publicKey));
    if (have < need) ixs.push(mintIx(d.kp.publicKey, need - have));
    ixs.push(
      await program.methods
        .postCollateral(toBN(need))
        .accountsStrict({
          payer: d.kp.publicKey,
          pool,
          line: d.key,
          collateralVault: collateralVaultPda(d.key),
          source: ata(usdcMint, d.kp.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction(),
    );
    await send(connection, `post collateral ${fmtUsdc(need)} ${d.plan.label}`, ixs, deployer, [d.kp, faucet]);
  }

  // 10. Attest and draw --------------------------------------------------------------------
  step("Attest and draw");
  for (const d of desks) {
    const line = await fetchLine(d.key);
    if (line.principal > BigInt(0) || line.state !== "active") {
      console.log(`  ${d.plan.label}: ${stateText(line)}, principal ${fmtUsdc(line.principal)}`);
      continue;
    }
    const walletAta = ata(usdcMint, d.kp.publicKey);
    const have = await tokenBalance(connection, walletAta);
    if (have < d.plan.walletBase) {
      await send(
        connection,
        `fund ${d.plan.label} draw wallet ${fmtUsdc(d.plan.walletBase - have)}`,
        [mintIx(d.kp.publicKey, d.plan.walletBase - have)],
        deployer,
        [faucet],
      );
    }
    // One attestation so the line can draw. Birch is never attested again (attest: false).
    await attestLine(ctx, harbormaster, d.key, { payer: deployer });
    const drawIx = await program.methods
      .draw(toBN(d.plan.draw))
      .accountsStrict({
        borrower: d.kp.publicKey,
        pool,
        cashVault: addrs.cashVault,
        line: d.key,
        destination: walletAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    await send(connection, `draw ${fmtUsdc(d.plan.draw)} ${d.plan.label}`, [drawIx], deployer, [d.kp]);
  }

  // 11. Cedar: simulated trading loss, then Harbormaster margin-calls on the covenant ------
  step("Desk Cedar: equity falls below covenant");
  for (const d of desks.filter((x) => x.plan.walletAfterLoss !== undefined)) {
    const line = await fetchLine(d.key);
    if (line.principal === BigInt(0) || (line.state !== "active" && line.state !== "frozen")) {
      console.log(`  ${d.plan.label}: ${stateText(line)}, nothing to do`);
      continue;
    }
    const equity = await measureEquity(connection, usdcMint, d.kp.publicKey, line.collateral);
    if (equity >= line.minEquity) {
      const walletAta = ata(usdcMint, d.kp.publicKey);
      const burn = (await tokenBalance(connection, walletAta)) - d.plan.walletAfterLoss!;
      if (burn > BigInt(0)) {
        await send(
          connection,
          `demo loss: burn ${fmtUsdc(burn)} test USDC (${d.plan.label})`,
          [createBurnInstruction(walletAta, usdcMint, d.kp.publicKey, burn)],
          deployer,
          [d.kp],
        );
      }
    }
    const r = await attestLine(ctx, harbormaster, d.key, { payer: deployer });
    console.log(
      `  equity ${fmtUsdc(r.evaluation.equity)} vs covenant ${fmtUsdc(line.minEquity)} -> ${r.evaluation.actions.join(", ") || "no action"}; now ${stateText(r.after)}`,
    );
  }

  // 12. Birch: stale data ------------------------------------------------------------------
  step("Desk Birch: attestations withheld");
  const poolNow = toPoolNumbers(await program.account.pool.fetch(pool, "confirmed"));
  for (const d of desks.filter((x) => !x.plan.attest)) {
    const line = await fetchLine(d.key);
    const staleAt = poolMath.staleAfter(line, poolNow);
    const now = await clusterNow(connection);
    if (line.state !== "active") {
      console.log(`  ${d.plan.label}: ${stateText(line)}`);
    } else if (waitStale) {
      for (;;) {
        const wait = staleAt - (await clusterNow(connection));
        if (wait < 0) break;
        console.log(`  waiting ${wait + 1}s until ${d.plan.label}'s attestation is stale`);
        await sleep(Math.min(wait + 1, 60) * 1000);
      }
      await crankLines(ctx, deployer, [d.key]);
      console.log(`  ${d.plan.label}: ${stateText(await fetchLine(d.key))}`);
    } else {
      console.log(
        `  ${d.plan.label}: Active; the first crank after ${new Date(staleAt * 1000).toISOString()} ` +
          `(${Math.max(0, staleAt - now + 1)}s from now) freezes it for stale data. ` +
          `Run \`pnpm --filter @bollard/scripts tick\` then, or re-run the seed with -- --wait-stale.`,
      );
    }
  }

  // 13. Config ------------------------------------------------------------------------------
  step("Config");
  const url = rpcUrl();
  let previous: DevnetConfigJson | null = null;
  try {
    previous = readConfig();
  } catch {
    previous = null;
  }
  const cfg: DevnetConfigJson = {
    cluster: "devnet",
    // Never write a private RPC URL (it may carry an API key) into a committed file.
    rpcUrl: /localhost|127\.0\.0\.1/.test(url) ? url : DEFAULT_RPC,
    programId: PROGRAM_ID.toBase58(),
    seededAt: previous?.pool === pool.toBase58() && previous.seededAt ? previous.seededAt : new Date().toISOString(),
    authority: deployer.publicKey.toBase58(),
    usdcMint: usdcMint.toBase58(),
    pool: pool.toBase58(),
    cashVault: addrs.cashVault.toBase58(),
    seniorMint: addrs.seniorMint.toBase58(),
    fenderMint: addrs.fenderMint.toBase58(),
    harbormaster: harbormaster.publicKey.toBase58(),
    guardian: guardian.publicKey.toBase58(),
    faucetAuthority: faucet.publicKey.toBase58(),
    note: "Written by packages/scripts/src/seed.ts. Desks are fictional devnet demo desks; amounts are test USDC with no value.",
    desks: desks.map((d) => ({
      label: d.plan.label,
      lineId: d.id,
      line: d.key.toBase58(),
      borrower: d.kp.publicKey.toBase58(),
      drawWallet: d.kp.publicKey.toBase58(),
      attest: d.plan.attest,
      reason: d.plan.reason,
    })),
  };
  writeConfig(cfg);
  console.log(`  wrote ${CONFIG_PATH}`);

  // Summary ----------------------------------------------------------------------------------
  printSentSummary();
  const now = await clusterNow(connection);
  const [poolAcc, cash, seniorSupply, fenderSupply] = await Promise.all([
    program.account.pool.fetch(pool, "confirmed"),
    tokenBalance(connection, addrs.cashVault),
    mintSupply(connection, addrs.seniorMint),
    mintSupply(connection, addrs.fenderMint),
  ]);
  const snap = poolMath.poolSnapshot(toPoolNumbers(poolAcc), cash, seniorSupply, fenderSupply, now);
  console.log(`\nPool ${pool.toBase58()}`);
  console.log(
    `  value ${fmtUsdc(snap.poolValue)} · Senior ${fmtUsdc(snap.seniorValue)} (NAV ${snap.seniorNav.toFixed(6)}) · ` +
      `Fender ${fmtUsdc(snap.fenderValue)} (NAV ${snap.fenderNav.toFixed(6)}, ${fmtBps(snap.fenderShareBps)} of pool)`,
  );
  console.log(
    `  cash ${fmtUsdc(cash)} · buffer ${fmtUsdc(snap.bufferRequired)} · principal out ${fmtUsdc(snap.pool.totalPrincipalOut)} · utilization ${fmtBps(snap.utilizationBps)}`,
  );
  console.log("\nLines (fictional devnet demo desks)");
  for (const d of desks) {
    const l = await fetchLine(d.key);
    const age = poolMath.attestationAge(l, now);
    console.log(
      `  #${d.id} ${d.plan.label.padEnd(11)} ${stateText(l).padEnd(20)} drawn ${fmtUsdc(l.principal).padStart(12)} / SWL ${fmtUsdc(l.limit)} · ` +
        `collateral ${fmtUsdc(l.collateral)} (${fmtBps(poolMath.collateralRatioBps(l))}) · last equity ${fmtUsdc(l.lastEquity)} / min ${fmtUsdc(l.minEquity)} · ` +
        `attested ${age === null ? "never" : `${age}s ago`}${l.callDeadline ? ` · cure deadline ${new Date(l.callDeadline * 1000).toISOString()}` : ""}`,
    );
  }
  const endLamports = await connection.getBalance(deployer.publicKey, "confirmed");
  console.log(
    `\nDeployer spent ${((startLamports - endLamports) / LAMPORTS_PER_SOL).toFixed(6)} SOL this run ` +
      `(rent, fees and demo wallet top-ups); ${(endLamports / LAMPORTS_PER_SOL).toFixed(6)} SOL left.`,
  );
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`\nSeed failed: ${err instanceof Error ? err.message : String(err)}`);
    printSentSummary();
    process.exit(1);
  },
);
