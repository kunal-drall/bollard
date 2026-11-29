// Demo lender credentials for the bollard_v2 pools (Solana Attestation Service).
//
// This is a DEMO ISSUER, NOT KYC. It checks nothing about who you are: any
// devnet wallet that asks gets the credential, so the v2 deposit gating can be
// tried end to end. The credential is named "Bollard demo issuer (not KYC)" on chain.
//
// POST { "wallet": "<address>", "schema": "lender" | "professional" }
//   lender:       the "verified lender" attestation Senior deposits require.
//   professional: the "professional investor" attestation Fender deposits require,
//                 plus the wallet's entry on the gated Fender allowlist (Token ACL gate).
// Returns a transaction the issuer key has signed as the attestation signer (and as
// the allowlist authority). The wallet signs it as fee payer and pays the rent of
// the accounts it creates (about 0.003 SOL), so the issuer key never pays.
// GET returns the issuer, the credential and the schemas.
//
// Env: SAS_ISSUER_SECRET  base58 (or JSON byte array) secret of keys/v2/sas-issuer.json.
//                         Server-only. Never logged.
//      RPC_URL            optional server RPC (falls back to NEXT_PUBLIC_RPC_URL, then devnet).
import { connection as requestTime, type NextRequest } from "next/server";
import { Keypair, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";
import { v2 } from "@bollard/sdk";
import { clientIp, errorText, isMainnetRpc, json, serverConnection } from "../_lib/server";

export const maxDuration = 20;

/** Demo credentials last a year, like the ones the setup script issued. */
const TTL_SECONDS = 365 * 86_400;
const WALLET_WINDOW_MS = 10 * 60 * 1000;
const WALLET_MAX = 4;
const IP_WINDOW_MS = 60 * 60 * 1000;
const IP_MAX = 30;

const NOTICE = "Demo issuer, not KYC: Bollard checks nothing about the wallet. The credential only lets devnet test deposits through the v2 gating.";

const hitsByWallet = new Map<string, number[]>();
const hitsByIp = new Map<string, number[]>();

function hit(map: Map<string, number[]>, key: string, windowMs: number, max: number, now: number): number | null {
  const list = (map.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) return Math.ceil((windowMs - (now - list[0]!)) / 1000);
  list.push(now);
  map.set(key, list);
  if (map.size > 5_000) for (const [k, ts] of map) if (!ts.some((t) => now - t < windowMs)) map.delete(k);
  return null;
}

let issuerKey: Keypair | null | undefined;

function loadIssuer(): Keypair | null {
  if (issuerKey !== undefined) return issuerKey;
  const raw = process.env.SAS_ISSUER_SECRET?.trim();
  if (!raw) return (issuerKey = null);
  try {
    const bytes = raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw) as number[]) : bs58.decode(raw);
    issuerKey = bytes.length === 64 ? Keypair.fromSecretKey(bytes) : null;
  } catch {
    issuerKey = null;
  }
  if (!issuerKey) console.error("credential: SAS_ISSUER_SECRET is set but is not a valid 64-byte secret key");
  return issuerKey;
}

type Creds = NonNullable<typeof v2.DEVNET_V2.credentials>;
type Setup = { ok: true; issuer: Keypair; creds: Creds } | { ok: false; status: number; error: string };

function setup(): Setup {
  if (isMainnetRpc()) return { ok: false, status: 503, error: "The demo credential issuer only runs on devnet." };
  const creds = v2.DEVNET_V2.credentials;
  if (!creds) return { ok: false, status: 503, error: "The v2 pools are not set up on devnet yet, so there is no credential to issue." };
  const issuer = loadIssuer();
  if (!issuer) return { ok: false, status: 503, error: "The demo credential issuer is not configured on this deployment." };
  if (!issuer.publicKey.equals(creds.issuer)) {
    console.error("credential: SAS_ISSUER_SECRET does not match the issuer in devnet-v2.json");
    return { ok: false, status: 503, error: "The demo credential issuer is misconfigured on this deployment." };
  }
  return { ok: true, issuer, creds };
}

function parseWallet(value: unknown): PublicKey | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return null;
  try {
    const key = new PublicKey(s);
    return PublicKey.isOnCurve(key.toBytes()) ? key : null;
  } catch {
    return null;
  }
}

export async function GET() {
  await requestTime();
  const s = setup();
  if (!s.ok) return json({ ok: false, ready: false, error: s.error, notice: NOTICE }, 200);
  return json({
    ok: true,
    ready: true,
    notice: NOTICE,
    issuer: s.creds.issuer.toBase58(),
    credential: s.creds.credential.toBase58(),
    name: s.creds.name,
    schemas: {
      lender: { address: s.creds.lenderSchema.toBase58(), name: s.creds.lenderSchemaName, for: "Senior deposits" },
      professional: { address: s.creds.professionalSchema.toBase58(), name: s.creds.professionalSchemaName, for: "Fender deposits" },
    },
    ttlSeconds: TTL_SECONDS,
  });
}

export async function POST(request: NextRequest) {
  const s = setup();
  if (!s.ok) return json({ ok: false, error: s.error, notice: NOTICE }, s.status);

  if (Number(request.headers.get("content-length") ?? "0") > 1_024) return json({ ok: false, error: "Request body too large." }, 413);
  let body: { wallet?: unknown; schema?: unknown } | null;
  try {
    body = (await request.json()) as { wallet?: unknown; schema?: unknown } | null;
  } catch {
    return json({ ok: false, error: 'Send JSON: { "wallet": "<address>", "schema": "lender" | "professional" }.' }, 400);
  }
  const wallet = parseWallet(body?.wallet);
  if (!wallet) return json({ ok: false, error: "That is not a valid Solana wallet address." }, 400);
  const kind = body?.schema === "professional" ? "professional" : body?.schema === "lender" ? "lender" : null;
  if (!kind) return json({ ok: false, error: 'Choose a credential: "lender" (Senior) or "professional" (Fender).' }, 400);

  const now = Date.now();
  const id = wallet.toBase58();
  const walletWait = hit(hitsByWallet, `${id}:${kind}`, WALLET_WINDOW_MS, WALLET_MAX, now);
  if (walletWait !== null) {
    return json({ ok: false, error: `Too many requests for this wallet. Try again in ${Math.ceil(walletWait / 60)} min.`, retryAfter: walletWait }, 429, {
      "retry-after": String(walletWait),
    });
  }
  const ipWait = hit(hitsByIp, clientIp(request.headers), IP_WINDOW_MS, IP_MAX, now);
  if (ipWait !== null) {
    return json({ ok: false, error: "Too many credential requests from this network. Try again later.", retryAfter: ipWait }, 429, {
      "retry-after": String(ipWait),
    });
  }

  const { issuer, creds } = s;
  const schema = kind === "lender" ? creds.lenderSchema : creds.professionalSchema;
  const attestation = v2.sasAttestationPda(creds.credential, schema, wallet);
  const allow = v2.DEVNET_V2.fenderAllowlist;
  const list = kind === "professional" && allow && allow.listAuthority.equals(issuer.publicKey) ? allow.list : null;
  const entry = list ? v2.gateWalletEntryPda(list, wallet) : null;

  const conn = serverConnection();
  try {
    const [attInfo, entryInfo] = await conn.getMultipleAccountsInfo([attestation, entry ?? PublicKey.default], "confirmed");
    const existing = attInfo ? v2.parseSasAttestation(attInfo.data) : null;
    const ixs: TransactionInstruction[] = [];
    const expiry = Math.floor(now / 1000) + TTL_SECONDS;
    if (!attInfo) {
      ixs.push(
        v2.sasCreateAttestationIx({
          payer: wallet,
          signer: issuer.publicKey,
          credential: creds.credential,
          schema,
          nonce: wallet,
          data: [1],
          expiry,
        }),
      );
    }
    if (list && !entryInfo) ixs.push(v2.gateAddWalletIx({ authority: issuer.publicKey, payer: wallet, list, wallet }));
    if (!ixs.length) {
      return json({
        ok: true,
        already: true,
        notice: NOTICE,
        attestation: attestation.toBase58(),
        expiry: existing?.expiry ?? null,
        allowlisted: list ? true : null,
      });
    }
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: wallet, blockhash, lastValidBlockHeight }).add(...ixs);
    tx.partialSign(issuer);
    return json({
      ok: true,
      already: false,
      notice: NOTICE,
      transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
      lastValidBlockHeight,
      attestation: attestation.toBase58(),
      expiry: attInfo ? existing?.expiry ?? null : expiry,
      issues: { attestation: !attInfo, allowlist: !!(list && !entryInfo) },
    });
  } catch (e) {
    console.error("credential: request failed:", errorText(e));
    return json({ ok: false, error: "Could not reach devnet to prepare the credential. Please try again." }, 502);
  }
}
