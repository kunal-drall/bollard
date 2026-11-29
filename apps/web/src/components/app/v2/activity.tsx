"use client";

import { useMemo, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import type { PublicKey } from "@solana/web3.js";
import type { MarketV2 } from "@/lib/app/v2/hooks";
import { useProgramV2 } from "@/lib/app/v2/hooks";
import { describeEventV2, fetchActivityV2, fetchPoolHistory, type ActivityPage, type EventToneV2, type PoolHistory } from "@/lib/app/v2/history";
import { symbolFor } from "@/lib/app/v2/models";
import { useQuery } from "@/lib/app/store";
import { explainReadError } from "@/lib/app/errors";
import { fmtBps, fmtTime, shortAddr } from "@/lib/app/format";
import { Btn, ExplorerLink, Skel, cx } from "../primitives";
import { LineChart, type ChartSeries } from "./viz";

const dot: Record<EventToneV2, string> = { neutral: "bg-steel", ok: "bg-ok", warn: "bg-warn", breach: "bg-breach", rope: "bg-rope" };

/** Name resolvers for events: line labels, asset symbols and decimals. */
export function useEventContext(market: MarketV2) {
  return useMemo(() => {
    const names = new Map<string, string>();
    market.lines?.forEach((l) => names.set(l.key, l.label));
    const decimals = new Map<string, number>();
    market.assets?.forEach((a) => decimals.set(a.mintKey, a.decimals));
    return {
      lineName: (addr: string) => names.get(addr) ?? `line ${shortAddr(addr)}`,
      symbol: (mint: string) => symbolFor(market.config, mint),
      stable: market.config.stable.symbol,
      decimals: (mint: string) => decimals.get(mint) ?? 6,
    };
  }, [market.lines, market.assets, market.config]);
}

/** bollard_v2 events from recent transactions touching `address`, newest first, each linked to Explorer. */
export function ActivityFeedV2({
  market,
  address,
  limit = 25,
  max = 12,
  empty = "No program activity on this account yet.",
  filter,
}: {
  market: MarketV2;
  address: PublicKey;
  limit?: number;
  max?: number;
  empty?: string;
  filter?: (name: string) => boolean;
}) {
  const { connection } = useConnection();
  const program = useProgramV2();
  const ctx = useEventContext(market);
  const state = useQuery<ActivityPage>(`v2:activity:${address.toBase58()}:${limit}`, () => fetchActivityV2(connection, program, address, limit), {
    interval: 60_000,
  });
  if (state.status === "loading") {
    return (
      <ul className="divide-y divide-seam" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="flex flex-col gap-2 py-3">
            <Skel w="40%" h={10} />
            <Skel w="85%" h={12} />
          </li>
        ))}
      </ul>
    );
  }
  if (state.status === "error") return <p className="py-3 text-[0.85rem] text-steel">History unavailable: {explainReadError(state.error)}</p>;
  const rows = (state.data?.items ?? []).flatMap((item) =>
    item.events.filter((ev) => !filter || filter(ev.name)).map((ev, i) => ({ item, i, d: describeEventV2(ev, ctx) })),
  );
  if (!rows.length) return <p className="py-3 text-[0.86rem] text-steel">{empty}</p>;
  return (
    <ul className="divide-y divide-seam">
      {rows.slice(0, max).map(({ item, i, d }) => (
        <li key={`${item.signature}:${i}`} className="grid grid-cols-[0.5rem_minmax(0,1fr)] gap-x-3 py-3">
          <span aria-hidden className={cx("mt-[0.45rem] h-1.5 w-1.5 rounded-full", dot[d.tone])} />
          <div className="min-w-0">
            <p className="text-[0.86rem] leading-snug break-words text-ink">{d.text}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-steel">
              <span>{d.kind}</span>
              <span className="normal-case tracking-normal">{fmtTime(item.blockTime)}</span>
              <ExplorerLink sig={item.signature} className="normal-case tracking-normal" />
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const WINDOWS = [100, 300, 1000] as const;

/**
 * NAV and utilization history, rebuilt from the pool's own transactions. The
 * window is the most recent 100, 300 or 1,000 pool transactions (the public RPC
 * is rate-limited, so the larger windows take a while).
 */
export function HistoryPanel({ market }: { market: MarketV2 }) {
  const { connection } = useConnection();
  const program = useProgramV2();
  const [limit, setLimit] = useState<(typeof WINDOWS)[number]>(100);
  const pool = market.pool!;
  const state = useQuery<PoolHistory>(`v2:history:${pool.address.toBase58()}:${limit}`, () => fetchPoolHistory(connection, program, pool, limit), {
    interval: 120_000,
  });
  const h = state.data;
  const symbols = pool.symbols;

  const navSeries: ChartSeries[] = useMemo(() => {
    if (!h) return [];
    const of = (tranche: 0 | 1) => h.nav.filter((p) => p.tranche === tranche).map((p) => ({ t: p.t, y: p.nav }));
    return [
      { key: "senior", label: `Senior ${symbols.senior}`, color: "var(--ink)", mode: "points", points: of(0) },
      { key: "fender", label: `Fender ${symbols.fender}`, color: "var(--rope)", mode: "points", points: of(1) },
    ];
  }, [h, symbols]);
  const utilSeries: ChartSeries[] = useMemo(() => {
    if (!h) return [];
    return [
      {
        key: "util",
        label: "Lent out",
        color: "var(--rope)",
        mode: "step",
        points: h.book.filter((p) => p.utilizationBps !== null).map((p) => ({ t: p.t, y: (p.utilizationBps ?? 0) / 100 })),
      },
    ];
  }, [h]);

  const navPoints = navSeries.reduce((a, s) => a + s.points.length, 0);
  const span = h && h.book.length > 1 ? `${fmtTime(h.book[0]!.t)} to now` : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[0.84rem] leading-relaxed text-steel">
          {h ? (
            <>
              {h.page.items.length} pool transactions with events{span ? `, ${span}` : ""}.{" "}
              {h.page.items.at(-1)?.events.some((e) => e.name === "poolInitialized")
                ? "That reaches back to the pool's creation."
                : h.page.exhausted
                  ? "This RPC has no older transactions for the pool."
                  : "Older history is not loaded."}
              {!h.page.complete ? " The devnet RPC rate-limited part of the window, so the series starts at the first unread transaction." : ""}
            </>
          ) : state.status === "error" ? (
            <>History unavailable: {explainReadError(state.error)}</>
          ) : (
            "Reading the pool's transactions…"
          )}
        </p>
        <div role="group" aria-label="History window" className="flex border border-seam">
          {WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={limit === w}
              onClick={() => setLimit(w)}
              className={cx("px-2.5 py-1 font-mono text-[0.64rem] uppercase tracking-[0.08em]", limit === w ? "bg-ink text-concrete" : "text-steel hover:text-ink")}
            >
              Last {w.toLocaleString("en-US")}
            </button>
          ))}
        </div>
      </div>
      {!h ? (
        state.status === "error" ? (
          <Btn variant="secondary" size="sm" onClick={state.refetch}>
            Retry
          </Btn>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2" aria-busy="true">
            <Skel h={180} />
            <Skel h={180} />
          </div>
        )
      ) : (
        <div className={cx("grid gap-8 lg:grid-cols-2", state.fetching && "opacity-70")}>
          <section aria-labelledby="nav-h" className="min-w-0">
            <h3 id="nav-h" className="mb-3 text-[0.9rem] font-medium">
              NAV per share
            </h3>
            {navPoints > 2 ? (
              <LineChart
                series={navSeries}
                format={(v) => v.toFixed(4)}
                caption="Each point is a price the program used: a deposit (amount ÷ shares minted), a Fender redemption (payout ÷ shares burned) or a processed Senior epoch (Senior value ÷ supply). The last point is today's NAV from the pool account."
              />
            ) : (
              <p className="border border-dashed border-seam px-4 py-6 text-[0.84rem] leading-relaxed text-steel">
                No deposits, Fender redemptions or processed epochs in this window yet, so there is no traded NAV to plot. Today&apos;s NAV is Senior{" "}
                <span className="num text-ink">{navSeries[0]?.points.at(-1)?.y.toFixed(6) ?? "–"}</span>, Fender{" "}
                <span className="num text-ink">{navSeries[1]?.points.at(-1)?.y.toFixed(6) ?? "–"}</span>.
              </p>
            )}
          </section>
          <section aria-labelledby="util-h" className="min-w-0">
            <h3 id="util-h" className="mb-3 text-[0.9rem] font-medium">
              Utilization
            </h3>
            {utilSeries[0]!.points.length > 1 ? (
              <LineChart
                series={utilSeries}
                format={(v) => `${v.toFixed(1)}%`}
                yMin={0}
                caption={`Principal out ÷ (principal out + free cash), after every pool transaction. Rebuilt exactly by walking back from the pool account: each deposit, redemption, claim, draw, repayment, seizure and sale is undone in turn.${
                  h.consistent ? "" : " The walk stopped early because a transaction in the window could not be read."
                } Now ${fmtBps(h.book.at(-1)?.utilizationBps ?? null)}.`}
              />
            ) : (
              <p className="border border-dashed border-seam px-4 py-6 text-[0.84rem] leading-relaxed text-steel">No lending activity in this window yet.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
