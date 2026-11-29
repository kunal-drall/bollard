import { PublicKey } from "@solana/web3.js";
import raw from "../config/devnet-v2.json";
import type { PoolAssetRef } from "./valuation";

/** A fictional devnet demo desk (written by `packages/scripts/src/v2/setup.ts`). */
export interface DeskConfigV2 {
  /** Display label, e.g. "Desk Hazel". Always shown as a devnet demo desk. */
  label: string;
  lineId: number;
  line: string;
  /** The LineApplication the line was approved from. */
  application: string | null;
  borrower: string;
  drawWallet: string;
  /** Whether the Harbormaster posts attestations for this line. */
  attest: boolean;
  /** Why the Harbormaster does not attest (when `attest` is false). */
  reason: string | null;
  /** What the setup did to this desk, for the demo copy (e.g. "healthy", "margin call"). */
  scenario: string;
}

export interface AssetConfigV2 {
  symbol: string;
  mint: string;
  /** CollateralAsset PDA. */
  asset: string;
  recoveryVault: string;
  tokenProgram: string;
  decimals: number;
  /** Hex Pyth feed id, all zeros for par. */
  feedId: string;
  /** PriceUpdateV2 account to pass (null for par). */
  priceAccount: string | null;
  haircutBps: number;
  maxShareBps: number;
}

export interface ShareTokenConfig {
  name: string;
  symbol: string;
  uri: string;
}

export interface PoolConfigV2 {
  /** Stable key, e.g. "usdc" or "usdg". */
  key: string;
  label: string;
  stable: { symbol: string; name: string; mint: string; tokenProgram: string; decimals: number };
  pool: string;
  cashVault: string;
  seniorMint: string;
  fenderMint: string;
  seniorEscrow: string;
  fenderEscrow: string;
  fenderTokenProgram: string;
  fenderGated: boolean;
  shares: { senior: ShareTokenConfig; fender: ShareTokenConfig };
  assets: AssetConfigV2[];
  desks: DeskConfigV2[];
}

/** Shape of `src/config/devnet-v2.json`. Everything but the constants is null/empty until setup runs. */
export interface DevnetV2ConfigJson {
  cluster: "devnet";
  rpcUrl: string;
  programId: string;
  setupAt: string | null;
  deployer: string | null;
  council: {
    program: string;
    multisig: string;
    vault: string;
    vaultIndex: number;
    threshold: number;
    timeLock: number;
    members: string[];
  } | null;
  harbormaster: string | null;
  guardian: string | null;
  faucetAuthority: string | null;
  credentials: {
    program: string;
    issuer: string;
    name: string;
    credential: string;
    lenderSchema: string;
    lenderSchemaName: string;
    professionalSchema: string;
    professionalSchemaName: string;
  } | null;
  fenderAllowlist: {
    tokenAclProgram: string;
    gateProgram: string;
    list: string;
    listAuthority: string;
  } | null;
  oracle: {
    receiver: string;
    feeds: Record<string, { feedId: string; account: string }>;
  };
  pools: PoolConfigV2[];
  note: string;
}

export const DEVNET_V2_CONFIG = raw as DevnetV2ConfigJson;

const pk = (s: string | null | undefined) => (s ? new PublicKey(s) : null);

/** The PoolAssetRef list `valuationAccounts` and `defaultAccounts` take, from a pool's config entry. */
export function poolAssetRefs(pool: PoolConfigV2): PoolAssetRef[] {
  return pool.assets.map((a) => ({
    mint: new PublicKey(a.mint),
    asset: new PublicKey(a.asset),
    feedId: a.feedId,
    priceAccount: pk(a.priceAccount),
    tokenProgram: new PublicKey(a.tokenProgram),
    recoveryVault: new PublicKey(a.recoveryVault),
    decimals: a.decimals,
  }));
}

/** Devnet v2 deployment. `ready` is false (and `pools` empty) until the setup script has run. */
export const DEVNET_V2 = {
  cluster: "devnet" as const,
  rpcUrl: DEVNET_V2_CONFIG.rpcUrl,
  programId: new PublicKey(DEVNET_V2_CONFIG.programId),
  ready: DEVNET_V2_CONFIG.pools.length > 0,
  setupAt: DEVNET_V2_CONFIG.setupAt,
  council: DEVNET_V2_CONFIG.council
    ? {
        ...DEVNET_V2_CONFIG.council,
        program: new PublicKey(DEVNET_V2_CONFIG.council.program),
        multisig: new PublicKey(DEVNET_V2_CONFIG.council.multisig),
        vault: new PublicKey(DEVNET_V2_CONFIG.council.vault),
        members: DEVNET_V2_CONFIG.council.members.map((m) => new PublicKey(m)),
      }
    : null,
  harbormaster: pk(DEVNET_V2_CONFIG.harbormaster),
  guardian: pk(DEVNET_V2_CONFIG.guardian),
  faucetAuthority: pk(DEVNET_V2_CONFIG.faucetAuthority),
  credentials: DEVNET_V2_CONFIG.credentials
    ? {
        ...DEVNET_V2_CONFIG.credentials,
        program: new PublicKey(DEVNET_V2_CONFIG.credentials.program),
        issuer: new PublicKey(DEVNET_V2_CONFIG.credentials.issuer),
        credential: new PublicKey(DEVNET_V2_CONFIG.credentials.credential),
        lenderSchema: new PublicKey(DEVNET_V2_CONFIG.credentials.lenderSchema),
        professionalSchema: new PublicKey(DEVNET_V2_CONFIG.credentials.professionalSchema),
      }
    : null,
  fenderAllowlist: DEVNET_V2_CONFIG.fenderAllowlist
    ? {
        tokenAclProgram: new PublicKey(DEVNET_V2_CONFIG.fenderAllowlist.tokenAclProgram),
        gateProgram: new PublicKey(DEVNET_V2_CONFIG.fenderAllowlist.gateProgram),
        list: new PublicKey(DEVNET_V2_CONFIG.fenderAllowlist.list),
        listAuthority: new PublicKey(DEVNET_V2_CONFIG.fenderAllowlist.listAuthority),
      }
    : null,
  pools: DEVNET_V2_CONFIG.pools,
};

/** The configured pool for a stable key ("usdc", "usdg") or pool address. */
export function poolConfigV2(keyOrAddress: string): PoolConfigV2 | null {
  return DEVNET_V2_CONFIG.pools.find((p) => p.key === keyOrAddress || p.pool === keyOrAddress) ?? null;
}

/** The demo desk for a line address across every v2 pool (null if not a seeded desk). */
export function deskForLineV2(line: PublicKey | string): (DeskConfigV2 & { pool: string }) | null {
  const key = typeof line === "string" ? line : line.toBase58();
  for (const p of DEVNET_V2_CONFIG.pools) {
    const d = p.desks.find((x) => x.line === key);
    if (d) return { ...d, pool: p.pool };
  }
  return null;
}
