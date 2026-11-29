/**
 * Pipe a demo key's base58 secret into a secret store without showing it:
 *
 *   pnpm --silent --filter @bollard/scripts secret harbormaster | gh secret set HARBORMASTER_SECRET
 *   pnpm --silent --filter @bollard/scripts secret faucet | vercel env add FAUCET_SECRET production
 *   pnpm --silent --filter @bollard/scripts secret sas-issuer | vercel env add SAS_ISSUER_SECRET production
 *
 * Only keys/harbormaster.json, keys/faucet.json and keys/v2/sas-issuer.json (the v2 demo
 * credential issuer, used by /api/credential) are allowed (never the deployer key), and it
 * refuses to write to a terminal so the secret never lands on screen.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { utils } from "@anchor-lang/core";
import { KEYS_DIR, loadKeypairFile } from "./lib/env";

const ALLOWED = ["harbormaster", "faucet", "sas-issuer"] as const;
/** Key files by name, relative to KEYS_DIR. */
const FILES: Record<(typeof ALLOWED)[number], string> = {
  harbormaster: "harbormaster.json",
  faucet: "faucet.json",
  "sas-issuer": path.join("v2", "sas-issuer.json"),
};

const name = process.argv[2] ?? "";
if (!(ALLOWED as readonly string[]).includes(name)) {
  console.error(`Usage: secret <${ALLOWED.join("|")}> | <command that reads the secret from stdin>`);
  process.exit(2);
}
if (process.stdout.isTTY) {
  console.error("Refusing to print a secret key to the terminal. Pipe it into a command instead (see the file header).");
  process.exit(2);
}
const file = path.join(KEYS_DIR, FILES[name as (typeof ALLOWED)[number]]);
if (!existsSync(file)) {
  console.error(`${file} not found: run the seed (v1) or the v2 setup first.`);
  process.exit(1);
}
const kp = loadKeypairFile(file);
process.stdout.write(utils.bytes.bs58.encode(kp.secretKey));
console.error(`wrote the secret of ${name} (${kp.publicKey.toBase58()}) to stdout`);
