import {
  Connection,
  Keypair,
  PublicKey,
  SendTransactionError,
  SYSVAR_CLOCK_PUBKEY,
  Transaction,
  TransactionExpiredBlockheightExceededError,
  sendAndConfirmTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { errorName, v2 } from "@bollard/sdk";
import { explorerTx } from "./env";

export interface SentTx {
  label: string;
  signature: string;
}

/** Every transaction this process sent, in order (for the final summary). */
export const sent: SentTx[] = [];

/** Turn a send/simulation failure into a readable message (program error name + last log lines). */
export function describeError(e: unknown): string {
  const parts: string[] = [];
  const msg = e instanceof Error ? e.message : String(e);
  const hex = /custom program error: (0x[0-9a-f]+)/i.exec(msg);
  if (hex) {
    const code = parseInt(hex[1]!, 16);
    parts.push(`${errorName(code) ?? v2.errorNameV2(code) ?? "error"} (${code})`);
  }
  let logs: string[] | undefined;
  if (e instanceof SendTransactionError) logs = e.logs ?? undefined;
  const anchorLine = logs?.find((l) => l.includes("AnchorError"));
  if (anchorLine) parts.push(anchorLine.replace(/^Program log: /, ""));
  if (!parts.length) parts.push(msg.split("\n")[0]!);
  return parts.join(" · ");
}

/**
 * Sign, simulate (preflight) and send one transaction, wait for `confirmed`, and
 * log `label  signature`. `payer` pays the fee; `signers` adds any other required
 * signatures. Retries twice on an expired blockhash.
 */
export async function send(
  connection: Connection,
  label: string,
  ixs: TransactionInstruction[],
  payer: Keypair,
  signers: Keypair[] = [],
): Promise<string> {
  // Sign only with keys the instructions actually require (web3.js rejects an
  // unknown signer), so callers can pass every key that *might* be needed.
  const required = new Set([
    payer.publicKey.toBase58(),
    ...ixs.flatMap((ix) => ix.keys.filter((m) => m.isSigner).map((m) => m.pubkey.toBase58())),
  ]);
  const seen = new Set<string>();
  const all = [payer, ...signers].filter((k) => {
    const id = k.publicKey.toBase58();
    if (seen.has(id) || !required.has(id)) return false;
    seen.add(id);
    return true;
  });
  for (let attempt = 1; ; attempt++) {
    const tx = new Transaction().add(...ixs);
    tx.feePayer = payer.publicKey;
    try {
      const signature = await sendAndConfirmTransaction(connection, tx, all, {
        commitment: "confirmed",
        maxRetries: 5,
      });
      sent.push({ label, signature });
      console.log(`  tx  ${label.padEnd(44)} ${signature}`);
      return signature;
    } catch (e) {
      if (e instanceof TransactionExpiredBlockheightExceededError && attempt < 3) {
        console.warn(`  ..  ${label}: blockhash expired, retrying (${attempt}/2)`);
        continue;
      }
      throw new Error(`${label} failed: ${describeError(e)}`, { cause: e });
    }
  }
}

/** The cluster's clock (`Clock::unix_timestamp`), which is what the program compares against. */
export async function clusterNow(connection: Connection): Promise<number> {
  const info = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
  if (!info || info.data.length < 40) return Math.floor(Date.now() / 1000);
  return Number(info.data.readBigInt64LE(32));
}

/** Token amount of an SPL token account, or 0 if it does not exist. */
export async function tokenBalance(connection: Connection, account: PublicKey): Promise<bigint> {
  const info = await connection.getAccountInfo(account, "confirmed");
  if (!info || !info.owner.equals(TOKEN_PROGRAM_ID) || info.data.length < 72) return BigInt(0);
  return info.data.readBigUInt64LE(64);
}

/** Mint supply, or 0 if the mint does not exist. */
export async function mintSupply(connection: Connection, mint: PublicKey): Promise<bigint> {
  const info = await connection.getAccountInfo(mint, "confirmed");
  if (!info || !info.owner.equals(TOKEN_PROGRAM_ID) || info.data.length < 44) return BigInt(0);
  return info.data.readBigUInt64LE(36);
}

export function printSentSummary(): void {
  if (!sent.length) {
    console.log("\nNo transactions sent (everything was already in place).");
    return;
  }
  console.log(`\nTransactions (${sent.length}):`);
  for (const t of sent) console.log(`  ${t.label.padEnd(44)} ${explorerTx(t.signature)}`);
}
