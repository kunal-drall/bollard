// Harbormaster status, read from chain: keeper key and balance, its most recent
// transaction, and each line's attestation freshness. No state is stored here.
//
// GET /api/harbormaster -> { ok, pool, harbormaster, keeperSol, lastTx, maxAttestationAge, lines[] }
import { connection as requestTime } from "next/server";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  DEVNET,
  decodeLabel,
  deskForLine,
  explorerUrl,
  freezeReasonKey,
  getReadonlyProgram,
  lineStateKey,
  reportHashToHex,
} from "@bollard/sdk";
import { errorText, json, serverConnection } from "../_lib/server";

export const maxDuration = 20;

/** Let the CDN serve the same answer for 15s so page loads do not hammer the RPC. */
const CACHE = { "cache-control": "public, s-maxage=15, stale-while-revalidate=45" };

export async function GET() {
  await requestTime();
  if (!DEVNET.pool) return json({ ok: false, error: "The devnet pool has not been seeded yet." }, 503);
  const pool = DEVNET.pool;
  const conn = serverConnection();
  const program = getReadonlyProgram(conn);
  try {
    const poolAcc = await program.account.pool.fetch(pool, "confirmed");
    const keeper = poolAcc.harbormaster;
    const [lamports, sigs, lines, slot] = await Promise.all([
      conn.getBalance(keeper, "confirmed"),
      conn.getSignaturesForAddress(keeper, { limit: 1 }, "confirmed"),
      program.account.line.all([{ memcmp: { offset: 8, bytes: pool.toBase58() } }]),
      conn.getSlot("confirmed"),
    ]);
    const now = (await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
    const maxAge = Number(poolAcc.maxAttestationAge.toString());
    const last = sigs[0];

    return json(
      {
        ok: true,
        now,
        pool: pool.toBase58(),
        harbormaster: keeper.toBase58(),
        keeperSol: lamports / LAMPORTS_PER_SOL,
        lastTx: last
          ? {
              signature: last.signature,
              blockTime: last.blockTime ?? null,
              ok: last.err === null,
              explorer: explorerUrl("tx", last.signature),
            }
          : null,
        maxAttestationAge: maxAge,
        lines: lines
          .sort((a, b) => a.account.id - b.account.id)
          .map(({ publicKey, account: l }) => {
            const lastAttestation = Number(l.lastAttestation.toString());
            const desk = deskForLine(publicKey);
            return {
              id: l.id,
              line: publicKey.toBase58(),
              label: decodeLabel(l.label),
              demoDesk: desk !== null,
              attested: desk ? desk.attest : null,
              notAttestedReason: desk?.reason ?? null,
              state: lineStateKey(l.state),
              frozenBy: freezeReasonKey(l.frozenBy),
              lastAttestation: lastAttestation || null,
              attestationAge: lastAttestation ? now - lastAttestation : null,
              stale: !lastAttestation || now - lastAttestation > maxAge,
              lastEquity: l.lastEquity.toString(),
              minEquity: l.minEquity.toString(),
              availFactorBps: l.availFactorBps,
              lastReportHash: lastAttestation ? reportHashToHex(l.lastReportHash) : null,
            };
          }),
      },
      200,
      CACHE,
    );
  } catch (e) {
    console.error("harbormaster status: read failed:", errorText(e));
    return json({ ok: false, error: "Could not read Harbormaster status from devnet." }, 502);
  }
}
