/**
 * Find the transaction behind a line's `last_report_hash` and check its Memo.
 *
 * The attestation transaction's block time equals the `last_attestation` the
 * program stored (both come from the cluster clock), so the signature list for
 * the line pins it down without fetching every transaction. The memo is then
 * hashed and compared with the on-chain hash, the same check the docs describe.
 */
import type { Program } from "@anchor-lang/core";
import type { Connection, PublicKey } from "@solana/web3.js";
import { MEMO_PROGRAM_ID, hashReportHex, type Bollard, type HarbormasterReport } from "@bollard/sdk";
import { useConnection } from "@solana/wallet-adapter-react";
import { useQuery } from "./store";
import { useProgram } from "./hooks";
import type { LineView } from "./models";

export interface AttestationTx {
  signature: string;
  memo: string | null;
  /** sha256(memo) equals the line's `last_report_hash`. */
  verified: boolean;
  report: HarbormasterReport | null;
}

const WINDOW = 10;

export async function findAttestation(
  connection: Connection,
  _program: Program<Bollard>,
  line: PublicKey,
  at: number,
  hashHex: string,
): Promise<AttestationTx | null> {
  let before: string | undefined;
  const candidates: string[] = [];
  const near: Array<{ sig: string; d: number }> = [];
  let fallback: AttestationTx | null = null;
  for (let page = 0; page < 5; page++) {
    const sigs = await connection.getSignaturesForAddress(line, { limit: 100, before }, "confirmed");
    if (!sigs.length) break;
    // Block time can trail the stored clock by a second or two. Take every
    // signature within the window, closest first; the memo hash check keeps it exact.
    for (const s of sigs) {
      if (!s.err && s.blockTime != null && Math.abs(s.blockTime - at) <= WINDOW) near.push({ sig: s.signature, d: Math.abs(s.blockTime - at) });
    }
    const last = sigs[sigs.length - 1];
    if ((last.blockTime != null && last.blockTime < at - WINDOW) || sigs.length < 100) break;
    before = last.signature;
  }
  candidates.push(...near.sort((a, b) => a.d - b.d).map((n) => n.sig));
  for (const signature of candidates.slice(0, 4)) {
    const tx = await connection.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    if (!tx) continue;
    let memo: string | null = null;
    for (const ix of tx.transaction.message.instructions) {
      if (ix.programId.equals(MEMO_PROGRAM_ID) && "parsed" in ix && typeof ix.parsed === "string") memo = ix.parsed;
    }
    if (!memo) continue;
    const verified = hashReportHex(memo) === hashHex;
    let report: HarbormasterReport | null = null;
    try {
      report = JSON.parse(memo) as HarbormasterReport;
    } catch {
      report = null;
    }
    if (verified) return { signature, memo, verified, report };
    // A memo for this line at this time that does not hash to the stored value is worth showing as such.
    if (!fallback && report && report.line === line.toBase58() && report.ts === at) fallback = { signature, memo, verified, report };
  }
  return fallback;
}

/** The attestation transaction for the line's current report hash (fetched once per attestation). */
export function useAttestationTx(view: LineView | undefined) {
  const { connection } = useConnection();
  const program = useProgram();
  const at = view?.numbers.lastAttestation ?? 0;
  const key = view && view.reportHash && at > 0 ? `attest:${view.key}:${at}` : null;
  return useQuery<AttestationTx | null>(key, () => findAttestation(connection, program, view!.address, at, view!.reportHash!), {
    interval: 0,
    staleMs: Infinity,
  });
}
