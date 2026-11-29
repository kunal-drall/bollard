import { PublicKey } from "@solana/web3.js";
import raw from "./config/devnet.json";

/** A fictional devnet demo desk seeded by `packages/scripts/src/seed.ts`. */
export interface DeskConfig {
  /** Display label, e.g. "Desk Alder". Always shown as a devnet demo desk. */
  label: string;
  lineId: number;
  line: string;
  borrower: string;
  drawWallet: string;
  /** Whether Harbormaster posts attestations for this line. */
  attest: boolean;
  /** Why Harbormaster does not attest (when `attest` is false). */
  reason: string | null;
}

/** Shape of `src/config/devnet.json`. Address fields are null until the seed has run. */
export interface DevnetConfigJson {
  cluster: "devnet";
  rpcUrl: string;
  programId: string;
  seededAt: string | null;
  authority: string | null;
  usdcMint: string | null;
  pool: string | null;
  cashVault: string | null;
  seniorMint: string | null;
  fenderMint: string | null;
  harbormaster: string | null;
  guardian: string | null;
  /** Test USDC mint authority used by the web faucet (keys/faucet.json). Optional for older configs. */
  faucetAuthority?: string | null;
  note: string;
  desks: DeskConfig[];
}

export const DEVNET_CONFIG = raw as DevnetConfigJson;

const pk = (s: string | null) => (s ? new PublicKey(s) : null);

/** Devnet deployment constants. `seeded` is false (and addresses null) until the seed script has run. */
export const DEVNET = {
  cluster: "devnet" as const,
  rpcUrl: DEVNET_CONFIG.rpcUrl,
  programId: new PublicKey(DEVNET_CONFIG.programId),
  seeded: DEVNET_CONFIG.pool !== null && DEVNET_CONFIG.usdcMint !== null,
  seededAt: DEVNET_CONFIG.seededAt,
  authority: pk(DEVNET_CONFIG.authority),
  usdcMint: pk(DEVNET_CONFIG.usdcMint),
  pool: pk(DEVNET_CONFIG.pool),
  cashVault: pk(DEVNET_CONFIG.cashVault),
  seniorMint: pk(DEVNET_CONFIG.seniorMint),
  fenderMint: pk(DEVNET_CONFIG.fenderMint),
  harbormaster: pk(DEVNET_CONFIG.harbormaster),
  guardian: pk(DEVNET_CONFIG.guardian),
  faucetAuthority: pk(DEVNET_CONFIG.faucetAuthority ?? null),
  desks: DEVNET_CONFIG.desks.map((d) => ({
    ...d,
    line: new PublicKey(d.line),
    borrower: new PublicKey(d.borrower),
    drawWallet: new PublicKey(d.drawWallet),
  })),
};

/** Look up the demo desk entry for a line address (null if the line is not a seeded desk). */
export function deskForLine(line: PublicKey | string): (typeof DEVNET.desks)[number] | null {
  const key = typeof line === "string" ? line : line.toBase58();
  return DEVNET.desks.find((d) => d.line.toBase58() === key) ?? null;
}

/** Solana Explorer link for a transaction or address on devnet. */
export function explorerUrl(kind: "tx" | "address", value: string, cluster = "devnet"): string {
  return `https://explorer.solana.com/${kind}/${value}?cluster=${cluster}`;
}
