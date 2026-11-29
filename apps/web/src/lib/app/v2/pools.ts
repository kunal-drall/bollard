/**
 * Which pool the app shows: the live v1 demo pool, or one of the bollard_v2 pools
 * listed in `packages/sdk/src/config/devnet-v2.json`. The choice lives in the URL
 * (`?pool=usdc`) so every view can be linked. Without a parameter the app opens
 * the default pool: v1 until the v2 config lists pools, then the first v2 pool.
 * `NEXT_PUBLIC_DEFAULT_POOL` (`v1`, `usdc`, `usdg`) overrides that default.
 */
import { v2 } from "@bollard/sdk";

export type PoolVersion = 1 | 2;

export interface PoolChoice {
  /** URL key: "v1", or the v2 pool's config key ("usdc", "usdg"). */
  key: string;
  version: PoolVersion;
  /** "v1 demo pool", "v2 test USDC pool". */
  label: string;
  /** Compact form for the switcher: "v1 · USDC". */
  short: string;
  stableSymbol: string;
  config: v2.PoolConfigV2 | null;
}

export const V1_CHOICE: PoolChoice = {
  key: "v1",
  version: 1,
  label: "v1 demo pool",
  short: "v1 · USDC",
  stableSymbol: "USDC",
  config: null,
};

export const V2_POOLS: v2.PoolConfigV2[] = v2.DEVNET_V2.pools;

export const POOL_CHOICES: PoolChoice[] = [
  V1_CHOICE,
  ...V2_POOLS.map((p) => ({
    key: p.key,
    version: 2 as const,
    label: `v2 ${p.label.charAt(0).toLowerCase()}${p.label.slice(1)}`,
    short: `v2 · ${p.stable.symbol}`,
    stableSymbol: p.stable.symbol,
    config: p,
  })),
];

const envDefault = process.env.NEXT_PUBLIC_DEFAULT_POOL?.trim();

/** The pool shown when the URL names none. */
export const DEFAULT_POOL_KEY: string =
  envDefault && POOL_CHOICES.some((c) => c.key === envDefault) ? envDefault : V2_POOLS[0]?.key ?? V1_CHOICE.key;

export function choiceFor(key: string | null | undefined): PoolChoice | null {
  return POOL_CHOICES.find((c) => c.key === (key || DEFAULT_POOL_KEY)) ?? null;
}

/** `href` with the pool parameter set (omitted for the default pool). Keeps any other query. */
export function withPool(href: string, key: string): string {
  const [path, query = ""] = href.split("?");
  const q = new URLSearchParams(query);
  if (key === DEFAULT_POOL_KEY) q.delete("pool");
  else q.set("pool", key);
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path!;
}
