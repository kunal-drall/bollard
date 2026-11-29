"use client";

import { useMemo } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { v2 } from "@bollard/sdk";
import { DEVNET_GENESIS, RPC_URL } from "../config";
import { clusterNow, useQuery, type QueryState } from "../store";
import { readProgramV2 } from "./program";
import {
  assetMap,
  fetchApplications,
  fetchAssetsV2,
  fetchChangesV2,
  fetchEpochs,
  fetchLinesV2,
  fetchPoolBundleV2,
  fetchPositionsV2,
  lineFiguresV2,
  poolSnapshot,
  priceBook,
  rolesV2,
  type ApplicationView,
  type AssetView,
  type ChangeViewV2,
  type EpochView,
  type LineFiguresV2,
  type LineViewV2,
  type PoolBundleV2,
  type PositionsV2,
  type RoleV2,
} from "./models";
import type { PoolChoice } from "./pools";

/** Polling intervals (ms) for v2 reads. The pool read carries the Pyth prices, so it polls a little faster than v1. */
export const POLL_V2 = {
  pool: 15_000,
  assets: 60_000,
  lines: 30_000,
  applications: 30_000,
  changes: 30_000,
  epochs: 60_000,
  positions: 20_000,
  program: 60_000,
} as const;

/** Local validators have their own genesis; let a localhost RPC through for development. */
const LOCAL_RPC = /localhost|127\.0\.0\.1/.test(RPC_URL);

export function useProgramV2() {
  const { connection } = useConnection();
  return useMemo(() => readProgramV2(connection), [connection]);
}

function useGenesisV2() {
  const { connection } = useConnection();
  return useQuery<string>("chain:genesis", () => connection.getGenesisHash(), { interval: 0, staleMs: Infinity });
}

function useProgramV2Deployed(enabled: boolean) {
  const { connection } = useConnection();
  return useQuery<boolean>(
    enabled ? "v2:program:deployed" : null,
    async () => !!(await connection.getAccountInfo(v2.PROGRAM_ID_V2, "confirmed"))?.executable,
    { interval: POLL_V2.program },
  );
}

export type MarketPhaseV2 = "loading" | "rpc-error" | "wrong-network" | "not-deployed" | "no-pool" | "ready";

export interface MarketV2 {
  phase: MarketPhaseV2;
  error: unknown;
  choice: PoolChoice;
  config: v2.PoolConfigV2;
  pool: PoolBundleV2 | undefined;
  poolState: QueryState<PoolBundleV2 | null>;
  assets: AssetView[] | undefined;
  assetsState: QueryState<AssetView[]>;
  lines: LineViewV2[] | undefined;
  linesState: QueryState<LineViewV2[]>;
  changes: ChangeViewV2[] | undefined;
  changesState: QueryState<ChangeViewV2[]>;
  applications: ApplicationView[] | undefined;
  applicationsState: QueryState<ApplicationView[]>;
  refetch: () => void;
}

/**
 * Everything a v2 page needs, fetched in parallel: network check, program check,
 * the pool bundle (with prices), its assets, lines, applications and changes.
 */
export function useMarketV2(choice: PoolChoice): MarketV2 {
  const config = choice.config!;
  const { connection } = useConnection();
  const program = useProgramV2();
  const genesis = useGenesisV2();
  const poolState = useQuery<PoolBundleV2 | null>(`v2:pool:${config.pool}`, () => fetchPoolBundleV2(connection, program, config), {
    interval: POLL_V2.pool,
  });
  const deployed = useProgramV2Deployed(!poolState.data);
  const assetsState = useQuery<AssetView[]>(`v2:assets:${config.pool}`, () => fetchAssetsV2(program, config), { interval: POLL_V2.assets });
  const linesState = useQuery<LineViewV2[]>(`v2:lines:${config.pool}`, () => fetchLinesV2(program, config), { interval: POLL_V2.lines });
  const changesState = useQuery<ChangeViewV2[]>(`v2:changes:${config.pool}`, () => fetchChangesV2(program, config), {
    interval: POLL_V2.changes,
  });
  const applicationsState = useQuery<ApplicationView[]>(`v2:apps:${config.pool}`, () => fetchApplications(program, config), {
    interval: POLL_V2.applications,
  });

  let phase: MarketPhaseV2 = "loading";
  let error: unknown = undefined;
  if (genesis.data && genesis.data !== DEVNET_GENESIS && !LOCAL_RPC) phase = "wrong-network";
  else if (poolState.data && assetsState.data) phase = "ready";
  else if (poolState.status === "success" && poolState.data === null) phase = deployed.data === false ? "not-deployed" : "no-pool";
  else if (deployed.status === "success" && deployed.data === false) phase = "not-deployed";
  else if (poolState.status === "error" || assetsState.status === "error" || deployed.status === "error") {
    phase = "rpc-error";
    error = poolState.error ?? assetsState.error ?? deployed.error;
  }

  const refetch = () => {
    genesis.refetch();
    deployed.refetch();
    poolState.refetch();
    assetsState.refetch();
    linesState.refetch();
    changesState.refetch();
    applicationsState.refetch();
  };

  return {
    phase,
    error,
    choice,
    config,
    pool: poolState.data ?? undefined,
    poolState,
    assets: assetsState.data,
    assetsState,
    lines: linesState.data,
    linesState,
    changes: changesState.data,
    changesState,
    applications: applicationsState.data,
    applicationsState,
    refetch,
  };
}

export function useEpochs(config: v2.PoolConfigV2) {
  const program = useProgramV2();
  return useQuery<EpochView[]>(`v2:epochs:${config.pool}`, () => fetchEpochs(program, config), { interval: POLL_V2.epochs });
}

export function usePositionsV2(pool: PoolBundleV2 | undefined) {
  const { connection } = useConnection();
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const key = pool && publicKey ? `v2:positions:${pool.address.toBase58()}:${publicKey.toBase58()}` : null;
  return useQuery<PositionsV2>(key, () => fetchPositionsV2(connection, program, pool!, publicKey!), { interval: POLL_V2.positions });
}

export function useRolesV2(pool: PoolBundleV2 | undefined): RoleV2[] {
  const { publicKey } = useWallet();
  return useMemo(() => rolesV2(pool, publicKey), [pool, publicKey]);
}

export interface LineRowV2 {
  view: LineViewV2;
  fig: LineFiguresV2;
}

/** Valuation inputs for the pool: assets by mint and the prices `read_price` accepts now. */
export function useValuationInputs(pool: PoolBundleV2 | undefined, assets: AssetView[] | undefined) {
  return useMemo(() => {
    if (!pool || !assets) return undefined;
    return { assets: assetMap(assets), prices: priceBook(pool) };
  }, [pool, assets]);
}

/** Every line's figures at cluster time, recomputed when a read lands. */
export function useLineRowsV2(lines: LineViewV2[] | undefined, pool: PoolBundleV2 | undefined, assets: AssetView[] | undefined): LineRowV2[] | undefined {
  const inputs = useValuationInputs(pool, assets);
  return useMemo(() => {
    if (!lines || !pool || !inputs) return undefined;
    const now = clusterNow();
    return lines.map((view) => ({ view, fig: lineFiguresV2(view, pool, inputs.assets, inputs.prices, now) }));
  }, [lines, pool, inputs]);
}

export function usePoolSnapshot(pool: PoolBundleV2 | undefined) {
  return useMemo(() => (pool ? poolSnapshot(pool, clusterNow()) : undefined), [pool]);
}
