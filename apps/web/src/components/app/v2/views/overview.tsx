"use client";

import Link from "next/link";
import { useMemo } from "react";
import { v2 } from "@bollard/sdk";
import { useLineRowsV2, useMarketV2, usePoolSnapshot, type MarketV2 } from "@/lib/app/v2/hooks";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { fmtBps, fmtRatioBps, fmtUsdc, fmtUsdcCompact, usdcFloat } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { StateChip, type LineStateName } from "@/components/ui/state-chip";
import { Page, PageHeader } from "../../page-frame";
import { StatePlate } from "../../states";
import { OverviewSkeleton } from "../../skeletons";
import { Cell, DemoDeskBadge, Grid, Notice, Panel, Rows, Stat, TextLink, cx } from "../../primitives";
import { CapitalStack, LoadBar, TrancheLegend } from "../../viz";
import { Tick, fmtFloat2 } from "../../timers";
import { MarketGateV2, PoolStrip } from "../gate";
import { ActivityFeedV2, HistoryPanel } from "../activity";
import { EpochBar, PriceTag } from "../viz";
import { stateNameV2 } from "../lines";

export function OverviewViewV2() {
  const { choice } = usePoolChoice();
  const market = useMarketV2(choice!);
  return (
    <Page>
      <PageHeader title="Pool" aside={<PoolStrip market={market} />}>
        One pool of test {market.config.stable.symbol} lends to fictional devnet demo desks. Lenders hold Senior, paid first and exiting by
        epoch, or Fender, which takes losses first. Collateral can be the stable or SOL priced by Pyth. Every figure is read from Solana devnet.
      </PageHeader>
      <MarketGateV2 market={market} skeleton={<OverviewSkeleton />}>
        {() => <Body market={market} />}
      </MarketGateV2>
    </Page>
  );
}

function Body({ market }: { market: MarketV2 }) {
  const pool = market.pool!;
  const snap = usePoolSnapshot(pool)!;
  const rows = useLineRowsV2(market.lines, pool, market.assets);
  const { href } = usePoolChoice();
  const p = snap.pool;
  const sym = pool.symbols.stable;
  const ZERO = BigInt(0);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    market.lines?.forEach((l) => m.set(l.numbers.state, (m.get(l.numbers.state) ?? 0) + 1));
    return m;
  }, [market.lines]);
  const belowBuffer = snap.cashAboveBuffer < ZERO;
  const valueF = usdcFloat(snap.poolValue);
  const sol = pool.prices[0];
  const queued = snap.committedShares + snap.cancellableShares;

  return (
    <div className="flex flex-col gap-6">
      {p.pausedDeposits || p.pausedDraws ? (
        <Notice tone="warn" title={`${[p.pausedDeposits && "Deposits", p.pausedDraws && "Draws"].filter(Boolean).join(" and ")} paused`}>
          The Guardian or Risk Council paused them. Redemptions, claims and repayments still work.
        </Notice>
      ) : null}

      <section className="border border-seam bg-slab" aria-label="Pool value and tranches">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="flex flex-col gap-5 p-5 sm:p-6 lg:border-r lg:border-seam">
            <Stat
              size="xl"
              label="Pool value"
              unit={sym}
              value={<Tick value={valueF} exact={fmtUsdc(snap.poolValue)} format={fmtFloat2} />}
              sub="Booked cash, less fees and cash set aside for filled Senior redemptions, plus what lines owe and seized collateral at its mark, less booked losses."
            />
            <Rows
              rows={[
                ["Cash booked in the vault", fmtUsdc(p.cash)],
                ["Set aside for Senior claims", p.pendingPayouts > ZERO ? `−${fmtUsdc(p.pendingPayouts)}` : "0.00"],
                ["Protocol fees held", p.feesOwed > ZERO ? `−${fmtUsdc(p.feesOwed)}` : "0.00"],
                ["Principal out", fmtUsdc(p.totalPrincipalOut)],
                ["Interest receivable", fmtUsdc(p.interestReceivable)],
                ["Seized collateral, marked", p.recoveryValue > ZERO ? fmtUsdc(p.recoveryValue) : "0.00"],
                ["Expected loss booked", p.expectedLoss > ZERO ? <span key="el" className="text-breach">−{fmtUsdc(p.expectedLoss)}</span> : "0.00"],
              ]}
            />
          </div>
          <div className="flex flex-col justify-between gap-2 border-t border-seam p-5 sm:p-6 lg:border-t-0">
            <div>
              <p className="label mb-1">Capital stack</p>
              <CapitalStack senior={snap.seniorValue} fender={snap.fenderValue} minFenderBps={p.minFenderBps} />
            </div>
            <TrancheLegend
              senior={snap.seniorValue}
              fender={snap.fenderValue}
              seniorNav={snap.seniorNav}
              fenderNav={snap.fenderNav}
              fenderShareBps={snap.fenderShareBps}
              seniorTargetBps={p.seniorTargetBps}
              seniorSymbol={pool.symbols.senior}
              fenderSymbol={pool.symbols.fender}
            />
          </div>
        </div>
      </section>

      <Grid className="sm:grid-cols-2 lg:grid-cols-4">
        <Cell className="flex flex-col gap-4">
          <Stat label="Utilization" value={fmtBps(snap.utilizationBps)} sub={`${fmtUsdcCompact(p.totalPrincipalOut)} lent of ${fmtUsdcCompact(snap.poolValue)}`} />
          <LoadBar value={usdcFloat(p.totalPrincipalOut)} max={valueF} label="Utilization" />
        </Cell>
        <Cell className="flex flex-col gap-4">
          <Stat
            label="Free cash"
            value={fmtUsdcCompact(snap.freeCash)}
            tone={belowBuffer ? "warn" : undefined}
            sub={belowBuffer ? `Below the ${fmtBps(p.bufferBps, 0)} buffer` : `${fmtUsdcCompact(snap.liquidity)} can leave and keep the ${fmtBps(p.bufferBps, 0)} buffer`}
          />
          <LoadBar value={usdcFloat(snap.freeCash)} max={valueF} tone={belowBuffer ? "warn" : "ink"} mark={{ at: usdcFloat(snap.bufferRequired), label: "buffer" }} label="Free cash against the buffer" />
        </Cell>
        <Cell className="flex flex-col gap-4">
          <Stat
            label="Subordination"
            value={fmtRatioBps(snap.fenderShareBps)}
            tone={snap.subordinationOk ? undefined : "warn"}
            sub={snap.subordinationOk ? `Fender share; minimum ${fmtBps(p.minFenderBps, 0)}` : `Under the ${fmtBps(p.minFenderBps, 0)} minimum: Senior deposits blocked`}
          />
          <LoadBar value={(snap.fenderShareBps ?? 0) / 100} max={100} tone={snap.subordinationOk ? "rope" : "warn"} mark={{ at: p.minFenderBps / 100, label: "minimum" }} label="Fender share of pool value" />
        </Cell>
        <Cell className="flex flex-col gap-3">
          <Stat
            label="Senior queue"
            value={fmtUsdcCompact(queued)}
            unit="shares"
            sub={queued > ZERO ? `${fmtUsdcCompact(snap.committedShares)} committed, ${fmtUsdcCompact(snap.cancellableShares)} cancellable` : "Nothing queued"}
          />
          <EpochBar endsAt={p.epochEndsAt} length={p.epochLength} id={p.epochId} />
        </Cell>
      </Grid>

      <Grid className="sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Cell className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="label">Collateral this pool accepts</p>
            <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
              {(market.assets ?? []).map((a) => (
                <li key={a.mintKey} className="text-[0.86rem]">
                  <span className="font-medium">{a.symbol}</span>{" "}
                  <span className="num text-[0.74rem] text-steel">
                    {a.par ? "at par" : "Pyth"}, haircut {fmtBps(a.numbers.haircutBps, 0)}, max {fmtBps(a.numbers.maxShareBps, 0)} of a line
                    {a.numbers.enabled ? "" : ", not enabled"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <TextLink href={href(appPath("/lookthrough"))} className="text-[0.84rem]">
            Registry and seized collateral
          </TextLink>
        </Cell>
        <Cell>
          <p className="label mb-2">SOL price the program reads</p>
          <PriceTag price={sol} maxAge={p.maxPriceAge} />
        </Cell>
      </Grid>

      <Panel title="History" meta="From the pool's transactions">
        <HistoryPanel market={market} />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Panel
          title="Lines"
          meta={<TextLink href={href(appPath("/lookthrough"))} className="normal-case tracking-normal">Full risk in Lookthrough</TextLink>}
          bodyClassName="p-0"
        >
          {!rows ? (
            <p className="px-4 py-6 text-[0.86rem] text-steel">{market.linesState.status === "error" ? "Lines could not be read. Retrying." : "Reading lines…"}</p>
          ) : rows.length === 0 ? (
            <div className="p-4">
              <StatePlate title="No lines yet">
                <p>Desks apply on chain from the Borrow page; the Risk Council approves applications through a Squads proposal.</p>
              </StatePlate>
            </div>
          ) : (
            <>
              <ul className="flex flex-wrap gap-1.5 border-b border-seam px-4 py-2.5">
                {v2.LINE_STATES.filter((s) => counts.get(s)).map((s) => (
                  <li key={s} className="inline-flex items-center gap-1.5">
                    <StateChip state={v2.lineStateLabel(s) as LineStateName} />
                    <span className="num text-[0.75rem]">{counts.get(s)}</span>
                  </li>
                ))}
              </ul>
              <ul className="divide-y divide-seam">
                {rows.map(({ view, fig }) => (
                  <li key={view.key}>
                    <Link
                      href={href(appPath(`/lines/${view.id}`))}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 hover:bg-concrete/60 sm:grid-cols-[minmax(0,1.2fr)_auto_minmax(0,1fr)_auto]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[0.95rem] font-medium">{view.label}</span>
                        <DemoDeskBadge className="mt-1" />
                      </span>
                      <StateChip state={stateNameV2(view)} />
                      <SwlStamp value={fmtUsdc(fig.line.limit, 0)} unit={sym} className="hidden justify-self-start text-ink sm:inline-flex" />
                      <span className="col-span-2 flex items-baseline justify-between gap-4 sm:col-span-1 sm:block sm:text-right">
                        <span className="num block text-[0.9rem]">{fmtUsdc(fig.line.principal, 0)}</span>
                        <span className={cx("num block text-[0.7rem]", fig.ratioBps !== null && fig.ratioBps < fig.line.minCollateralBps ? "text-warn" : "text-steel")}>
                          drawn, {fig.value === null ? "price stale" : fig.ratioBps === null ? "no debt" : `${fmtRatioBps(fig.ratioBps)} collateral value`}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
        <Panel title="Recent activity" meta="Pool transactions">
          <ActivityFeedV2 market={market} address={pool.address} limit={25} max={10} empty="No pool transactions found yet." />
        </Panel>
      </div>
    </div>
  );
}
