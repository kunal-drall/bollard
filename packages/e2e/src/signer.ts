/**
 * Node-side signing for the injected test wallet. Loads a demo keypair from keys/
 * (never prints it) and signs only transactions that this wallet pays for and that
 * call Bollard or the standard programs it needs, so a stray page script cannot get
 * it to sign anything else.
 */
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PROGRAM_ID } from "@bollard/sdk";

const ALLOWED_PROGRAMS = new Set<string>([
  PROGRAM_ID.toBase58(),
  TOKEN_PROGRAM_ID.toBase58(),
  ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(),
  "11111111111111111111111111111111", // System
  "ComputeBudget111111111111111111111111111111",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
]);

export function loadKeypair(file: string): Keypair {
  const bytes = JSON.parse(readFileSync(file, "utf8")) as number[];
  if (!Array.isArray(bytes) || bytes.length !== 64) throw new Error(`${file} is not a 64-byte keypair file`);
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

export interface SignRecord {
  at: string;
  programs: string[];
}

/** A function for `exposeFunction`: base64 wire transaction in, signed base64 out. */
export function makeSigner(kp: Keypair, log: SignRecord[]) {
  return async (b64: string): Promise<string> => {
    const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
    const keys = tx.message.staticAccountKeys;
    if (!keys[0]?.equals(kp.publicKey)) throw new Error("Refusing to sign: this wallet is not the fee payer.");
    const programs: string[] = [];
    for (const ix of tx.message.compiledInstructions) {
      const pid: PublicKey | undefined = keys[ix.programIdIndex];
      if (!pid || !ALLOWED_PROGRAMS.has(pid.toBase58())) {
        throw new Error(`Refusing to sign: instruction calls ${pid?.toBase58() ?? "a lookup-table program"}.`);
      }
      programs.push(pid.toBase58());
    }
    tx.sign([kp]);
    log.push({ at: new Date().toISOString(), programs });
    return Buffer.from(tx.serialize()).toString("base64");
  };
}
