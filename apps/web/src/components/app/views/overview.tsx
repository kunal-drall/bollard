"use client";

import Link from "next/link";
import { useMemo } from "react";
import { LINE_STATES, lineStateLabel } from "@bollard/sdk";
import { useActivity, useMarket, type Market } from "@/lib/app/hooks";
import { useLineRows, usePoolFigures } from "@/lib/app/derived";
import { fmtBps, fmtRatioBps, fmtUsdc, fmtUsdcCompact, usdcFloat } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { StateChip, type LineStateName } from "@/components/ui/state-chip";
import { Page, PageHeader, ReadStamp } from "../page-frame";
import { MarketGate, StatePlate } from "../states";
import { OverviewSkeleton } from "../skeletons";
import { Cell, DemoDeskBadge, Grid, Notice, Panel, Rows, Stat, TextLink, cx } from "../primitives";
import { CapitalStack, LoadBar, TrancheLegend } from "../viz";
import { Tick, fmtFloat2 } from "../timers";
import { ActivityFeed } from "../activity-feed";
import { stateName } from "../lines-table";

export function OverviewView() {
  const market = useMarket();
  return (
    <Page>
      <PageHeader
        title="Pool"
        aside={<ReadStamp updatedAt={market.poolState.updatedAt} stale={!!market.poolState.error} fetching={market.poolState.fetching} />}
      >
        One pool of test USDC lends to vetted trading desks. Lenders hold Senior, which is paid first, or Fender, which
        takes losses first. Every figure here is read from Solana devnet.
      </PageHeader>
      <MarketGate market={market} skeleton={<OverviewSkeleton />}>
        {() => <OverviewBody market={market} />}
      </MarketGate>
    </Page>
  );
}

function OverviewBody({ market }: { market: Market }) {
  const pool = market.pool!;
  const snap = usePoolFigures(pool)!;
  const rows = useLineRows(market.lines, pool);
  const activity = useActivity(pool.address, 15);
  const p = snap.pool;

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    market.lines?.forEach((l) => m.set(l.numbers.state, (m.get(l.numbers.state) ?? 0) + 1));
    return m;
  }, [market.lines]);

  const belowBuffer = snap.cashAboveBuffer < BigInt(0);
  const poolValueF = usdcFloat(snap.poolValue);

  return (
    <div className="flex flex-col gap-6">
      {p.pausedDeposits || p.pausedDraws ? (
        <Notice tone="warn" title={`${[p.pausedDeposits && "Deposits", p.pausedDraws && "Draws"].filter(Boolean).join(" and ")} paused`}>
          The Guardian or Risk Council has paused {p.pausedDeposits && p.pausedDraws ? "deposits and draws" : p.pausedDeposits ? "deposits" : "draws"}. Redemptions and
          repayments still work.
        </Notice>
      ) : null}

      <section className="border border-seam bg-slab" aria-label="Pool value and tranches">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="flex flex-col gap-5 p-5 sm:p-6 lg:border-r lg:border-seam">
            <Stat
              size="xl"
              label="Pool value"
              unit="USDC"
              value={<Tick value={poolValueF} exact={fmtUsdc(snap.poolValue)} format={fmtFloat2} />}
              sub="Cash in the vault plus what lines owe, less protocol fees and booked losses."
            />
            <Rows
              rows={[
                ["Cash in vault", fmtUsdc(snap.cash)],
                ["Principal out", fmtUsdc(p.totalPrincipalOut)],
                ["Interest receivable", fmtUsdc(p.interestReceivable)],
                ["Protocol fees held", `−${fmtUsdc(p.feesOwed)}`],
                ["Expected loss booked", p.expectedLoss > BigInt(0) ? <span className="text-breach">−{fmtUsdc(p.expectedLoss)}</span> : "0.00"],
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
            />
          </div>
        </div>
      </section>

      <Grid className="sm:grid-cols-2 lg:grid-cols-4">
        <Cell className="flex flex-col gap-4">
          <Stat label="Utilization" value={fmtBps(snap.utilizationBps)} sub={`${fmtUsdcCompact(p.totalPrincipalOut)} lent of ${fmtUsdcCompact(snap.poolValue)}`} />
          <LoadBar value={usdcFloat(p.totalPrincipalOut)} max={poolValueF} label="Utilization" />
        </Cell>
        <Cell className="flex flex-col gap-4">
          <Stat
            label="Free cash"
            value={fmtUsdcCompact(snap.freeCash)}
            tone={belowBuffer ? "warn" : undefined}
            sub={belowBuffer ? `Below the ${fmtBps(p.bufferBps, 0)} buffer of ${fmtUsdcCompact(snap.bufferRequired)}` : `Buffer ${fmtUsdcCompact(snap.bufferRequired)} (${fmtBps(p.bufferBps, 0)}) must stay`}
          />
          <LoadBar
            value={usdcFloat(snap.freeCash)}
            max={poolValueF}
            tone={belowBuffer ? "warn" : "ink"}
            mark={{ at: usdcFloat(snap.bufferRequired), label: "buffer" }}
            label="Free cash against the buffer"
          />
        </Cell>
        <Cell className="flex flex-col gap-4">
          <Stat
            label="Subordination"
            value={fmtRatioBps(snap.fenderShareBps)}
            tone={snap.subordinationOk ? undefined : "warn"}
            sub={snap.subordinationOk ? `Fender share; minimum ${fmtBps(p.minFenderBps, 0)}` : `Under the ${fmtBps(p.minFenderBps, 0)} minimum: Senior deposits blocked`}
          />
          <LoadBar
            value={(snap.fenderShareBps ?? 0) / 100}
            max={100}
            tone={snap.subordinationOk ? "rope" : "warn"}
            mark={{ at: p.minFenderBps / 100, label: "minimum" }}
            label="Fender share of pool value"
          />
        </Cell>
        <Cell className="flex flex-col gap-3">
          <Stat label="Credit lines" value={String(market.lines?.length ?? "–")} sub="By state" />
          <ul className="flex flex-wrap gap-1.5">
            {LINE_STATES.filter((s) => counts.get(s)).map((s) => (
              <li key={s} className="inline-flex items-center gap-1.5">
                <StateChip state={lineStateLabel(s) as LineStateName} />
                <span className="num text-[0.75rem]">{counts.get(s)}</span>
              </li>
            ))}
            {market.lines && market.lines.length === 0 ? <li className="text-[0.82rem] text-steel">None opened yet</li> : null}
          </ul>
        </Cell>
      </Grid>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Panel title="Lines" meta={<TextLink href={appPath("/lookthrough")} className="normal-case tracking-normal">Full risk in Lookthrough</TextLink>} bodyClassName="p-0">
          {!rows ? (
            <p className="px-4 py-6 text-[0.86rem] text-steel">{market.linesState.status === "error" ? "Lines could not be read. Retrying." : "Reading lines…"}</p>
          ) : rows.length === 0 ? (
            <div className="p-4">
              <StatePlate title="No lines yet">
                <p>The Risk Council opens lines for vetted desks. On devnet, the seed script opens three fictional demo desks.</p>
              </StatePlate>
            </div>
          ) : (
            <ul className="divide-y divide-seam">
              {rows.map(({ view, fig }) => (
                <li key={view.key}>
                  <Link
                    href={appPath(`/lines/${view.id}`)}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 hover:bg-concrete/60 sm:grid-cols-[minmax(0,1.2fr)_auto_minmax(0,1fr)_auto]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[0.95rem] font-medium">{view.label}</span>
                      <DemoDeskBadge className="mt-1" />
                    </span>
                    <StateChip state={stateName(view)} />
                    <SwlStamp value={fmtUsdc(fig.line.limit, 0)} className="hidden justify-self-start text-ink sm:inline-flex" />
                    <span className="col-span-2 flex items-baseline justify-between gap-4 sm:col-span-1 sm:block sm:text-right">
                      <span className="num block text-[0.9rem]">{fmtUsdc(fig.line.principal, 0)}</span>
                      <span className={cx("num block text-[0.7rem]", fig.ratioBps !== null && fig.ratioBps < fig.line.minCollateralBps ? "text-warn" : "text-steel")}>
                        drawn, {fig.ratioBps === null ? "no debt" : `${fmtRatioBps(fig.ratioBps)} collateral`}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Recent activity" meta="Pool transactions">
          <ActivityFeed state={activity} lines={market.lines} max={10} empty="No pool transactions found yet." />
        </Panel>
      </div>
    </div>
  );
}
