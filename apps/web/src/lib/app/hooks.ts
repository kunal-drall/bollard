import { useMemo } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "@bollard/sdk";
import { CONFIGURED_POOL, DEVNET_GENESIS, POLL } from "./config";
import { readProgram } from "./program";
import { useQuery, type QueryState } from "./store";
import {
  fetchChanges,
  fetchLines,
  fetchPoolBundle,
  fetchPositions,
  rolesOf,
  type ChangeView,
  type LineView,
  type PoolBundle,
  type Positions,
  type Role,
} from "./models";
import { fetchActivity, type ActivityItem } from "./activity";

export function useProgram() {
  const { connection } = useConnection();
  return useMemo(() => readProgram(connection), [connection]);
}

/** The RPC's genesis hash, to tell devnet from any other cluster. */
export function useGenesis() {
  const { connection } = useConnection();
  return useQuery<string>("chain:genesis", () => connection.getGenesisHash(), { interval: 0, staleMs: Infinity });
}

export function useProgramDeployed(enabled = true) {
  const { connection } = useConnection();
  return useQuery<boolean>(
    enabled ? "program:deployed" : null,
    async () => !!(await connection.getAccountInfo(PROGRAM_ID, "confirmed"))?.executable,
    { interval: POLL.program },
  );
}

/** Pool address from config, or the first Pool account the program owns. */
export function usePoolAddress(): { address: PublicKey | null; state: (QueryState<string | null> & { refetch: () => void }) | null } {
  const program = useProgram();
  const discovered = useQuery<string | null>(
    CONFIGURED_POOL ? null : "pool-discover",
    async () => {
      const all = await program.account.pool.all();
      if (!all.length) return null;
      return all.map((p) => p.publicKey.toBase58()).sort()[0];
    },
    { interval: POLL.program },
  );
  const fromDiscovery = discovered.data ? discovered.data : null;
  const address = useMemo(
    () => CONFIGURED_POOL ?? (fromDiscovery ? new PublicKey(fromDiscovery) : null),
    [fromDiscovery],
  );
  return { address, state: CONFIGURED_POOL ? null : discovered };
}

export function usePoolBundle(address: PublicKey | null) {
  const { connection } = useConnection();
  const program = useProgram();
  return useQuery<PoolBundle | null>(
    address ? `pool:${address.toBase58()}` : null,
    () => fetchPoolBundle(connection, program, address!),
    { interval: POLL.pool },
  );
}

export function useLines(address: PublicKey | null) {
  const program = useProgram();
  return useQuery<LineView[]>(address ? `lines:${address.toBase58()}` : null, () => fetchLines(program, address!), {
    interval: POLL.lines,
  });
}

export function useChanges(address: PublicKey | null) {
  const program = useProgram();
  return useQuery<ChangeView[]>(address ? `changes:${address.toBase58()}` : null, () => fetchChanges(program, address!), {
    interval: POLL.changes,
  });
}

export function usePositions(pool: PoolBundle | null | undefined) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const key = pool && publicKey ? `positions:${pool.address.toBase58()}:${publicKey.toBase58()}` : null;
  return useQuery<Positions>(key, () => fetchPositions(connection, pool!, publicKey!), { interval: POLL.positions });
}

export function useActivity(address: PublicKey | null, limit = 15) {
  const { connection } = useConnection();
  const program = useProgram();
  return useQuery<ActivityItem[]>(
    address ? `activity:${address.toBase58()}:${limit}` : null,
    () => fetchActivity(connection, program, address!, limit),
    { interval: POLL.activity },
  );
}

export type MarketPhase = "loading" | "rpc-error" | "wrong-network" | "not-deployed" | "no-pool" | "ready";

export interface Market {
  phase: MarketPhase;
  error: unknown;
  poolAddress: PublicKey | null;
  pool: PoolBundle | undefined;
  poolState: QueryState<PoolBundle | null>;
  lines: LineView[] | undefined;
  linesState: QueryState<LineView[]>;
  changes: ChangeView[] | undefined;
  changesState: QueryState<ChangeView[]>;
  refetch: () => void;
}

/**
 * Everything most pages need, fetched in parallel (no waterfall): network check,
 * program check, the pool bundle, its lines and its pending changes. The phase
 * tells the page which designed state to show.
 */
export function useMarket(): Market {
  const genesis = useGenesis();
  const { address, state: discovery } = usePoolAddress();
  const poolState = usePoolBundle(address);
  // Only needed to explain a missing pool; an existing pool proves the program is deployed.
  const program = useProgramDeployed(!poolState.data);
  const linesState = useLines(address);
  const changesState = useChanges(address);

  let phase: MarketPhase = "loading";
  let error: unknown = undefined;
  if (genesis.data && genesis.data !== DEVNET_GENESIS) phase = "wrong-network";
  else if (poolState.data) phase = "ready";
  else if (poolState.status === "success" && poolState.data === null) phase = program.data === false ? "not-deployed" : "no-pool";
  else if (program.status === "success" && program.data === false) phase = "not-deployed";
  else if (discovery && discovery.status === "success" && discovery.data === null) phase = "no-pool";
  else if (poolState.status === "error" || program.status === "error" || discovery?.status === "error") {
    phase = "rpc-error";
    error = poolState.error ?? program.error ?? discovery?.error;
  }

  const refetch = () => {
    genesis.refetch();
    program.refetch();
    discovery?.refetch();
    poolState.refetch();
    linesState.refetch();
    changesState.refetch();
  };

  return {
    phase,
    error,
    poolAddress: address,
    pool: poolState.data ?? undefined,
    poolState,
    lines: linesState.data,
    linesState,
    changes: changesState.data,
    changesState,
    refetch,
  };
}

/** The connected wallet's roles on this pool (Risk Council, Guardian, Harbormaster). */
export function useRoles(pool: PoolBundle | undefined): Role[] {
  const { publicKey } = useWallet();
  return useMemo(() => rolesOf(pool, publicKey), [pool, publicKey]);
}
