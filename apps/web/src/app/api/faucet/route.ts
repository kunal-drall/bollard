// Devnet test USDC faucet.
//
// POST { "wallet": "<base58 address>" } mints 5,000 test USDC to the wallet's
// associated token account (created if missing). The faucet key pays the fee and
// the account rent. GET returns whether the faucet is ready.
//
// POST { "wallet": "...", "token": "usdg" } mints 5,000 test USDG (Token-2022) for the
// bollard_v2 USDG pool instead, once devnet-v2.json lists it. The same faucet key is
// that mint's authority. Without "token" the request is the v1 test USDC one.
//
// Env: FAUCET_SECRET  base58 (or JSON byte array) secret key of the test USDC mint
//                     authority, keys/faucet.json. Server-only. Never logged.
//      RPC_URL        optional server RPC (falls back to NEXT_PUBLIC_RPC_URL, then devnet).
//
// Limits: one request per wallet per hour and 10 per IP per hour (per server
// instance), and no mint once a wallet already holds 50,000 test USDC (on-chain).
import { connection as requestTime, type NextRequest } from "next/server";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import bs58 from "bs58";
import { DEVNET, USDC_UNIT, explorerUrl, v2 } from "@bollard/sdk";
import { clientIp, errorText, isMainnetRpc, json, serverConnection } from "../_lib/server";

export const maxDuration = 30;

const AMOUNT_USDC = 5_000;
const AMOUNT = BigInt(AMOUNT_USDC) * BigInt(USDC_UNIT);
/** No more mints once the wallet holds this much test USDC. */
const BALANCE_CAP = BigInt(50_000) * BigInt(USDC_UNIT);
const WALLET_COOLDOWN_MS = 60 * 60 * 1000;
const IP_WINDOW_MS = 60 * 60 * 1000;
const IP_MAX = 10;
/** Fee (~5,000 lamports) plus one ATA's rent (2,039,280 lamports), with headroom. */
const MIN_FAUCET_LAMPORTS = 2_100_000;

const lastByWallet = new Map<string, number>();
const hitsByIp = new Map<string, number[]>();
const inFlight = new Set<string>();

function prune(now: number) {
  if (lastByWallet.size > 5_000) {
    for (const [k, t] of lastByWallet) if (now - t > WALLET_COOLDOWN_MS) lastByWallet.delete(k);
  }
  if (hitsByIp.size > 5_000) {
    for (const [k, ts] of hitsByIp) if (!ts.some((t) => now - t < IP_WINDOW_MS)) hitsByIp.delete(k);
  }
}

let faucetKey: Keypair | null | undefined;

/** The faucet keypair from FAUCET_SECRET, or null when unset or malformed. Never logs the value. */
function loadFaucet(): Keypair | null {
  if (faucetKey !== undefined) return faucetKey;
  const raw = process.env.FAUCET_SECRET?.trim();
  if (!raw) return (faucetKey = null);
  try {
    const bytes = raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw) as number[]) : bs58.decode(raw);
    faucetKey = bytes.length === 64 ? Keypair.fromSecretKey(bytes) : null;
  } catch {
    faucetKey = null;
  }
  if (!faucetKey) console.error("faucet: FAUCET_SECRET is set but is not a valid 64-byte secret key");
  return faucetKey;
}

type Setup =
  | { ok: true; faucet: Keypair; mint: PublicKey; program: PublicKey; symbol: string; token: TokenKey }
  | { ok: false; status: number; error: string };

type TokenKey = "usdc" | "usdg";

/** The v2 test USDG mint (Token-2022), when devnet-v2.json lists the USDG pool. */
const USDG = v2.DEVNET_V2.pools.find((p) => p.key === "usdg")?.stable ?? null;

function setup(token: TokenKey = "usdc"): Setup {
  if (isMainnetRpc()) return { ok: false, status: 503, error: "The faucet only runs on devnet." };
  if (token === "usdg" && !USDG) return { ok: false, status: 503, error: "The v2 test USDG pool is not set up on devnet yet." };
  const mint = token === "usdg" ? new PublicKey(USDG!.mint) : DEVNET.usdcMint;
  const program = token === "usdg" ? new PublicKey(USDG!.tokenProgram) : TOKEN_PROGRAM_ID;
  const symbol = token === "usdg" ? USDG!.symbol : "USDC";
  if (!mint) return { ok: false, status: 503, error: "The devnet pool has not been seeded yet." };
  const faucet = loadFaucet();
  if (!faucet) return { ok: false, status: 503, error: "The faucet is not configured on this deployment." };
  if (DEVNET.faucetAuthority && !DEVNET.faucetAuthority.equals(faucet.publicKey)) {
    console.error("faucet: FAUCET_SECRET does not match the test USDC mint authority in devnet.json");
    return { ok: false, status: 503, error: "The faucet is misconfigured on this deployment." };
  }
  return { ok: true, faucet, mint, program, symbol, token };
}

function parseWallet(value: unknown): PublicKey | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return null;
  try {
    const key = new PublicKey(s);
    // Wallets are on-curve keys; PDAs and program addresses cannot sign for their tokens anyway.
    return PublicKey.isOnCurve(key.toBytes()) ? key : null;
  } catch {
    return null;
  }
}

export async function GET() {
  await requestTime();
  const s = setup();
  if (!s.ok) return json({ ok: false, ready: false, error: s.error }, 200);
  let lamports: number | null = null;
  try {
    lamports = await serverConnection().getBalance(s.faucet.publicKey, "confirmed");
  } catch (e) {
    console.error("faucet: balance check failed:", errorText(e));
  }
  return json({
    ok: true,
    ready: lamports === null ? null : lamports >= MIN_FAUCET_LAMPORTS,
    amount: AMOUNT_USDC,
    mint: s.mint.toBase58(),
    authority: s.faucet.publicKey.toBase58(),
    faucetSol: lamports === null ? null : lamports / LAMPORTS_PER_SOL,
    cooldownSeconds: WALLET_COOLDOWN_MS / 1000,
    balanceCap: Number(BALANCE_CAP / BigInt(USDC_UNIT)),
    tokens: USDG ? { usdc: { symbol: "USDC" }, usdg: { symbol: USDG.symbol, mint: USDG.mint } } : { usdc: { symbol: "USDC" } },
  });
}

export async function POST(request: NextRequest) {
  const len = Number(request.headers.get("content-length") ?? "0");
  if (len > 1_024) return json({ ok: false, error: "Request body too large." }, 413);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Send JSON: { "wallet": "<address>" }.' }, 400);
  }
  const tokenIn = (body as { token?: unknown } | null)?.token;
  if (tokenIn !== undefined && tokenIn !== "usdc" && tokenIn !== "usdg") {
    return json({ ok: false, error: 'Token must be "usdc" or "usdg".' }, 400);
  }
  const s = setup(tokenIn === "usdg" ? "usdg" : "usdc");
  if (!s.ok) return json({ ok: false, error: s.error }, s.status);
  const wallet = parseWallet((body as { wallet?: unknown } | null)?.wallet);
  if (!wallet) return json({ ok: false, error: "That is not a valid Solana wallet address." }, 400);
  // Cooldowns are per token: USDC keeps its original key so existing limits carry on.
  const id = s.token === "usdc" ? wallet.toBase58() : `${wallet.toBase58()}:${s.token}`;

  const now = Date.now();
  prune(now);
  const last = lastByWallet.get(id);
  if (last !== undefined && now - last < WALLET_COOLDOWN_MS) {
    const retryAfter = Math.ceil((WALLET_COOLDOWN_MS - (now - last)) / 1000);
    return json(
      { ok: false, error: `This wallet was funded recently. Try again in ${Math.ceil(retryAfter / 60)} min.`, retryAfter },
      429,
      { "retry-after": String(retryAfter) },
    );
  }
  const ip = clientIp(request.headers);
  const hits = (hitsByIp.get(ip) ?? []).filter((t) => now - t < IP_WINDOW_MS);
  if (hits.length >= IP_MAX) {
    const retryAfter = Math.ceil((IP_WINDOW_MS - (now - hits[0]!)) / 1000);
    return json({ ok: false, error: "Too many faucet requests from this network. Try again later.", retryAfter }, 429, {
      "retry-after": String(retryAfter),
    });
  }
  if (inFlight.has(id)) return json({ ok: false, error: "A faucet request for this wallet is already in progress." }, 429);

  const conn = serverConnection();
  const { faucet, mint, program, symbol } = s;
  const ata = getAssociatedTokenAddressSync(mint, wallet, false, program);
  inFlight.add(id);
  try {
    const [faucetLamports, ataInfo] = await Promise.all([
      conn.getBalance(faucet.publicKey, "confirmed"),
      conn.getTokenAccountBalance(ata, "confirmed").catch(() => null),
    ]);
    if (faucetLamports < MIN_FAUCET_LAMPORTS) {
      console.error(`faucet: authority ${faucet.publicKey.toBase58()} is out of devnet SOL (${faucetLamports} lamports)`);
      return json({ ok: false, error: "The faucet is out of devnet SOL. Please try again later." }, 503);
    }
    if (ataInfo && BigInt(ataInfo.value.amount) >= BALANCE_CAP) {
      return json(
        { ok: false, error: `This wallet already holds 50,000 test ${symbol} or more. That is plenty for the demo.` },
        429,
      );
    }

    const tx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(faucet.publicKey, ata, wallet, mint, program),
      createMintToInstruction(mint, ata, faucet.publicKey, AMOUNT, [], program),
    );
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.feePayer = faucet.publicKey;
    tx.sign(faucet);
    const signature = await conn.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 3 });
    const res = await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
    if (res.value.err) {
      console.error("faucet: transaction failed:", signature, JSON.stringify(res.value.err));
      return json({ ok: false, error: "The mint transaction failed on-chain.", signature }, 502);
    }

    lastByWallet.set(id, Date.now());
    hits.push(Date.now());
    hitsByIp.set(ip, hits);
    return json({
      ok: true,
      wallet: wallet.toBase58(),
      token: s.token,
      symbol,
      amount: AMOUNT_USDC,
      mint: mint.toBase58(),
      tokenAccount: ata.toBase58(),
      signature,
      explorer: explorerUrl("tx", signature),
      nextAt: new Date(Date.now() + WALLET_COOLDOWN_MS).toISOString(),
    });
  } catch (e) {
    console.error("faucet: request failed:", errorText(e));
    return json({ ok: false, error: `Could not reach devnet to mint test ${symbol}. Please try again.` }, 502);
  } finally {
    inFlight.delete(id);
  }
}
