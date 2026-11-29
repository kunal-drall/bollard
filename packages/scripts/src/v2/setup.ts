/**
 * bollard_v2 devnet setup: `pnpm v2:setup` (root) or `pnpm --filter @bollard/scripts v2:setup`
 *   flags: `-- --no-default` skips the wait for the default scenario (Desk Willow stays Called).
 *
 * Run it once the lead has deployed bollard_v2 (`ARYXsv8s…cmv1`) with the deployer as
 * upgrade authority. Idempotent: every step reads chain state first, so a re-run
 * continues where a previous run stopped and changes nothing once the demo is in place.
 *
 * What it builds (all on devnet, nothing simulated except test money and fictional desks):
 * - Risk Council: a Squads v4 multisig, 2-of-3 (the deployer plus keys/v2/council-1.json and
 *   council-2.json). Its vault is the authority of both pools; every council action below is a
 *   Squads proposal that is created, approved by two members and executed.
 * - Credentials: a labelled demo issuer on the Solana Attestation Service, "Bollard demo issuer
 *   (not KYC)", with a "lender" and a "professional" schema; Senior deposits need the first,
 *   Fender deposits the second.
 * - Two pools with demo timings: test USDC (classic SPL, the v1 test USDC mint so the web
 *   faucet works for both) and test USDG (a new Token-2022 mint), credentials on, and on the
 *   USDG pool a gated Fender (Token-2022, frozen by default, thawed through Token ACL for
 *   wallets on a gate allowlist).
 * - Collateral: each pool's stable at par, and SOL priced by the Pyth SOL/USD feed, listed
 *   through the timelock (EnableAsset, waited out). Share metadata for all four share mints.
 * - Lenders: credentials issued to two demo lenders, the Fender lender allowlisted, then
 *   Fender 300,000 and Senior 800,000 deposited into each pool.
 * - Three fictional demo desks per pool, each applying on-chain (request_line), approved by the
 *   council, posting SOL and stable collateral, attested and drawn, ending in a mix of states:
 *   USDC pool: Hazel healthy; Juniper not attested (frozen for stale data once its attestation
 *   ages out); Linden margin-called after its equity falls below its covenant.
 *   USDG pool: Maple healthy; Rowan's ratio sits near its call ratio, so its factor is cut;
 *   Willow is margin-called, goes delinquent after the cure window and is declared in default
 *   by the council: its collateral is seized and the SOL is marked by mark_recovery.
 * Writes packages/sdk/src/config/devnet-v2.json (BOLLARD_V2_CONFIG overrides).
 *
 * Keys: the deployer ~/.config/solana/id.json (or DEPLOYER_KEYPAIR) pays every fee and rent and
 * funds the demo keys minimally. Shared with v1 (keys/): harbormaster (also the v2 pools'
 * Harbormaster, so the GitHub keeper needs no new secret), guardian, faucet (mint authority of
 * test USDC and test USDG). New under keys/v2 (gitignored, mode 600, never printed).
 *
 * Env: RPC_URL (default devnet). For local runs only: BOLLARD_KEYS_DIR, BOLLARD_V2_CONFIG and
 *   SETUP_LOOSEN_TIMELOCK, SETUP_CURE_WINDOW, SETUP_MAX_PRICE_AGE, SETUP_MAX_ATTESTATION_AGE,
 *   SETUP_EPOCH_LENGTH, SETUP_FENDER_LOCKUP, SETUP_WINDOW_PERIOD, SETUP_WINDOW_LENGTH (seconds).
 */
import { createHash } from "node:crypto";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  ExtensionType,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createBurnInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  createMintToInstruction,
  createSyncNativeInstruction,
  getMintLen,
  unpackMint,
} from "@solana/spl-token";
import { TOKEN_METADATA_PROGRAM_ID, toBN, v2 } from "@bollard/sdk";
import { DEFAULT_RPC, KEYS_DIR, connect, loadDeployer, readConfig, rpcUrl, short, sleep } from "../lib/env";
import { clusterNow, describeError, printSentSummary, send } from "../lib/tx";
import {
  CONFIG_V2_PATH,
  KEYS_V2_DIR,
  ataOf,
  fmtSol,
  loadExistingKey,
  loadOrCreateKey,
  readConfigV2,
  supplyOf,
  tokenAmount,
  units,
  writeConfigV2,
} from "./lib/env";
import {
  attestLineV2,
  crankLinesV2,
  fmtBps,
  fmtStable,
  loadPoolView,
  markRecoveries,
  poolLinesV2,
  stateTextV2,
  type PoolCtx,
} from "./lib/keeper";
import { Council } from "./lib/squads";

const { poolMath } = v2;
const envInt = (name: string, fallback: number) => {
  const v = process.env[name]?.trim();
  return v ? Number.parseInt(v, 10) : fallback;
};
const sol = (n: number) => Math.round(n * LAMPORTS_PER_SOL);

// --- Demo parameters ------------------------------------------------------------------

/** Demo timings (docs/dev/v2-program-notes.md "Suggested devnet demo parameters"). */
const TIMINGS = {
  maxAttestationAge: envInt("SETUP_MAX_ATTESTATION_AGE", 3_600),
  loosenTimelock: envInt("SETUP_LOOSEN_TIMELOCK", 120),
  cureWindow: envInt("SETUP_CURE_WINDOW", 600),
  maxPriceAge: envInt("SETUP_MAX_PRICE_AGE", 120),
  maxConfBps: 200,
  epochLength: envInt("SETUP_EPOCH_LENGTH", 600),
  fenderLockup: envInt("SETUP_FENDER_LOCKUP", 900),
  windowPeriod: envInt("SETUP_WINDOW_PERIOD", 3_600),
  windowLength: envInt("SETUP_WINDOW_LENGTH", 900),
};
const ECONOMICS = { seniorTargetBps: 700, protocolFeeBps: 1_100, bufferBps: 1_500, minFenderBps: 2_000 };
/** SOL: 20% haircut, at most 70% of a line's collateral value (weight 5,600 bps). */
const SOL_ASSET = { haircutBps: 2_000, maxShareBps: 7_000 };
// Fender starts at 27% of each pool, so it stays above the 20% minimum after the demo losses
// (Linden's booked loss, Willow's default) and new Senior deposits still go through.
const FENDER_DEPOSIT = units(300_000);
const SENIOR_DEPOSIT = units(800_000);
const MATURITY_SECONDS = 180 * 86_400;
const TOKENS_BASE = "https://bollard.credit/tokens/v2";

const CREDENTIAL_NAME = "Bollard demo issuer (not KYC)";
const SCHEMAS = {
  lender: { name: "lender", description: "Verified lender: Bollard devnet demo credential. Not KYC." },
  professional: { name: "professional", description: "Professional investor: Bollard devnet demo credential. Not KYC." },
};
/** Demo credentials last a year. */
const CREDENTIAL_TTL = 365 * 86_400;

type Scenario = "healthy" | "stale" | "equity-call" | "near-call" | "default";

interface DeskPlan {
  key: string;
  label: string;
  limit: bigint;
  rateBps: number;
  minCollateralBps: number;
  callCollateralBps: number;
  minEquity: bigint;
  stableCollateral: bigint;
  /** Wrapped SOL posted as collateral (lamports). SOL is dear next to test stablecoins, so it is a small slice. */
  solCollateral: number;
  /** Stable the draw wallet holds before it draws (part of equity). */
  walletBase: bigint;
  /** "max": as much as the minimum ratio allows, so accruing interest takes the line below it at once. */
  draw: bigint | "max";
  attest: boolean;
  reason: string | null;
  scenario: Scenario;
  /** Draw-wallet balance after a simulated trading loss (test stable burned). */
  walletAfterLoss?: bigint;
}

interface PoolPlan {
  key: "usdc" | "usdg";
  label: string;
  stable: { symbol: string; name: string };
  fenderGated: boolean;
  shares: { senior: v2.ShareTokenConfig; fender: v2.ShareTokenConfig };
  desks: DeskPlan[];
}

const USDG_TOKEN = { name: "Bollard test USDG", symbol: "tUSDG", uri: `${TOKENS_BASE}/tusdg.json` };

const POOLS: PoolPlan[] = [
  {
    key: "usdc",
    label: "Test USDC pool",
    stable: { symbol: "USDC", name: "Bollard test USDC" },
    fenderGated: false,
    shares: {
      senior: { name: "Bollard v2 Senior USDC", symbol: "blUSDC", uri: `${TOKENS_BASE}/blusdc.json` },
      fender: { name: "Bollard v2 Fender USDC", symbol: "bfUSDC", uri: `${TOKENS_BASE}/bfusdc.json` },
    },
    desks: [
      {
        key: "desk-hazel",
        label: "Desk Hazel",
        limit: units(250_000),
        rateBps: 1_100,
        minCollateralBps: 3_500,
        callCollateralBps: 3_000,
        minEquity: units(300_000),
        stableCollateral: units(60_000),
        solCollateral: sol(0.04),
        walletBase: units(400_000),
        draw: units(150_000),
        attest: true,
        reason: null,
        scenario: "healthy",
      },
      {
        key: "desk-juniper",
        label: "Desk Juniper",
        limit: units(150_000),
        rateBps: 1_200,
        minCollateralBps: 3_500,
        callCollateralBps: 3_000,
        minEquity: units(200_000),
        stableCollateral: units(32_000),
        solCollateral: sol(0.03),
        walletBase: units(250_000),
        draw: units(80_000),
        attest: false,
        reason: "read-only data key revoked (demo)",
        scenario: "stale",
      },
      {
        key: "desk-linden",
        label: "Desk Linden",
        limit: units(60_000),
        rateBps: 2_200,
        minCollateralBps: 3_500,
        callCollateralBps: 3_000,
        minEquity: units(100_000),
        stableCollateral: units(17_500),
        solCollateral: sol(0.02),
        walletBase: units(100_000),
        draw: "max",
        attest: true,
        reason: null,
        scenario: "equity-call",
        walletAfterLoss: units(60_000),
      },
    ],
  },
  {
    key: "usdg",
    label: "Test USDG pool",
    stable: { symbol: USDG_TOKEN.symbol, name: USDG_TOKEN.name },
    fenderGated: true,
    shares: {
      senior: { name: "Bollard v2 Senior USDG", symbol: "blUSDG", uri: `${TOKENS_BASE}/blusdg.json` },
      fender: { name: "Bollard v2 Fender USDG", symbol: "bfUSDG", uri: `${TOKENS_BASE}/bfusdg.json` },
    },
    desks: [
      {
        key: "desk-maple",
        label: "Desk Maple",
        limit: units(200_000),
        rateBps: 1_050,
        minCollateralBps: 3_500,
        callCollateralBps: 3_000,
        minEquity: units(250_000),
        stableCollateral: units(50_000),
        solCollateral: sol(0.04),
        walletBase: units(300_000),
        draw: units(120_000),
        attest: true,
        reason: null,
        scenario: "healthy",
      },
      {
        key: "desk-rowan",
        label: "Desk Rowan",
        limit: units(150_000),
        rateBps: 1_150,
        // Minimum 32%, call 30%: a ratio of about 32.5% sits inside the near-call band (≤ 33%).
        minCollateralBps: 3_200,
        callCollateralBps: 3_000,
        minEquity: units(150_000),
        stableCollateral: units(32_500),
        solCollateral: sol(0.03),
        walletBase: units(220_000),
        draw: units(100_000),
        attest: true,
        reason: null,
        scenario: "near-call",
      },
      {
        key: "desk-willow",
        label: "Desk Willow",
        limit: units(60_000),
        rateBps: 2_500,
        minCollateralBps: 3_500,
        callCollateralBps: 3_000,
        minEquity: units(120_000),
        stableCollateral: units(7_000),
        solCollateral: sol(0.01),
        walletBase: units(115_000),
        draw: "max",
        attest: true,
        reason: null,
        scenario: "default",
        walletAfterLoss: units(90_000),
      },
    ],
  },
];

// SOL each demo key is topped up to when below half (the deployer pays every fee).
const SOL_TARGETS: Record<string, number> = {
  harbormaster: sol(0.06), // shared with the v1 keeper; ~0.007 SOL/day for both pools at one tick per 10 min
  "v2/council-1": sol(0.002),
  "v2/council-2": sol(0.002),
  "v2/sas-issuer": sol(0.005),
};
/** Refuse to start a fresh setup below this deployer balance (the run spends about 0.5 SOL). */
const MIN_FRESH_LAMPORTS = sol(0.8);

// --- Small helpers -------------------------------------------------------------------------

function step(title: string) {
  console.log(`\n== ${title}`);
}

async function waitUntil(connection: ReturnType<typeof connect>, ts: number, what: string): Promise<void> {
  for (;;) {
    const wait = ts - (await clusterNow(connection));
    if (wait < 0) return;
    console.log(`  waiting ${wait + 1}s for ${what} (cluster clock)`);
    await sleep(Math.min(wait + 1, 30) * 1000);
  }
}

/** Token Metadata interface `Initialize` (Token-2022 metadata extension on the mint itself). */
function tokenMetadataInitializeIx(a: {
  mint: PublicKey;
  updateAuthority: PublicKey;
  mintAuthority: PublicKey;
  name: string;
  symbol: string;
  uri: string;
}): TransactionInstruction {
  const disc = createHash("sha256").update("spl_token_metadata_interface:initialize_account").digest().subarray(0, 8);
  const data = new v2.ByteWriter().raw(disc).string(a.name).string(a.symbol).string(a.uri).toBytes();
  return new TransactionInstruction({
    programId: TOKEN_2022_PROGRAM_ID,
    keys: [
      { pubkey: a.mint, isSigner: false, isWritable: true },
      { pubkey: a.updateAuthority, isSigner: false, isWritable: false },
      { pubkey: a.mint, isSigner: false, isWritable: false },
      { pubkey: a.mintAuthority, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(data),
  });
}

/** Name, symbol and URI of a Token Metadata account (NUL padding trimmed), or null. */
function decodeMetaplex(data: Buffer): { name: string; symbol: string; uri: string } | null {
  if (data.length < 65 || data[0] !== 4) return null;
  let at = 65;
  const next = () => {
    const len = data.readUInt32LE(at);
    const s = data.subarray(at + 4, at + 4 + len).toString("utf8").replace(/\0+$/, "");
    at += 4 + len;
    return s;
  };
  return { name: next(), symbol: next(), uri: next() };
}

async function uriProblem(uri: string, name: string, symbol: string): Promise<string | null> {
  try {
    const res = await fetch(uri, { redirect: "follow", signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return `HTTP ${res.status}`;
    const json = (await res.json()) as { name?: unknown; symbol?: unknown };
    return json.name === name && json.symbol === symbol ? null : `names ${String(json.name)} / ${String(json.symbol)}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * The pool view once every oracle price it needs is fresh: the devnet push feed updates about
 * every 30 s, so a read can land just past `max_price_age`. Waits up to about two minutes.
 */
async function freshView(ctx: PoolCtx) {
  for (let attempt = 1; ; attempt++) {
    const view = await loadPoolView(ctx);
    if (!view.priceErrors.size || attempt >= 12) return view;
    console.log(`  waiting for a fresh price (${[...view.priceErrors.values()].join(", ")})`);
    await sleep(10_000);
  }
}

// --- Main ------------------------------------------------------------------------------------

async function main(): Promise<number> {
  const skipDefault = process.argv.includes("--no-default");
  const connection = connect();
  const { keypair: deployer, file: deployerFile } = loadDeployer();
  const program = v2.getReadonlyProgramV2(connection);
  const PROGRAM_ID = v2.PROGRAM_ID_V2;
  let previous: v2.DevnetV2ConfigJson | null = null;
  try {
    previous = readConfigV2();
  } catch {
    previous = null;
  }
  const solFeed = (previous?.oracle.feeds["SOL/USD"] ?? {
    feedId: v2.SOL_USD_FEED_ID_HEX,
    account: v2.SOL_USD_PRICE_ACCOUNT_DEVNET.toBase58(),
  }) as { feedId: string; account: string };
  const solPriceAccount = new PublicKey(solFeed.account);

  console.log(`Bollard v2 setup · ${rpcUrl()}`);
  console.log(`  program   ${PROGRAM_ID.toBase58()}`);
  console.log(`  deployer  ${deployer.publicKey.toBase58()} (${deployerFile})`);
  console.log(`  keys      ${KEYS_DIR} (v2: ${KEYS_V2_DIR})`);
  console.log(`  config    ${CONFIG_V2_PATH}`);
  console.log(`  timings   ${JSON.stringify(TIMINGS)}`);

  // 0. Preflight ---------------------------------------------------------------------------------
  step("Preflight");
  const programInfo = await connection.getAccountInfo(PROGRAM_ID, "confirmed");
  if (!programInfo?.executable) {
    console.error(
      `\nbollard_v2 ${PROGRAM_ID.toBase58()} is not deployed on this cluster. The lead deploys it with:\n` +
        `  source tools/env.sh && solana program deploy target/deploy/bollard_v2.so --program-id target/deploy/bollard_v2-keypair.json ` +
        `--max-len 632904 -k ~/.config/solana/id.json --url devnet`,
    );
    return 1;
  }
  const programData = await connection.getAccountInfo(v2.programDataPda(PROGRAM_ID), "confirmed");
  const upgradeAuthority =
    programData && programData.data.length >= 45 && programData.data[12] === 1
      ? new PublicKey(programData.data.subarray(13, 45))
      : null;
  if (!upgradeAuthority?.equals(deployer.publicKey)) {
    console.error(
      `\nOnly the program's upgrade authority can create pools; it is ${upgradeAuthority?.toBase58() ?? "not set"}, not the deployer.`,
    );
    return 1;
  }
  const deps: Array<[string, PublicKey]> = [
    ["Squads v4", v2.SQUADS_V4_PROGRAM_ID],
    ["Solana Attestation Service", v2.SAS_PROGRAM_ID],
    ["Token ACL", v2.TOKEN_ACL_PROGRAM_ID],
    ["Token ACL gate", v2.ACL_GATE_PROGRAM_ID],
    ["Metaplex Token Metadata", TOKEN_METADATA_PROGRAM_ID],
  ];
  const depInfos = await connection.getMultipleAccountsInfo(deps.map(([, k]) => k), "confirmed");
  const missing = deps.filter((_, i) => !depInfos[i]?.executable);
  if (missing.length) {
    console.error(`\nMissing on this cluster: ${missing.map(([n, k]) => `${n} (${k.toBase58()})`).join(", ")}`);
    return 1;
  }
  const priceInfo = await connection.getAccountInfo(solPriceAccount, "confirmed");
  const update = priceInfo ? v2.parsePriceUpdateV2(priceInfo.data) : null;
  if (!priceInfo?.owner.equals(v2.PYTH_RECEIVER_PROGRAM_ID) || !update || update.feedIdHex !== solFeed.feedId) {
    console.error(`\n${solPriceAccount.toBase58()} is not a Pyth SOL/USD PriceUpdateV2 account on this cluster.`);
    return 1;
  }
  const now0 = await clusterNow(connection);
  console.log(
    `  bollard_v2 deployed, upgrade authority is the deployer; Squads, SAS, Token ACL, gate, Metaplex present\n` +
      `  SOL/USD ${v2.priceToNumber(update).toFixed(4)} (Pyth, published ${now0 - update.publishTime}s ago, ${update.verification} verification)`,
  );
  const startLamports = await connection.getBalance(deployer.publicKey, "confirmed");
  console.log(`  deployer balance ${fmtSol(startLamports)}`);

  // 1. Keys -----------------------------------------------------------------------------------------
  step("Demo keys");
  const k: Record<string, Keypair> = {};
  const show = (name: string, kp: Keypair, created: boolean) =>
    console.log(`  ${created ? "new " : "have"} ${name.padEnd(22)} ${kp.publicKey.toBase58()}`);
  for (const name of ["harbormaster", "guardian", "faucet"]) {
    const r = name === "faucet" ? { keypair: loadExistingKey(KEYS_DIR, name), created: false } : loadOrCreateKey(KEYS_DIR, name);
    k[name] = r.keypair;
    show(name, r.keypair, r.created);
  }
  const v2Names = [
    "council-1",
    "council-2",
    "squads-create-key",
    "sas-issuer",
    "usdg-mint",
    "lender-senior",
    "lender-fender",
    ...POOLS.flatMap((p) => p.desks.map((d) => d.key)),
  ];
  for (const name of v2Names) {
    const r = loadOrCreateKey(KEYS_V2_DIR, name);
    k[`v2/${name}`] = r.keypair;
    show(`v2/${name}`, r.keypair, r.created);
  }
  const key = (name: string) => k[name]!;
  const harbormaster = key("harbormaster");
  const faucet = key("faucet");
  const issuer = key("v2/sas-issuer");
  const lenderSenior = key("v2/lender-senior");
  const lenderFender = key("v2/lender-fender");

  const council = new Council(connection, {
    deployer,
    others: [key("v2/council-1"), key("v2/council-2")],
    createKey: key("v2/squads-create-key"),
  });
  const vault = council.vault;
  console.log(`  council multisig ${council.multisigPda.toBase58()} · vault ${vault.toBase58()}`);

  // The v1 test USDC mint (packages/sdk/src/config/devnet.json), so the web faucet serves both programs.
  const v1Usdc = readConfig().usdcMint;
  if (!v1Usdc) throw new Error("devnet.json has no test USDC mint (run the v1 seed first)");
  const usdcMint = new PublicKey(v1Usdc);
  const usdgMint = key("v2/usdg-mint").publicKey;
  const stableOf = (p: PoolPlan) =>
    p.key === "usdc" ? { mint: usdcMint, program: TOKEN_PROGRAM_ID } : { mint: usdgMint, program: TOKEN_2022_PROGRAM_ID };
  const anyPool = await connection.getAccountInfo(v2.poolPda(usdcMint), "confirmed");
  if (!anyPool && startLamports < MIN_FRESH_LAMPORTS) {
    console.error(`\nDeployer has ${fmtSol(startLamports)}; a fresh setup needs about ${fmtSol(MIN_FRESH_LAMPORTS)}.`);
    return 1;
  }

  // 2. SOL for demo keys ----------------------------------------------------------------------------
  step("SOL for demo keys");
  const fund: TransactionInstruction[] = [];
  for (const [name, target] of Object.entries(SOL_TARGETS)) {
    const bal = await connection.getBalance(key(name).publicKey, "confirmed");
    if (bal < target / 2) {
      fund.push(SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: key(name).publicKey, lamports: target - bal }));
      console.log(`  fund ${name.padEnd(22)} ${fmtSol(target - bal)}`);
    }
  }
  if (fund.length) await send(connection, `fund ${fund.length} demo key(s)`, fund, deployer);
  else console.log("  demo keys funded");

  // 3. Risk Council (Squads v4) ----------------------------------------------------------------------
  step("Risk Council (Squads v4, 2-of-3)");
  if (!(await council.ensure())) console.log(`  have multisig ${council.multisigPda.toBase58()}`);
  await council.resumePending();

  // 4. Test stablecoins --------------------------------------------------------------------------------
  step("Test stablecoins");
  const usdcInfo = await connection.getAccountInfo(usdcMint, "confirmed");
  if (!usdcInfo) throw new Error(`Test USDC mint ${usdcMint.toBase58()} (from devnet.json) is not on this cluster`);
  const usdcParsed = unpackMint(usdcMint, usdcInfo, TOKEN_PROGRAM_ID);
  if (usdcParsed.decimals !== 6 || !usdcParsed.mintAuthority?.equals(faucet.publicKey)) {
    throw new Error(`Test USDC ${usdcMint.toBase58()} is not a 6-decimal mint with keys/faucet.json as authority`);
  }
  console.log(`  have test USDC ${usdcMint.toBase58()} (classic SPL, the v1 test mint)`);
  if (!(await connection.getAccountInfo(usdgMint, "confirmed"))) {
    const mintLen = getMintLen([ExtensionType.MetadataPointer]);
    const metaLen = 4 + 32 + 32 + 4 + USDG_TOKEN.name.length + 4 + USDG_TOKEN.symbol.length + 4 + USDG_TOKEN.uri.length + 4;
    const lamports = await connection.getMinimumBalanceForRentExemption(mintLen + metaLen);
    await send(
      connection,
      "create test USDG (Token-2022, metadata on the mint)",
      [
        SystemProgram.createAccount({
          fromPubkey: deployer.publicKey,
          newAccountPubkey: usdgMint,
          space: mintLen,
          lamports,
          programId: TOKEN_2022_PROGRAM_ID,
        }),
        createInitializeMetadataPointerInstruction(usdgMint, faucet.publicKey, usdgMint, TOKEN_2022_PROGRAM_ID),
        createInitializeMintInstruction(usdgMint, 6, faucet.publicKey, null, TOKEN_2022_PROGRAM_ID),
        tokenMetadataInitializeIx({ mint: usdgMint, updateAuthority: faucet.publicKey, mintAuthority: faucet.publicKey, ...USDG_TOKEN }),
      ],
      deployer,
      [key("v2/usdg-mint"), faucet],
    );
  } else console.log(`  have test USDG ${usdgMint.toBase58()} (Token-2022)`);

  const ensureAtas = async (wanted: Array<[PublicKey, PublicKey, PublicKey]>) => {
    const addrs = wanted.map(([owner, mint, prog]) => ataOf(mint, owner, prog));
    const infos = await connection.getMultipleAccountsInfo(addrs, "confirmed");
    const todo = wanted.filter((_, i) => !infos[i]);
    for (let i = 0; i < todo.length; i += 4) {
      const chunk = todo.slice(i, i + 4);
      await send(
        connection,
        `create ${chunk.length} token account(s)`,
        chunk.map(([owner, mint, prog]) =>
          createAssociatedTokenAccountIdempotentInstruction(
            deployer.publicKey,
            ataOf(mint, owner, prog),
            owner,
            mint,
            prog,
            ASSOCIATED_TOKEN_PROGRAM_ID,
          ),
        ),
        deployer,
      );
    }
  };
  const mintIx = (mint: PublicKey, prog: PublicKey, owner: PublicKey, amount: bigint) =>
    createMintToInstruction(mint, ataOf(mint, owner, prog), faucet.publicKey, amount, [], prog);

  // 5. Credentials (Solana Attestation Service) --------------------------------------------------------
  step("Credentials (SAS demo issuer)");
  const credential = v2.sasCredentialPda(issuer.publicKey, CREDENTIAL_NAME);
  const lenderSchema = v2.sasSchemaPda(credential, SCHEMAS.lender.name);
  const professionalSchema = v2.sasSchemaPda(credential, SCHEMAS.professional.name);
  const credInfo = await connection.getAccountInfo(credential, "confirmed");
  if (!credInfo) {
    await send(
      connection,
      `create SAS credential "${CREDENTIAL_NAME}"`,
      [v2.sasCreateCredentialIx({ payer: deployer.publicKey, authority: issuer.publicKey, name: CREDENTIAL_NAME, signers: [issuer.publicKey] })],
      deployer,
      [issuer],
    );
  } else {
    const c = v2.parseSasCredential(credInfo.data);
    if (!c?.signers.some((s) => s.equals(issuer.publicKey))) throw new Error(`SAS credential ${credential.toBase58()} does not list the issuer as a signer`);
    console.log(`  have credential ${credential.toBase58()}`);
  }
  for (const [schema, s] of [
    [lenderSchema, SCHEMAS.lender],
    [professionalSchema, SCHEMAS.professional],
  ] as const) {
    if (await connection.getAccountInfo(schema, "confirmed")) {
      console.log(`  have schema "${s.name}" ${schema.toBase58()}`);
      continue;
    }
    await send(
      connection,
      `create SAS schema "${s.name}"`,
      [
        v2.sasCreateSchemaIx({
          payer: deployer.publicKey,
          authority: issuer.publicKey,
          credential,
          name: s.name,
          description: s.description,
          layout: [v2.SAS_LAYOUT.Bool],
          fieldNames: ["verified"],
        }),
      ],
      deployer,
      [issuer],
    );
  }
  for (const [who, schema, label] of [
    [lenderSenior, lenderSchema, "lender"],
    [lenderFender, professionalSchema, "professional"],
  ] as const) {
    const att = v2.sasAttestationPda(credential, schema, who.publicKey);
    if (await connection.getAccountInfo(att, "confirmed")) {
      console.log(`  ${label} credential held by ${short(who.publicKey.toBase58())}`);
      continue;
    }
    const expiry = (await clusterNow(connection)) + CREDENTIAL_TTL;
    await send(
      connection,
      `issue "${label}" credential to ${short(who.publicKey.toBase58())}`,
      [
        v2.sasCreateAttestationIx({
          payer: deployer.publicKey,
          signer: issuer.publicKey,
          credential,
          schema,
          nonce: who.publicKey,
          data: [1],
          expiry,
        }),
      ],
      deployer,
      [issuer],
    );
  }

  // 6. Fender allowlist (Token ACL gate list, managed by the demo issuer as KYC operator) ----------------
  step("Fender allowlist (Token ACL gate)");
  const listSeed = new PublicKey(createHash("sha256").update("bollard v2 fender allowlist").digest());
  const gateList = v2.gateListPda(issuer.publicKey, listSeed);
  if (!(await connection.getAccountInfo(gateList, "confirmed"))) {
    await send(
      connection,
      "create gate allowlist",
      [v2.gateCreateListIx({ authority: issuer.publicKey, payer: deployer.publicKey, seed: listSeed })],
      deployer,
      [issuer],
    );
  } else console.log(`  have allowlist ${gateList.toBase58()}`);
  if (!(await connection.getAccountInfo(v2.gateWalletEntryPda(gateList, lenderFender.publicKey), "confirmed"))) {
    await send(
      connection,
      `allowlist Fender lender ${short(lenderFender.publicKey.toBase58())}`,
      [v2.gateAddWalletIx({ authority: issuer.publicKey, payer: deployer.publicKey, list: gateList, wallet: lenderFender.publicKey })],
      deployer,
      [issuer],
    );
  } else console.log(`  Fender lender already on the allowlist`);

  // 7. Pools ---------------------------------------------------------------------------------------------
  step("Pools");
  const runtime = POOLS.map((plan) => {
    const stable = stableOf(plan);
    const addrs = v2.poolAddressesV2(stable.mint);
    const ctx: PoolCtx = {
      connection,
      program,
      pool: addrs.pool,
      priceAccounts: new Map([[solFeed.feedId, solPriceAccount]]),
    };
    return {
      plan,
      stable,
      addrs,
      fenderProgram: plan.fenderGated ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID,
      ctx,
    };
  });
  for (const r of runtime) {
    const existing = await program.account.pool.fetchNullable(r.addrs.pool, "confirmed");
    if (existing) {
      if (!existing.authority.equals(vault) || !existing.harbormaster.equals(harbormaster.publicKey)) {
        throw new Error(`${r.plan.label} ${r.addrs.pool.toBase58()} exists with a different authority or Harbormaster`);
      }
      console.log(`  have ${r.plan.label} ${r.addrs.pool.toBase58()} (authority = council vault)`);
      continue;
    }
    const ix = await program.methods
      .initializePool({
        authority: vault,
        guardian: key("guardian").publicKey,
        harbormaster: harbormaster.publicKey,
        ...ECONOMICS,
        maxAttestationAge: toBN(TIMINGS.maxAttestationAge),
        loosenTimelock: toBN(TIMINGS.loosenTimelock),
        cureWindow: toBN(TIMINGS.cureWindow),
        maxPriceAge: toBN(TIMINGS.maxPriceAge),
        maxConfBps: TIMINGS.maxConfBps,
        epochLength: toBN(TIMINGS.epochLength),
        fenderLockup: toBN(TIMINGS.fenderLockup),
        windowPeriod: toBN(TIMINGS.windowPeriod),
        windowLength: toBN(TIMINGS.windowLength),
        credential,
        lenderSchema,
        professionalSchema,
        fenderGated: r.plan.fenderGated,
      })
      .accountsStrict({
        deployer: deployer.publicKey,
        programData: v2.programDataPda(PROGRAM_ID),
        stableMint: r.stable.mint,
        pool: r.addrs.pool,
        cashVault: r.addrs.cashVault,
        seniorMint: r.addrs.seniorMint,
        fenderMint: r.addrs.fenderMint,
        seniorEscrow: r.addrs.seniorEscrow,
        fenderEscrow: r.addrs.fenderEscrow,
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        stableTokenProgram: r.stable.program,
        tokenProgram: TOKEN_PROGRAM_ID,
        fenderTokenProgram: r.fenderProgram,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    await send(connection, `initialize ${r.plan.label}${r.plan.fenderGated ? " (gated Fender)" : ""}`, [ix], deployer);
  }

  const rent = (bytes: number) => connection.getMinimumBalanceForRentExemption(bytes);
  const common = { instructions: SYSVAR_INSTRUCTIONS_PUBKEY, systemProgram: SystemProgram.programId };

  // 8. Collateral assets (council), then EnableAsset through the timelock ---------------------------------
  step("Collateral assets (council proposals)");
  const enableChanges: Array<{ pool: PublicKey; asset: PublicKey; change: PublicKey; label: string }> = [];
  for (const r of runtime) {
    const stableAsset = v2.collateralAssetPda(r.addrs.pool, r.stable.mint);
    const solAsset = v2.collateralAssetPda(r.addrs.pool, NATIVE_MINT);
    const [haveStable, haveSol] = await connection.getMultipleAccountsInfo([stableAsset, solAsset], "confirmed");
    const ixs: TransactionInstruction[] = [];
    if (!haveStable) {
      ixs.push(
        await program.methods
          .addCollateralAsset(v2.PAR_FEED_ID, 0, 10_000)
          .accountsStrict({
            authority: vault,
            pool: r.addrs.pool,
            mint: r.stable.mint,
            asset: stableAsset,
            recoveryVault: v2.recoveryVaultPda(r.addrs.pool, r.stable.mint),
            tokenProgram: r.stable.program,
            ...common,
          })
          .instruction(),
      );
    }
    if (!haveSol) {
      ixs.push(
        await program.methods
          .addCollateralAsset(v2.feedIdFromHex(solFeed.feedId), SOL_ASSET.haircutBps, SOL_ASSET.maxShareBps)
          .accountsStrict({
            authority: vault,
            pool: r.addrs.pool,
            mint: NATIVE_MINT,
            asset: solAsset,
            recoveryVault: v2.recoveryVaultPda(r.addrs.pool, NATIVE_MINT),
            tokenProgram: TOKEN_PROGRAM_ID,
            ...common,
          })
          .instruction(),
      );
    }
    if (ixs.length) {
      await council.fundVault(deployer, ixs.length * (await rent(8 + 207)) + (await rent(165)) + sol(0.005));
      await council.execute(`${r.plan.label}: register ${r.stable.mint.equals(usdcMint) ? "USDC" : "USDG"} (par) and SOL (Pyth)`, ixs);
    } else console.log(`  ${r.plan.label}: stable and SOL registered`);

    const solAcc = await program.account.collateralAsset.fetch(solAsset, "confirmed");
    if (solAcc.enabled) {
      console.log(`  ${r.plan.label}: SOL enabled`);
      continue;
    }
    const changes = await program.account.pendingChange.all([{ memcmp: { offset: 8, bytes: r.addrs.pool.toBase58() } }]);
    let pending = changes.find(
      (c) => c.account.target.equals(solAsset) && "enableAsset" in c.account.kind && !c.account.executed && !c.account.cancelled,
    );
    if (!pending) {
      const poolAcc = await program.account.pool.fetch(r.addrs.pool, "confirmed");
      const change = v2.changePda(r.addrs.pool, poolAcc.changeCount);
      await council.fundVault(deployer, (await rent(8 + 168)) + sol(0.003));
      await council.execute(`${r.plan.label}: queue EnableAsset(SOL)`, [
        await program.methods
          .queueChange({ enableAsset: {} }, toBN(0))
          .accountsStrict({ authority: vault, pool: r.addrs.pool, target: solAsset, change, ...common })
          .instruction(),
      ]);
      pending = { publicKey: change, account: await program.account.pendingChange.fetch(change, "confirmed") };
    }
    console.log(`  ${r.plan.label}: EnableAsset(SOL) queued, eta ${new Date(pending.account.eta.toNumber() * 1000).toISOString()}`);
    enableChanges.push({ pool: r.addrs.pool, asset: solAsset, change: pending.publicKey, label: r.plan.label });
  }

  // 9. Share metadata (council) ---------------------------------------------------------------------------
  step("Share metadata (council proposals)");
  for (const r of runtime) {
    const ixs: TransactionInstruction[] = [];
    let creates = 0;
    for (const [tranche, mint, t] of [
      [v2.TRANCHE.SENIOR, r.addrs.seniorMint, r.plan.shares.senior],
      [v2.TRANCHE.FENDER, r.addrs.fenderMint, r.plan.shares.fender],
    ] as const) {
      const metadata = v2.shareMetadataPda(mint);
      const info = await connection.getAccountInfo(metadata, "confirmed");
      const cur = info?.owner.equals(TOKEN_METADATA_PROGRAM_ID) ? decodeMetaplex(info.data) : null;
      if (cur && cur.name === t.name && cur.symbol === t.symbol && cur.uri === t.uri) {
        console.log(`  ${t.symbol} metadata set (${t.uri})`);
        continue;
      }
      const problem = await uriProblem(t.uri, t.name, t.symbol);
      if (problem) console.log(`  note: ${t.uri} is not live yet (${problem}); it goes live when the web app deploys`);
      if (!cur) creates++;
      ixs.push(
        await program.methods
          .setShareMetadata(tranche, t.name, t.symbol, t.uri)
          .accountsStrict({
            authority: vault,
            pool: r.addrs.pool,
            shareMint: mint,
            metadata,
            instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
            tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .instruction(),
      );
    }
    if (!ixs.length) continue;
    // Token Metadata Create: ~607 bytes of rent plus its 0.01 SOL protocol fee each.
    await council.fundVault(deployer, creates * ((await rent(607)) + sol(0.01)) + sol(0.003));
    await council.execute(`${r.plan.label}: share metadata (${ixs.length})`, ixs);
  }

  // 10. Gated Fender: hand the USDG Fender mint to Token ACL with the allowlist (council) ------------------
  step("Gated Fender (council proposal)");
  for (const r of runtime.filter((x) => x.plan.fenderGated)) {
    const mintConfig = v2.aclMintConfigPda(r.addrs.fenderMint);
    const extraMetas = v2.gateThawExtraMetasPda(r.addrs.fenderMint);
    const [cfgInfo, metasInfo] = await connection.getMultipleAccountsInfo([mintConfig, extraMetas], "confirmed");
    if (cfgInfo?.owner.equals(v2.TOKEN_ACL_PROGRAM_ID) && metasInfo) {
      console.log(`  ${r.plan.label}: Fender gated by Token ACL (MintConfig ${short(mintConfig.toBase58())})`);
      continue;
    }
    await council.fundVault(deployer, (await rent(200)) + (await rent(400)) + sol(0.003));
    await council.execute(`${r.plan.label}: gate Fender with the allowlist`, [
      await program.methods
        .gateFender()
        .accountsStrict({
          authority: vault,
          pool: r.addrs.pool,
          fenderMint: r.addrs.fenderMint,
          mintConfig,
          extraMetas,
          tokenAclProgram: v2.TOKEN_ACL_PROGRAM_ID,
          gateProgram: v2.ACL_GATE_PROGRAM_ID,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          ...common,
        })
        .remainingAccounts([{ pubkey: gateList, isSigner: false, isWritable: false }])
        .instruction(),
    ]);
  }

  // 11. Deposits: thaw the gated Fender account, then Fender before Senior in each pool --------------------
  step("Deposits");
  for (const r of runtime) {
    await ensureAtas([
      [lenderFender.publicKey, r.stable.mint, r.stable.program],
      [lenderSenior.publicKey, r.stable.mint, r.stable.program],
    ]);
    const poolAcc = await program.account.pool.fetch(r.addrs.pool, "confirmed");
    if (r.plan.fenderGated) {
      const fAta = ataOf(r.addrs.fenderMint, lenderFender.publicKey, TOKEN_2022_PROGRAM_ID);
      const info = await connection.getAccountInfo(fAta, "confirmed");
      if (!info || v2.isFrozenTokenAccount(info.data)) {
        await send(
          connection,
          `thaw Fender account of ${short(lenderFender.publicKey.toBase58())} (Token ACL)`,
          v2.fenderThawIxs({ payer: deployer.publicKey, owner: lenderFender.publicKey, fenderMint: r.addrs.fenderMint, lists: [gateList] }),
          deployer,
        );
      } else console.log(`  ${r.plan.label}: Fender account of the Fender lender is thawed`);
    }
    for (const [lender, tranche, amount, shareMint, shareProgram, name] of [
      [lenderFender, v2.TRANCHE.FENDER, FENDER_DEPOSIT, r.addrs.fenderMint, r.fenderProgram, "Fender"],
      [lenderSenior, v2.TRANCHE.SENIOR, SENIOR_DEPOSIT, r.addrs.seniorMint, TOKEN_PROGRAM_ID, "Senior"],
    ] as const) {
      const lock = await program.account.fenderLock.fetchNullable(v2.fenderLockPda(r.addrs.pool, lender.publicKey), "confirmed");
      const held = (await tokenAmount(connection, ataOf(shareMint, lender.publicKey, shareProgram))) + BigInt(lock?.lockedShares.toString() ?? 0);
      if (held > BigInt(0)) {
        console.log(`  ${r.plan.label} ${name}: lender holds ${fmtStable(held)} shares${lock ? " (locked)" : ""}`);
        continue;
      }
      // The lender pays the rent of its share account (unless it exists or the shares go to the
      // lockup escrow) and of its FenderLock; fund exactly that, keeping the wallet rent-exempt.
      const sharesAta = ataOf(shareMint, lender.publicKey, shareProgram);
      const locked = tranche === v2.TRANCHE.FENDER && poolAcc.fenderLockup.toNumber() > 0;
      let needRent = 0;
      if ((!locked || r.plan.fenderGated) && !(await connection.getAccountInfo(sharesAta, "confirmed"))) needRent += await rent(170);
      if (locked && !lock) needRent += await rent(8 + 81);
      if (needRent > 0) {
        const want = needRent + (await rent(0));
        const bal = await connection.getBalance(lender.publicKey, "confirmed");
        if (bal < want) {
          await send(
            connection,
            `fund ${name} lender ${fmtSol(want - bal)} (share account rent)`,
            [SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: lender.publicKey, lamports: want - bal })],
            deployer,
          );
        }
      }
      const stableAta = ataOf(r.stable.mint, lender.publicKey, r.stable.program);
      const ixs: TransactionInstruction[] = [];
      const have = await tokenAmount(connection, stableAta);
      if (have < amount) ixs.push(mintIx(r.stable.mint, r.stable.program, lender.publicKey, amount - have));
      ixs.push(
        await program.methods
          .deposit(tranche, toBN(amount), toBN(0))
          .accountsStrict({
            lender: lender.publicKey,
            pool: r.addrs.pool,
            stableMint: r.stable.mint,
            cashVault: r.addrs.cashVault,
            shareMint,
            lenderStable: stableAta,
            lenderShares: sharesAta,
            fenderEscrow: r.addrs.fenderEscrow,
            fenderLock: v2.fenderLockPda(r.addrs.pool, lender.publicKey),
            attestation: v2.depositAttestation(poolAcc, tranche, lender.publicKey),
            stableTokenProgram: r.stable.program,
            shareTokenProgram: shareProgram,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .instruction(),
      );
      await send(connection, `deposit ${r.plan.label} ${name} ${fmtStable(amount)}`, ixs, deployer, [lender, faucet]);
    }
  }

  // 12. Desks: on-chain applications, approved by the council ----------------------------------------------
  step("Credit line applications (fictional devnet demo desks)");
  const maturity = (await clusterNow(connection)) + MATURITY_SECONDS;
  for (const r of runtime) {
    const apps = await program.account.lineApplication.all([{ memcmp: { offset: 8, bytes: r.addrs.pool.toBase58() } }]);
    const lines = await poolLinesV2(program, r.addrs.pool);
    for (const d of r.plan.desks) {
      const borrower = key(`v2/${d.key}`);
      const hasLine = lines.some((l) => v2.decodeLabel(l.account.label) === d.label && l.account.borrower.equals(borrower.publicKey));
      const hasApp = apps.some((a) => v2.decodeLabel(a.account.terms.label) === d.label && a.account.borrower.equals(borrower.publicKey));
      if (hasLine || hasApp) continue;
      // Application rent, keeping the wallet itself rent-exempt afterwards.
      const appRent = (await rent(8 + 212)) + (await rent(0));
      const bal = await connection.getBalance(borrower.publicKey, "confirmed");
      if (bal < appRent) {
        await send(
          connection,
          `fund ${d.label} for its application rent`,
          [SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: borrower.publicKey, lamports: appRent - bal })],
          deployer,
        );
      }
      const poolAcc = await program.account.pool.fetch(r.addrs.pool, "confirmed");
      const ix = await program.methods
        .requestLine({
          drawWallet: borrower.publicKey,
          label: v2.encodeLabel(d.label),
          limit: toBN(d.limit),
          rateBps: d.rateBps,
          minCollateralBps: d.minCollateralBps,
          callCollateralBps: d.callCollateralBps,
          minEquity: toBN(d.minEquity),
          maturity: toBN(maturity),
        })
        .accountsStrict({
          borrower: borrower.publicKey,
          pool: r.addrs.pool,
          application: v2.applicationPda(r.addrs.pool, poolAcc.applicationCount),
          systemProgram: SystemProgram.programId,
        })
        .instruction();
      await send(connection, `${d.label} applies for ${fmtStable(d.limit)} (${r.plan.label})`, [ix], deployer, [borrower]);
    }
    // Approve every pending application from our desks in one council proposal.
    const fresh = await program.account.lineApplication.all([{ memcmp: { offset: 8, bytes: r.addrs.pool.toBase58() } }]);
    const pending = fresh
      .filter((a) => "pending" in a.account.status)
      .filter((a) => r.plan.desks.some((d) => v2.decodeLabel(a.account.terms.label) === d.label && a.account.borrower.equals(key(`v2/${d.key}`).publicKey)))
      .sort((a, b) => a.account.id - b.account.id);
    if (!pending.length) {
      console.log(`  ${r.plan.label}: no applications waiting for the council`);
      continue;
    }
    const poolAcc = await program.account.pool.fetch(r.addrs.pool, "confirmed");
    const ixs = await Promise.all(
      pending.map((a, i) =>
        program.methods
          .approveLine()
          .accountsStrict({
            authority: vault,
            pool: r.addrs.pool,
            application: a.publicKey,
            line: v2.linePda(r.addrs.pool, poolAcc.lineCount + i),
            ...common,
          })
          .instruction(),
      ),
    );
    // Line is 495 bytes today; leave room.
    await council.fundVault(deployer, pending.length * (await rent(8 + 560)) + sol(0.003));
    await council.execute(`${r.plan.label}: approve ${pending.map((a) => v2.decodeLabel(a.account.terms.label)).join(", ")}`, ixs);
  }

  // 13. Timelocks: EnableAsset(SOL) and line activation ------------------------------------------------------
  step("Timelocks (EnableAsset, line activation)");
  const desksOf = async (r: (typeof runtime)[number]) => {
    const lines = await poolLinesV2(program, r.addrs.pool);
    return r.plan.desks.map((d) => {
      const kp = key(`v2/${d.key}`);
      const l = lines.find((x) => v2.decodeLabel(x.account.label) === d.label && x.account.borrower.equals(kp.publicKey));
      if (!l) throw new Error(`${d.label} has no line in ${r.plan.label}`);
      return { plan: d, kp, key: l.publicKey, id: l.account.id, application: l.account.application };
    });
  };
  const all = await Promise.all(runtime.map(async (r) => ({ r, desks: await desksOf(r) })));
  const etas: number[] = [];
  for (const c of enableChanges) etas.push((await program.account.pendingChange.fetch(c.change, "confirmed")).eta.toNumber());
  for (const { desks } of all) {
    for (const d of desks) {
      const l = await program.account.line.fetch(d.key, "confirmed");
      if ("approved" in l.state) etas.push(l.activatesAt.toNumber());
    }
  }
  if (etas.length) await waitUntil(connection, Math.max(...etas), "the loosen timelock");
  for (const c of enableChanges) {
    const ix = await program.methods.executeChange().accountsStrict({ pool: c.pool, target: c.asset, change: c.change }).instruction();
    for (let attempt = 1; ; attempt++) {
      try {
        await send(connection, `execute EnableAsset(SOL) ${c.label}`, [ix], deployer);
        break;
      } catch (e) {
        if (attempt >= 5 || !describeError(e).includes("TimelockNotElapsed")) throw e;
        await sleep(5_000);
      }
    }
  }
  for (const { desks } of all) {
    const toActivate: TransactionInstruction[] = [];
    for (const d of desks) {
      const l = await program.account.line.fetch(d.key, "confirmed");
      if ("approved" in l.state) toActivate.push(await program.methods.activateLine().accountsStrict({ line: d.key }).instruction());
    }
    if (!toActivate.length) continue;
    for (let attempt = 1; ; attempt++) {
      try {
        await send(connection, `activate ${toActivate.length} line(s)`, toActivate, deployer);
        break;
      } catch (e) {
        if (attempt >= 5 || !describeError(e).includes("TimelockNotElapsed")) throw e;
        await sleep(5_000);
      }
    }
  }

  // 14. Collateral, attestations, draws and scenarios ---------------------------------------------------------
  const scenarioNotes: string[] = [];
  for (const { r, desks } of all) {
    step(`${r.plan.label}: collateral, attestations and draws`);
    const solAsset = v2.collateralAssetPda(r.addrs.pool, NATIVE_MINT);
    const stableAsset = v2.collateralAssetPda(r.addrs.pool, r.stable.mint);
    await ensureAtas(desks.flatMap((d) => [[d.kp.publicKey, r.stable.mint, r.stable.program], [d.kp.publicKey, NATIVE_MINT, TOKEN_PROGRAM_ID]] as Array<[PublicKey, PublicKey, PublicKey]>));
    const vaultRent = await rent(200);
    for (const d of desks) {
      const line = v2.toLineNumbersV2(await program.account.line.fetch(d.key, "confirmed"));
      if (line.state === "defaulted" || line.state === "closed") continue;
      const held = (mint: PublicKey) => line.positions.find((p) => p.mint === mint.toBase58())?.amount ?? BigInt(0);
      const needStable = d.plan.stableCollateral - held(r.stable.mint);
      const needSol = BigInt(d.plan.solCollateral) - held(NATIVE_MINT);
      if (line.principal > BigInt(0) || (needStable <= BigInt(0) && needSol <= BigInt(0))) continue;
      // SOL for the desk: the wrapped collateral and the rent of its two line vaults.
      const wsolAta = ataOf(NATIVE_MINT, d.kp.publicKey, TOKEN_PROGRAM_ID);
      const wsol = await tokenAmount(connection, wsolAta);
      const wrap = needSol > wsol ? needSol - wsol : BigInt(0);
      // Wrapped SOL plus two line vaults' rent, leaving the wallet rent-exempt.
      const needLamports = Number(wrap) + 2 * vaultRent + (await rent(0));
      const bal = await connection.getBalance(d.kp.publicKey, "confirmed");
      if (bal < needLamports) {
        await send(
          connection,
          `fund ${d.plan.label} ${fmtSol(needLamports - bal)} (SOL collateral + vault rent)`,
          [SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: d.kp.publicKey, lamports: needLamports - bal })],
          deployer,
        );
      }
      const ixs: TransactionInstruction[] = [];
      if (wrap > BigInt(0)) {
        ixs.push(
          SystemProgram.transfer({ fromPubkey: d.kp.publicKey, toPubkey: wsolAta, lamports: Number(wrap) }),
          createSyncNativeInstruction(wsolAta, TOKEN_PROGRAM_ID),
        );
      }
      const stableAta = ataOf(r.stable.mint, d.kp.publicKey, r.stable.program);
      const post = async (mint: PublicKey, asset: PublicKey, prog: PublicKey, source: PublicKey, amount: bigint) =>
        program.methods
          .postCollateral(toBN(amount))
          .accountsStrict({
            payer: d.kp.publicKey,
            pool: r.addrs.pool,
            line: d.key,
            asset,
            mint,
            collateralVault: v2.collateralVaultPda(d.key, mint),
            source,
            tokenProgram: prog,
            systemProgram: SystemProgram.programId,
          })
          .instruction();
      if (needStable > BigInt(0)) {
        const have = await tokenAmount(connection, stableAta);
        const want = needStable + d.plan.walletBase;
        if (have < want) ixs.push(mintIx(r.stable.mint, r.stable.program, d.kp.publicKey, want - have));
        ixs.push(await post(r.stable.mint, stableAsset, r.stable.program, stableAta, needStable));
      }
      if (needSol > BigInt(0)) ixs.push(await post(NATIVE_MINT, solAsset, TOKEN_PROGRAM_ID, wsolAta, needSol));
      await send(
        connection,
        `${d.plan.label} posts ${fmtStable(needStable > BigInt(0) ? needStable : BigInt(0))} ${r.plan.stable.symbol} + ${(Number(needSol > BigInt(0) ? needSol : BigInt(0)) / LAMPORTS_PER_SOL).toFixed(3)} SOL`,
        ixs,
        deployer,
        [d.kp, faucet],
      );
    }

    // Attest, then draw.
    for (const d of desks) {
      let lineAcc = await program.account.line.fetch(d.key, "confirmed");
      if (!lineAcc.principal.isZero() || !("active" in lineAcc.state)) continue;
      const stableAta = ataOf(r.stable.mint, d.kp.publicKey, r.stable.program);
      const have = await tokenAmount(connection, stableAta);
      if (have < d.plan.walletBase) {
        await send(connection, `fund ${d.plan.label} draw wallet ${fmtStable(d.plan.walletBase - have)}`, [mintIx(r.stable.mint, r.stable.program, d.kp.publicKey, d.plan.walletBase - have)], deployer, [faucet]);
      }
      await attestLineV2(r.ctx, await freshView(r.ctx), harbormaster, d.key, { payer: deployer });
      lineAcc = await program.account.line.fetch(d.key, "confirmed");
      for (let attempt = 1; ; attempt++) {
        const view = await freshView(r.ctx);
        const n = v2.toLineNumbersV2(lineAcc);
        const valuation = poolMath.valueLine(n, view.assets, view.prices, view.numbers.stableDecimals);
        let amount: bigint;
        if (d.plan.draw === "max") {
          // Leave 1% of the SOL slot's value as margin for a price tick between read and draw.
          const solSlot = valuation.slots.find((s) => s.mint === NATIVE_MINT.toBase58());
          const margin = solSlot ? (solSlot.counted * BigInt(attempt)) / BigInt(100) : BigInt(0);
          amount = ((valuation.value - margin) * BigInt(10_000)) / BigInt(d.plan.minCollateralBps) - poolMath.debt(n);
          if (amount > d.plan.limit) amount = d.plan.limit;
        } else amount = d.plan.draw;
        const drawIx = await program.methods
          .draw(toBN(amount))
          .accountsStrict({
            borrower: d.kp.publicKey,
            pool: r.addrs.pool,
            stableMint: r.stable.mint,
            cashVault: r.addrs.cashVault,
            line: d.key,
            destination: stableAta,
            stableTokenProgram: r.stable.program,
          })
          .remainingAccounts(v2.valuationAccounts(lineAcc, view.refs))
          .instruction();
        try {
          await send(connection, `${d.plan.label} draws ${fmtStable(amount)}`, [drawIx], deployer, [d.kp]);
          break;
        } catch (e) {
          // A price tick between our read and the draw: retry with a wider margin.
          if (attempt >= 3 || !/InsufficientCollateral|StalePrice/.test(describeError(e))) throw e;
          console.log(`  ${d.plan.label}: ${describeError(e)}; retrying with a fresh price`);
        }
      }
    }

    // Scenarios.
    for (const d of desks) {
      const n = v2.toLineNumbersV2(await program.account.line.fetch(d.key, "confirmed"));
      const view = await freshView(r.ctx);
      if (d.plan.scenario === "near-call" && n.availFactorBps > poolMath.CUT_FACTOR_TO_BPS && n.state === "active") {
        const a = await attestLineV2(r.ctx, view, harbormaster, d.key, { payer: deployer });
        console.log(`  ${d.plan.label}: ratio ${fmtBps(a.ratioBps)} (call ${fmtBps(n.callCollateralBps)}) -> ${a.actions.join(", ") || "no action"}; factor ${fmtBps(a.after.availFactorBps)}`);
      }
      if ((d.plan.scenario === "equity-call" || d.plan.scenario === "default") && (n.state === "active" || n.state === "frozen")) {
        const stableAta = ataOf(r.stable.mint, d.kp.publicKey, r.stable.program);
        const bal = await tokenAmount(connection, stableAta);
        const burn = bal - (d.plan.walletAfterLoss ?? bal);
        if (burn > BigInt(0)) {
          await send(
            connection,
            `demo loss: burn ${fmtStable(burn)} test ${r.plan.stable.symbol} (${d.plan.label})`,
            [createBurnInstruction(stableAta, r.stable.mint, d.kp.publicKey, burn, [], r.stable.program)],
            deployer,
            [d.kp],
          );
        }
        const a = await attestLineV2(r.ctx, await freshView(r.ctx), harbormaster, d.key, { payer: deployer });
        console.log(`  ${d.plan.label}: equity ${fmtStable(a.equity)} vs covenant ${fmtStable(n.minEquity)} -> ${a.actions.join(", ") || "no action"}; now ${stateTextV2(a.after)}`);
      }
    }

    // Default: wait out the cure window, crank into Delinquent, then the council declares the default.
    for (const d of desks.filter((x) => x.plan.scenario === "default")) {
      let n = v2.toLineNumbersV2(await program.account.line.fetch(d.key, "confirmed"));
      if (n.state === "defaulted") {
        scenarioNotes.push(`${d.plan.label}: defaulted`);
        continue;
      }
      if (skipDefault) {
        scenarioNotes.push(`${d.plan.label}: ${stateTextV2(n)}; default skipped (--no-default). Re-run the setup after ${new Date(n.callDeadline * 1000).toISOString()} to finish it.`);
        continue;
      }
      for (let attempt = 1; attempt <= 3 && n.state === "called"; attempt++) {
        await waitUntil(connection, n.callDeadline + 1, `${d.plan.label}'s cure window`);
        const view = await freshView(r.ctx);
        const lines = (await poolLinesV2(program, r.addrs.pool)).filter((l) => l.publicKey.equals(d.key));
        await crankLinesV2(r.ctx, view, deployer, lines);
        n = v2.toLineNumbersV2(await program.account.line.fetch(d.key, "confirmed"));
        if (n.state === "called") {
          // Not valued (no fresh price yet): give the push feed a moment.
          console.log(`  ${d.plan.label} still Called (${[...view.priceErrors.values()].join(", ") || "valued"}); retrying`);
          await sleep(15_000);
        } else if (n.state === "active" || n.state === "frozen") {
          // A price move cured the call: attest again (the equity covenant still fails) and wait once more.
          const a = await attestLineV2(r.ctx, await freshView(r.ctx), harbormaster, d.key, { payer: deployer });
          n = a.after;
        }
      }
      if (n.state === "delinquent") {
        const lineAcc = await program.account.line.fetch(d.key, "confirmed");
        const view = await freshView(r.ctx);
        const preview = poolMath.seizurePreview(n, view.numbers, r.stable.mint.toBase58(), view.assets, view.prices, view.now);
        if (preview.ok) {
          console.log(`  ${d.plan.label}: seizing ${preview.slots.map((s) => `${s.mint === NATIVE_MINT.toBase58() ? "SOL" : r.plan.stable.symbol} booked ${fmtStable(s.booked)}`).join(", ")}; ${fmtStable(preview.leftOwed)} uncovered`);
        }
        await council.execute(`${r.plan.label}: declare ${d.plan.label} in default`, [
          await program.methods
            .declareDefault()
            .accountsStrict({ authority: vault, pool: r.addrs.pool, line: d.key, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
            .remainingAccounts(v2.defaultAccounts(d.key, lineAcc, view.refs))
            .instruction(),
        ]);
        const marks = await markRecoveries(r.ctx, await freshView(r.ctx), deployer);
        for (const m of marks) console.log(`  mark_recovery ${short(m.mint)}: ${"skipped" in m ? m.skipped : `${fmtStable(m.from)} -> ${fmtStable(m.to)}`}`);
        scenarioNotes.push(`${d.plan.label}: defaulted, collateral seized`);
      } else {
        scenarioNotes.push(`${d.plan.label}: ${stateTextV2(n)} (not delinquent yet; re-run the setup to finish the default)`);
      }
    }
  }

  // 15. Crank everything once with valuations, so states are current ------------------------------------------
  step("Crank");
  for (const r of runtime) {
    const view = await freshView(r.ctx);
    const open = (await poolLinesV2(program, r.addrs.pool)).filter((l) => !("defaulted" in l.account.state) && !("closed" in l.account.state));
    if (open.length) await crankLinesV2(r.ctx, view, deployer, open);
  }

  // 16. Config ------------------------------------------------------------------------------------------------
  step("Config");
  const url = rpcUrl();
  const poolsCfg: v2.PoolConfigV2[] = [];
  for (const { r, desks } of all) {
    const view = await loadPoolView(r.ctx);
    const assets: v2.AssetConfigV2[] = view.refs.map((ref) => {
      const a = view.assets.get(ref.mint.toBase58())!;
      return {
        symbol: ref.mint.equals(NATIVE_MINT) ? "SOL" : r.plan.stable.symbol,
        mint: ref.mint.toBase58(),
        asset: ref.asset.toBase58(),
        recoveryVault: ref.recoveryVault.toBase58(),
        tokenProgram: ref.tokenProgram.toBase58(),
        decimals: ref.decimals,
        feedId: a.feedId,
        priceAccount: ref.priceAccount?.toBase58() ?? null,
        haircutBps: a.haircutBps,
        maxShareBps: a.maxShareBps,
      };
    });
    assets.sort((a, b) => (a.symbol === "SOL" ? 1 : 0) - (b.symbol === "SOL" ? 1 : 0));
    poolsCfg.push({
      key: r.plan.key,
      label: r.plan.label,
      stable: {
        symbol: r.plan.stable.symbol,
        name: r.plan.stable.name,
        mint: r.stable.mint.toBase58(),
        tokenProgram: r.stable.program.toBase58(),
        decimals: 6,
      },
      pool: r.addrs.pool.toBase58(),
      cashVault: r.addrs.cashVault.toBase58(),
      seniorMint: r.addrs.seniorMint.toBase58(),
      fenderMint: r.addrs.fenderMint.toBase58(),
      seniorEscrow: r.addrs.seniorEscrow.toBase58(),
      fenderEscrow: r.addrs.fenderEscrow.toBase58(),
      fenderTokenProgram: r.fenderProgram.toBase58(),
      fenderGated: r.plan.fenderGated,
      shares: r.plan.shares,
      assets,
      desks: desks.map((d) => ({
        label: d.plan.label,
        lineId: d.id,
        line: d.key.toBase58(),
        application: d.application.equals(PublicKey.default) ? null : d.application.toBase58(),
        borrower: d.kp.publicKey.toBase58(),
        drawWallet: d.kp.publicKey.toBase58(),
        attest: d.plan.attest,
        reason: d.plan.reason,
        scenario: d.plan.scenario,
      })),
    });
  }
  const cfg: v2.DevnetV2ConfigJson = {
    cluster: "devnet",
    // Never write a private RPC URL (it may carry an API key) into a committed file.
    rpcUrl: /localhost|127\.0\.0\.1/.test(url) ? url : DEFAULT_RPC,
    programId: PROGRAM_ID.toBase58(),
    setupAt: previous?.setupAt && previous.pools.length ? previous.setupAt : new Date().toISOString(),
    deployer: deployer.publicKey.toBase58(),
    council: {
      program: v2.SQUADS_V4_PROGRAM_ID.toBase58(),
      multisig: council.multisigPda.toBase58(),
      vault: vault.toBase58(),
      vaultIndex: 0,
      threshold: council.threshold,
      timeLock: 0,
      members: council.members.map((m) => m.publicKey.toBase58()),
    },
    harbormaster: harbormaster.publicKey.toBase58(),
    guardian: key("guardian").publicKey.toBase58(),
    faucetAuthority: faucet.publicKey.toBase58(),
    credentials: {
      program: v2.SAS_PROGRAM_ID.toBase58(),
      issuer: issuer.publicKey.toBase58(),
      name: CREDENTIAL_NAME,
      credential: credential.toBase58(),
      lenderSchema: lenderSchema.toBase58(),
      lenderSchemaName: SCHEMAS.lender.name,
      professionalSchema: professionalSchema.toBase58(),
      professionalSchemaName: SCHEMAS.professional.name,
    },
    fenderAllowlist: {
      tokenAclProgram: v2.TOKEN_ACL_PROGRAM_ID.toBase58(),
      gateProgram: v2.ACL_GATE_PROGRAM_ID.toBase58(),
      list: gateList.toBase58(),
      listAuthority: issuer.publicKey.toBase58(),
    },
    oracle: {
      receiver: v2.PYTH_RECEIVER_PROGRAM_ID.toBase58(),
      feeds: { "SOL/USD": { feedId: solFeed.feedId, account: solFeed.account } },
    },
    pools: poolsCfg,
    note: "Written by packages/scripts/src/v2/setup.ts. Desks are fictional devnet demo desks; the credential issuer is a demo issuer, not KYC; amounts are test stablecoins with no value.",
  };
  writeConfigV2(cfg);
  console.log(`  wrote ${CONFIG_V2_PATH}`);

  // Summary ---------------------------------------------------------------------------------------------------
  printSentSummary();
  for (const { r, desks } of all) {
    const view = await loadPoolView(r.ctx);
    const [seniorSupply, fenderSupply] = await Promise.all([supplyOf(connection, r.addrs.seniorMint), supplyOf(connection, r.addrs.fenderMint)]);
    const snap = poolMath.poolSnapshotV2(view.numbers, seniorSupply, fenderSupply, view.now);
    console.log(`\n${r.plan.label} ${r.addrs.pool.toBase58()}`);
    console.log(
      `  value ${fmtStable(snap.poolValue)} · Senior ${fmtStable(snap.seniorValue)} (NAV ${snap.seniorNav.toFixed(6)}) · ` +
        `Fender ${fmtStable(snap.fenderValue)} (NAV ${snap.fenderNav.toFixed(6)}, ${fmtBps(snap.fenderShareBps)} of pool)`,
    );
    console.log(
      `  cash ${fmtStable(snap.cash)} · free ${fmtStable(snap.freeCash)} · principal out ${fmtStable(snap.pool.totalPrincipalOut)} · ` +
        `recovery ${fmtStable(snap.pool.recoveryValue)} · expected loss ${fmtStable(snap.pool.expectedLoss)} · utilization ${fmtBps(snap.utilizationBps)}`,
    );
    for (const d of desks) {
      const n = v2.toLineNumbersV2(await program.account.line.fetch(d.key, "confirmed"));
      const { line } = poolMath.accrueBoth(n, view.numbers, view.now);
      const val = poolMath.tryValueLine(line, view.assets, view.prices, view.numbers.stableDecimals);
      const ratio = val ? poolMath.collateralRatioBps(val.value, poolMath.debt(line)) : null;
      console.log(
        `  #${d.id} ${d.plan.label.padEnd(13)} ${stateTextV2(n).padEnd(20)} debt ${fmtStable(poolMath.debt(line)).padStart(12)} / SWL ${fmtStable(n.limit)} · ` +
          `collateral ${val ? fmtStable(val.value) : "n/a"} (${fmtBps(ratio)}) · factor ${fmtBps(n.availFactorBps)} · equity ${fmtStable(n.lastEquity)} / min ${fmtStable(n.minEquity)}` +
          (n.callDeadline ? ` · cure deadline ${new Date(n.callDeadline * 1000).toISOString()}` : ""),
      );
    }
  }
  for (const note of scenarioNotes) console.log(`  ${note}`);
  const endLamports = await connection.getBalance(deployer.publicKey, "confirmed");
  const vaultLamports = await connection.getBalance(vault, "confirmed");
  console.log(
    `\nDeployer spent ${fmtSol(startLamports - endLamports)} this run (rent, fees, demo key and council vault top-ups); ` +
      `${fmtSol(endLamports)} left. Council vault holds ${fmtSol(vaultLamports)}.`,
  );
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`\nv2 setup failed: ${err instanceof Error ? err.message : String(err)}`);
    printSentSummary();
    process.exit(1);
  },
);
