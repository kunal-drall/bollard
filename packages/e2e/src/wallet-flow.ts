/**
 * End-to-end wallet test against devnet (issue #22).
 *
 * Drives the real web UI in Chrome with an injected Wallet Standard wallet whose signing
 * runs in Node with demo keys from keys/. Every step must show the app's success toast
 * and move balances on-chain:
 *
 *   lender: connect, faucet, deposit Fender, deposit Senior, redeem Fender, redeem Senior
 *   Desk Alder (borrower): connect, draw, repay the draw plus the interest accrued so far
 *
 * Amounts are small (20 USDC deposits, 5-share redemptions, a 10 USDC draw) so the demo
 * pool's figures barely move. Screenshots and summary.json go to packages/e2e/artifacts/.
 *
 * Run against a local production build of apps/web (the faucet needs FAUCET_SECRET in
 * the server's environment; pipe it in, never print it):
 *
 *   cd apps/web && pnpm build
 *   FAUCET_SECRET="$(pnpm --silent --filter @bollard/scripts secret faucet)" pnpm start -p 3100
 *   pnpm --filter @bollard/e2e wallet-flow
 *
 * Env: E2E_BASE_URL (default http://localhost:3100), RPC_URL (default devnet),
 *      E2E_LENDER_KEY (default keys/lender-fender.json), E2E_DESK_KEY (default
 *      keys/desk-alder.json), E2E_HEADED=1 to watch it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { Connection, PublicKey, type Keypair } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { DEVNET, getReadonlyProgram, poolMath, toLineNumbers } from "@bollard/sdk";
import { loadKeypair, makeSigner, type SignRecord } from "./signer";
import { walletInitScript } from "./wallet-standard";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const ART = path.join(ROOT, "packages/e2e/artifacts");
const BASE = (process.env.E2E_BASE_URL ?? "http://localhost:3100").replace(/\/$/, "");
// The app host serves the app at its root; every other host serves it under /app.
const APP = /^https?:\/\/app\./.test(BASE) ? BASE : `${BASE}/app`;
const RPC = process.env.RPC_URL ?? DEVNET.rpcUrl;
const LENDER_KEY = process.env.E2E_LENDER_KEY ?? path.join(ROOT, "keys/lender-fender.json");
const DESK_KEY = process.env.E2E_DESK_KEY ?? path.join(ROOT, "keys/desk-alder.json");

const U = BigInt(1_000_000);
const DEPOSIT = BigInt(20) * U;
const REDEEM = BigInt(5) * U;
const DRAW = BigInt(10) * U;
const TX_TIMEOUT = 120_000;

const connection = new Connection(RPC, "confirmed");
const program = getReadonlyProgram(connection);
const usdcMint = need(DEVNET.usdcMint, "usdcMint");
const seniorMint = need(DEVNET.seniorMint, "seniorMint");
const fenderMint = need(DEVNET.fenderMint, "fenderMint");

function need<T>(v: T | null, name: string): T {
  if (v === null) throw new Error(`devnet.json has no ${name}: run the seed first`);
  return v;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

type Status = "pass" | "fail" | "skip";
interface StepResult {
  step: string;
  status: Status;
  detail: string;
  signature?: string;
  screenshot?: string;
  ms: number;
}
const results: StepResult[] = [];
const pageErrors: string[] = [];
const signLog: SignRecord[] = [];

class Skip extends Error {}

async function step(name: string, fn: () => Promise<{ detail: string; signature?: string; shot?: Page }>, deps: string[] = []) {
  const t0 = Date.now();
  const blocked = deps.find((d) => results.find((r) => r.step === d)?.status !== "pass");
  if (blocked) {
    results.push({ step: name, status: "skip", detail: `needs "${blocked}"`, ms: 0 });
    console.log(`SKIP ${name}: needs "${blocked}"`);
    return;
  }
  const file = `${String(results.length + 1).padStart(2, "0")}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
  let shotPage: Page | undefined;
  try {
    const r = await fn();
    shotPage = r.shot;
    results.push({ step: name, status: "pass", detail: r.detail, signature: r.signature, ms: Date.now() - t0 });
    console.log(`PASS ${name}: ${r.detail}${r.signature ? ` (${r.signature})` : ""}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    shotPage = (e as { page?: Page }).page;
    results.push({ step: name, status: e instanceof Skip ? "skip" : "fail", detail: msg, ms: Date.now() - t0 });
    console.log(`${e instanceof Skip ? "SKIP" : "FAIL"} ${name}: ${msg}`);
  }
  if (shotPage) {
    await shotPage.screenshot({ path: path.join(ART, file), fullPage: false }).catch(() => undefined);
    results[results.length - 1]!.screenshot = `packages/e2e/artifacts/${file}`;
  }
}

/** Attach the page to an error so the step can screenshot the failure. */
function fail(page: Page, message: string): Error {
  return Object.assign(new Error(message), { page });
}

// ---------------------------------------------------------------------------
// Chain reads
// ---------------------------------------------------------------------------

async function tokenBalance(owner: PublicKey, mint: PublicKey): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner, false);
  const r = await connection.getTokenAccountBalance(ata, "confirmed").catch(() => null);
  return r ? BigInt(r.value.amount) : BigInt(0);
}

async function lineNumbers(line: PublicKey) {
  return toLineNumbers(await program.account.line.fetch(line, "confirmed"));
}

async function clusterTime(): Promise<number> {
  const slot = await connection.getSlot("confirmed");
  return (await connection.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
}

/** Poll until `read()` satisfies `ok`, for RPC nodes that lag a confirmation. */
async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, what: string, timeout = 45_000): Promise<T> {
  const end = Date.now() + timeout;
  let last: T = await read();
  while (!ok(last)) {
    if (Date.now() > end) throw new Error(`on-chain check timed out: ${what} (last value ${String(last)})`);
    await new Promise((r) => setTimeout(r, 2_000));
    last = await read();
  }
  return last;
}

/** The app's own formatting (apps/web/src/lib/app/format.ts fmtUsdc): grouped, floored. */
function grouped(v: bigint, dp: 0 | 2): string {
  const whole = (v / U).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return dp === 0 ? whole : `${whole}.${(v % U).toString().padStart(6, "0").slice(0, 2)}`;
}

/** Wait for the page to show `text` (exactly, in one element): the UI caught up with the chain. */
async function uiShows(page: Page, scope: ReturnType<Page["locator"]> | Page, text: string, what: string) {
  await scope
    .getByText(text, { exact: true })
    .first()
    .waitFor({ timeout: 45_000 })
    .catch(() => {
      throw fail(page, `the UI never showed ${what} "${text}" after the transaction confirmed`);
    });
}

const usd = (v: bigint) => {
  const neg = v < BigInt(0);
  const a = neg ? -v : v;
  return `${neg ? "-" : ""}${a / U}.${(a % U).toString().padStart(6, "0")}`;
};

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

const short = (k: PublicKey) => `${k.toBase58().slice(0, 4)}…${k.toBase58().slice(-4)}`;

async function walletContext(browser: Browser, kp: Keypair, name: string, bridge: string): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "light" });
  await context.exposeFunction(bridge, makeSigner(kp, signLog));
  await context.addInitScript({ content: walletInitScript({ name, publicKey: kp.publicKey, bridge }) });
  context.on("page", (p) => p.on("pageerror", (err) => pageErrors.push(`${p.url()}: ${err.message}`)));
  return context;
}

async function connect(page: Page, walletName: string, key: PublicKey) {
  const header = page.getByRole("banner");
  const connected = header.getByRole("button", { name: short(key) });
  // After the first connection the adapter remembers the wallet and reconnects on load.
  if (await connected.waitFor({ timeout: 8_000 }).then(() => true, () => false)) return;
  await header.getByRole("button", { name: "Connect wallet" }).click({ timeout: 15_000 });
  const dialog = page.getByRole("dialog", { name: "Connect a wallet" });
  await dialog.getByRole("button", { name: new RegExp(walletName.replace(/[()]/g, "\\$&")) }).click();
  await connected.waitFor({ timeout: 30_000 }).catch(() => {
    throw fail(page, `the header never showed ${short(key)} after choosing ${walletName}`);
  });
}

async function dismissToasts(page: Page) {
  const buttons = page.getByRole("button", { name: "Dismiss" });
  for (let i = await buttons.count(); i > 0; i--) await buttons.first().click().catch(() => undefined);
}

/**
 * Wait for the success toast (role=status, matching `success`) or the first error
 * toast (role=alert). Returns the transaction signature from the toast's Explorer link.
 */
async function toast(page: Page, success: RegExp): Promise<string | undefined> {
  // The app's toaster region (Next's route announcer is also role=alert, so scope to it).
  const toaster = page.locator('div[aria-live="polite"][aria-relevant]');
  const ok = toaster.getByRole("status").filter({ hasText: success }).first();
  const bad = toaster.getByRole("alert").first();
  const winner = await Promise.race([
    ok.waitFor({ timeout: TX_TIMEOUT }).then(() => "ok" as const),
    bad.waitFor({ timeout: TX_TIMEOUT }).then(() => "bad" as const),
  ]).catch(() => "timeout" as const);
  if (winner === "bad") throw fail(page, `error toast: ${(await bad.innerText()).replace(/\s+/g, " ").trim()}`);
  if (winner === "timeout") throw fail(page, `no toast matching ${success} within ${TX_TIMEOUT / 1000}s`);
  const href = await ok.getByRole("link", { name: "View on Solana Explorer" }).getAttribute("href").catch(() => null);
  return href?.match(/\/tx\/([1-9A-HJ-NP-Za-km-z]+)/)?.[1];
}

async function enabled(page: Page, name: string, why: () => Promise<string>) {
  const btn = page.getByRole("button", { name, exact: true });
  const end = Date.now() + 30_000;
  while (!(await btn.isEnabled().catch(() => false))) {
    if (Date.now() > end) throw fail(page, `"${name}" stayed disabled: ${await why()}`);
    await page.waitForTimeout(500);
  }
  return btn;
}

// ---------------------------------------------------------------------------
// Flows
// ---------------------------------------------------------------------------

async function lenderFlow(browser: Browser, kp: Keypair) {
  const me = kp.publicKey;
  const context = await walletContext(browser, kp, "Bollard E2E (lender)", "__bollardE2eSignLender");
  const page = await context.newPage();

  await step("Lender connects", async () => {
    await page.goto(`${APP}/faucet`);
    await connect(page, "Bollard E2E (lender)", me);
    return { detail: `connected ${me.toBase58()} through the wallet picker`, shot: page };
  });

  await step(
    "Faucet mints test USDC",
    async () => {
      const before = await tokenBalance(me, usdcMint);
      const btn = page.getByRole("button", { name: /^Get [\d,]+ test USDC$/ });
      await btn.waitFor({ timeout: 30_000 }).catch(async () => {
        const notice = await page.getByText(/Faucet unavailable/).isVisible();
        throw fail(page, notice ? "the page says the faucet is unavailable (FAUCET_SECRET not set on the server?)" : "no faucet button");
      });
      const label = (await btn.innerText()).trim();
      const expected = BigInt(label.match(/[\d,]+/)![0].replace(/,/g, "")) * U;
      await dismissToasts(page);
      await btn.click();
      let signature: string | undefined;
      try {
        signature = await toast(page, /Minted [\d,]+ test USDC to your wallet/);
      } catch (e) {
        // One mint per wallet per hour: a rerun within the hour is not a UI failure.
        const msg = e instanceof Error ? e.message : String(e);
        if (/Faucet limit reached/.test(msg) && before >= DEPOSIT * BigInt(2)) {
          throw Object.assign(new Skip(`faucet cooldown (${msg.replace(/^error toast: /, "")}); wallet already holds ${usd(before)}`), { page });
        }
        throw e;
      }
      const after = await until(() => tokenBalance(me, usdcMint), (v) => v >= before + expected, `USDC ${usd(before)} + ${usd(expected)}`);
      await uiShows(page, page, `${grouped(after, 2)} test USDC in this wallet`, "the wallet balance");
      return { detail: `USDC ${usd(before)} -> ${usd(after)} on-chain and on the page`, signature, shot: page };
    },
    ["Lender connects"],
  );

  for (const t of [
    { name: "Fender", symbol: "bfUSDC", query: "?tranche=fender", mint: fenderMint },
    { name: "Senior", symbol: "blUSDC", query: "", mint: seniorMint },
  ]) {
    await step(
      `Deposit into ${t.name}`,
      async () => {
        await page.goto(`${APP}/lend${t.query}`);
        await connect(page, "Bollard E2E (lender)", me);
        await page.getByRole("heading", { name: `Deposit into ${t.name}` }).waitFor({ timeout: 30_000 });
        const [usdc0, shares0] = await Promise.all([tokenBalance(me, usdcMint), tokenBalance(me, t.mint)]);
        if (usdc0 < DEPOSIT) throw fail(page, `wallet holds only ${usd(usdc0)} test USDC`);
        await page.getByLabel("Amount", { exact: true }).fill(usd(DEPOSIT));
        const btn = await enabled(page, `Deposit into ${t.name}`, async () =>
          (await page.locator("main").innerText()).match(/(The program would reject[^\n]*|You hold[^\n]*)/)?.[0] ?? "unknown",
        );
        await dismissToasts(page);
        await btn.click();
        const signature = await toast(page, new RegExp(`Deposited 20\\.00 USDC into ${t.name} for [\\d,.]+ ${t.symbol}`));
        const shares1 = await until(() => tokenBalance(me, t.mint), (v) => v > shares0, `${t.symbol} above ${usd(shares0)}`);
        const usdc1 = await until(() => tokenBalance(me, usdcMint), (v) => v === usdc0 - DEPOSIT, `USDC ${usd(usdc0)} - 20`);
        await uiShows(page, page, grouped(shares1, 2), `"Your position" ${t.symbol}`);
        await uiShows(page, page, grouped(usdc1, 2), `"Your position" test USDC`);
        return { detail: `${t.symbol} ${usd(shares0)} -> ${usd(shares1)}, USDC ${usd(usdc0)} -> ${usd(usdc1)}`, signature, shot: page };
      },
      ["Lender connects"],
    );
  }

  for (const t of [
    { name: "Fender", symbol: "bfUSDC", query: "?tranche=fender", mint: fenderMint },
    { name: "Senior", symbol: "blUSDC", query: "", mint: seniorMint },
  ]) {
    await step(
      `Redeem ${t.name}`,
      async () => {
        await page.goto(`${APP}/lend${t.query}`);
        await connect(page, "Bollard E2E (lender)", me);
        await page.getByRole("tab", { name: "redeem", exact: true }).click();
        await page.getByRole("heading", { name: `Redeem from ${t.name}` }).waitFor({ timeout: 30_000 });
        const [usdc0, shares0] = await Promise.all([tokenBalance(me, usdcMint), tokenBalance(me, t.mint)]);
        if (shares0 < REDEEM) throw fail(page, `wallet holds only ${usd(shares0)} ${t.symbol}`);
        await page.getByLabel("Shares to redeem", { exact: true }).fill(usd(REDEEM));
        const btn = await enabled(page, `Redeem ${t.symbol}`, async () =>
          (await page.locator("main").innerText()).match(/(The program would reject[^\n]*|You hold[^\n]*)/)?.[0] ?? "unknown",
        );
        await dismissToasts(page);
        await btn.click();
        const signature = await toast(page, new RegExp(`Redeemed 5\\.00 ${t.symbol} for [\\d,.]+ USDC`));
        const shares1 = await until(() => tokenBalance(me, t.mint), (v) => v === shares0 - REDEEM, `${t.symbol} ${usd(shares0)} - 5`);
        const usdc1 = await until(() => tokenBalance(me, usdcMint), (v) => v > usdc0, `USDC above ${usd(usdc0)}`);
        await uiShows(page, page, grouped(shares1, 2), `"Your position" ${t.symbol}`);
        return { detail: `${t.symbol} ${usd(shares0)} -> ${usd(shares1)}, USDC ${usd(usdc0)} -> ${usd(usdc1)} (paid ${usd(usdc1 - usdc0)})`, signature, shot: page };
      },
      [`Deposit into ${t.name}`],
    );
  }

  await context.close();
}

async function deskFlow(browser: Browser, kp: Keypair) {
  const me = kp.publicKey;
  const desk = DEVNET.desks.find((d) => d.borrower.equals(me));
  if (!desk) throw new Error(`${me.toBase58()} is not a demo desk borrower in devnet.json`);
  const context = await walletContext(browser, kp, `Bollard E2E (${desk.label})`, "__bollardE2eSignDesk");
  const page = await context.newPage();
  const consoleFor = () => page.getByRole("article", { name: desk.label });
  let principalBefore = BigInt(0);

  await step(`${desk.label} connects`, async () => {
    await page.goto(`${APP}/borrow`);
    await connect(page, `Bollard E2E (${desk.label})`, me);
    await consoleFor().getByText("Your line").waitFor({ timeout: 30_000 });
    return { detail: `connected ${me.toBase58()}; the borrow console shows ${desk.label} as "Your line"`, shot: page };
  });

  await step(
    `${desk.label} draws`,
    async () => {
      const c = consoleFor();
      await c.getByRole("tab", { name: "Draw", exact: true }).click();
      const [usdc0, line0] = await Promise.all([tokenBalance(desk.drawWallet, usdcMint), lineNumbers(desk.line)]);
      principalBefore = line0.principal;
      await c.getByLabel("Draw amount").fill(usd(DRAW));
      const btn = await enabled(page, "Draw", async () => (await c.innerText()).match(/Check \d+ fails:[^\n]*/)?.[0] ?? "no failing check shown");
      await dismissToasts(page);
      await btn.click();
      const signature = await toast(page, new RegExp(`Drew 10\\.00 USDC from ${desk.label}`));
      const line1 = await until(() => lineNumbers(desk.line), (l) => l.principal === line0.principal + DRAW, `principal ${usd(line0.principal)} + 10`);
      const usdc1 = await until(() => tokenBalance(desk.drawWallet, usdcMint), (v) => v === usdc0 + DRAW, `draw wallet ${usd(usdc0)} + 10`);
      await uiShows(page, c, grouped(line1.principal, 0), `"Drawn"`);
      return { detail: `principal ${usd(line0.principal)} -> ${usd(line1.principal)}, draw wallet ${usd(usdc0)} -> ${usd(usdc1)}`, signature, shot: page };
    },
    [`${desk.label} connects`],
  );

  await step(
    `${desk.label} repays`,
    async () => {
      const c = consoleFor();
      await c.getByRole("tab", { name: "Repay", exact: true }).click();
      // Repay the draw plus the interest accrued up to now. Interest keeps accruing until
      // the transaction lands, so principal ends a hair above where it started, and the
      // 0-decimal "Drawn" figure on the demo pages does not change.
      const [usdc0, line0, now] = await Promise.all([tokenBalance(me, usdcMint), lineNumbers(desk.line), clusterTime()]);
      const interest = line0.interestOwed + poolMath.accrued(line0.principal, line0.rateBps, Math.max(0, now - line0.lastAccrual));
      const target = line0.principal - principalBefore;
      const amount = interest + (target > BigInt(0) ? target : BigInt(0));
      await c.getByLabel("Repay amount").fill(usd(amount));
      await c.getByText("Principal paid").waitFor();
      const btn = await enabled(page, "Repay", async () => (await c.innerText()).match(/This wallet holds[^\n]*/)?.[0] ?? "unknown");
      await dismissToasts(page);
      await btn.click();
      const signature = await toast(page, new RegExp(`Repaid [\\d,.]+ USDC on ${desk.label}`));
      const usdc1 = await until(() => tokenBalance(me, usdcMint), (v) => v === usdc0 - amount, `wallet ${usd(usdc0)} - ${usd(amount)}`);
      const line1 = await until(() => lineNumbers(desk.line), (l) => l.principal < line0.principal, `principal below ${usd(line0.principal)}`);
      const drift = line1.principal - principalBefore;
      if (drift < BigInt(0) || drift > U) throw fail(page, `principal ${usd(line1.principal)} is not back near ${usd(principalBefore)}`);
      await uiShows(page, c, grouped(line1.principal, 0), `"Drawn"`);
      return {
        detail: `repaid ${usd(amount)} (interest ${usd(interest)}); principal ${usd(line0.principal)} -> ${usd(line1.principal)}, wallet ${usd(usdc0)} -> ${usd(usdc1)}`,
        signature,
        shot: page,
      };
    },
    [`${desk.label} draws`],
  );

  await context.close();
}

async function main(): Promise<number> {
  mkdirSync(ART, { recursive: true });
  const lender = loadKeypair(LENDER_KEY);
  const deskKey = loadKeypair(DESK_KEY);
  console.log(`e2e against ${APP} · RPC ${RPC}`);
  console.log(`lender ${lender.publicKey.toBase58()} · desk ${deskKey.publicKey.toBase58()}`);

  const up = await fetch(`${APP}/faucet`).then((r) => r.ok).catch(() => false);
  if (!up) {
    console.error(`${APP}/faucet did not answer. Start the web app first (see the header of this file).`);
    return 2;
  }

  const browser = await chromium.launch({ channel: "chrome", headless: process.env.E2E_HEADED !== "1" });
  try {
    await lenderFlow(browser, lender);
    await deskFlow(browser, deskKey);
  } finally {
    await browser.close();
  }

  const summary = { base: APP, rpc: RPC, finishedAt: new Date().toISOString(), results, pageErrors, signatures: signLog.length };
  writeFileSync(path.join(ART, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log("\n" + results.map((r) => `${r.status.toUpperCase().padEnd(4)} ${r.step}`).join("\n"));
  if (pageErrors.length) console.log(`\npage errors:\n${pageErrors.join("\n")}`);
  return results.some((r) => r.status === "fail") ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
