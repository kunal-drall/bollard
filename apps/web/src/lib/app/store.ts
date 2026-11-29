/**
 * A small shared query cache for chain reads.
 *
 * - One entry per key, shared by every component that asks for it (dedup).
 * - Each subscriber states a polling interval; the entry polls at the shortest
 *   one while anyone is subscribed, and stops when nobody is.
 * - Polling pauses while the tab is hidden and catches up when it is shown.
 * - `invalidate(prefix)` refetches matching entries after a transaction lands.
 *
 * Deliberately tiny: no new dependency, and calm on the public devnet RPC.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

export type QueryStatus = "loading" | "success" | "error";

export interface QueryState<T> {
  data: T | undefined;
  /** Last error. With `status: "success"` it means the data shown is stale. */
  error: unknown;
  status: QueryStatus;
  /** ms since epoch of the last successful fetch. */
  updatedAt: number;
  fetching: boolean;
}

interface Entry {
  state: QueryState<unknown>;
  listeners: Set<() => void>;
  intervals: Map<number, number>;
  fetcher?: () => Promise<unknown>;
  inflight?: Promise<void>;
  again?: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

const IDLE: QueryState<never> = { data: undefined, error: undefined, status: "loading", updatedAt: 0, fetching: false };
const entries = new Map<string, Entry>();
let nextSubId = 1;

function entry(key: string): Entry {
  let e = entries.get(key);
  if (!e) {
    e = { state: IDLE, listeners: new Set(), intervals: new Map() };
    entries.set(key, e);
  }
  return e;
}

function emit(e: Entry, patch: Partial<QueryState<unknown>>) {
  e.state = { ...e.state, ...patch };
  e.listeners.forEach((l) => l());
}

function minInterval(e: Entry): number {
  let m = Infinity;
  e.intervals.forEach((v) => {
    if (v > 0 && v < m) m = v;
  });
  return m;
}

function schedule(key: string) {
  const e = entry(key);
  if (e.timer) clearTimeout(e.timer);
  e.timer = undefined;
  const every = minInterval(e);
  if (!e.listeners.size) return;
  // One-shot queries still retry after a failure; polling ones back off while erroring.
  if (every === Infinity && !e.state.error) return;
  const delay = every === Infinity ? 30_000 : e.state.error ? Math.min(every * 2, 120_000) : every;
  e.timer = setTimeout(() => {
    e.timer = undefined;
    if (typeof document !== "undefined" && document.hidden) {
      schedule(key);
      return;
    }
    void run(key);
  }, delay);
}

function run(key: string): Promise<void> {
  const e = entry(key);
  if (!e.fetcher) return Promise.resolve();
  if (e.inflight) {
    e.again = true;
    return e.inflight;
  }
  emit(e, { fetching: true });
  const fetcher = e.fetcher;
  e.inflight = fetcher()
    .then(
      (data) => emit(e, { data, error: undefined, status: "success", updatedAt: Date.now(), fetching: false }),
      (error) => {
        if (process.env.NODE_ENV !== "production") console.warn(`[bollard] ${key}:`, error);
        emit(e, { error, status: e.state.data === undefined ? "error" : "success", fetching: false });
      },
    )
    .finally(() => {
      e.inflight = undefined;
      if (e.again) {
        e.again = false;
        void run(key);
      } else schedule(key);
    });
  return e.inflight;
}

/** Refetch every subscribed entry whose key starts with one of `prefixes`; mark the rest stale. */
export function invalidate(...prefixes: string[]) {
  entries.forEach((e, key) => {
    if (!prefixes.some((p) => key.startsWith(p))) return;
    if (e.listeners.size) void run(key);
    else e.state = { ...e.state, updatedAt: 0 };
  });
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    entries.forEach((e, key) => {
      const every = minInterval(e);
      if (e.listeners.size && every !== Infinity && Date.now() - e.state.updatedAt > every) void run(key);
    });
  });
}

/**
 * Subscribe to a shared query. `key: null` disables it (returns the idle loading state).
 * `interval: 0` fetches once (and on invalidate).
 */
export function useQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  opts: { interval?: number; staleMs?: number } = {},
): QueryState<T> & { refetch: () => void } {
  const interval = opts.interval ?? 0;
  const staleMs = opts.staleMs ?? (interval || 60_000);
  const ref = useRef(fetcher);
  useEffect(() => {
    ref.current = fetcher;
  });

  const subscribe = useCallback(
    (cb: () => void) => {
      if (!key) return () => {};
      const e = entry(key);
      const id = nextSubId++;
      e.listeners.add(cb);
      e.intervals.set(id, interval);
      if (!e.fetcher) e.fetcher = () => ref.current();
      const fresh = e.state.status === "success" && Date.now() - e.state.updatedAt < staleMs;
      if (!fresh && !e.inflight) queueMicrotask(() => void run(key));
      else schedule(key);
      return () => {
        e.listeners.delete(cb);
        e.intervals.delete(id);
        if (!e.listeners.size && e.timer) {
          clearTimeout(e.timer);
          e.timer = undefined;
        } else schedule(key);
      };
    },
    [key, interval, staleMs],
  );

  const state = useSyncExternalStore(
    subscribe,
    () => (key ? (entry(key).state as QueryState<T>) : IDLE),
    () => IDLE,
  );
  const refetch = useCallback(() => {
    if (key) void run(key);
  }, [key]);
  return { ...state, refetch };
}

// ---------------------------------------------------------------------------
// Cluster clock. The program compares against the cluster's Clock sysvar, which
// can drift from this machine's clock; every timer in the app uses cluster time.
// ---------------------------------------------------------------------------

let clockOffset = 0;
let clockKnown = false;

/** Record the cluster's unix time as read from the Clock sysvar. */
export function setClusterClock(unix: number) {
  clockOffset = unix - Date.now() / 1000;
  clockKnown = true;
}

/** Cluster unix seconds now (best estimate). */
export function clusterNow(): number {
  return Math.floor(Date.now() / 1000 + clockOffset);
}

/** A wall-clock timestamp (ms) on the cluster clock (seconds). */
export function clusterFromWall(ms: number): number {
  return Math.floor(ms / 1000 + clockOffset);
}

export function clusterClockKnown(): boolean {
  return clockKnown;
}

const tickListeners = new Set<() => void>();
let tick = 0;
let ticker: ReturnType<typeof setInterval> | undefined;

const getTick = () => tick;
const getServerTick = () => 0;

function subscribeTick(cb: () => void) {
  tickListeners.add(cb);
  if (!ticker) {
    tick = clusterNow();
    ticker = setInterval(() => {
      const t = clusterNow();
      if (t !== tick) {
        tick = t;
        tickListeners.forEach((l) => l());
      }
    }, 500);
  }
  return () => {
    tickListeners.delete(cb);
    if (!tickListeners.size && ticker) {
      clearInterval(ticker);
      ticker = undefined;
    }
  };
}

/**
 * Cluster time in seconds, re-rendering once a second. Use it only in small leaf
 * components (countdowns, freshness timers, the live checklist). Returns 0 on the server.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribeTick, getTick, getServerTick);
}
