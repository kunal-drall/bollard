"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { freezeReasonLabel } from "@bollard/sdk";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { StateChip } from "@/components/ui/state-chip";
import { appPath } from "@/components/brand/links";
import { useActivity, useMarket, type Market } from "@/lib/app/hooks";
import { useAttestationTx } from "@/lib/app/attestation";
import { lineFigures, poolFigures, type LineView, type PoolBundle } from "@/lib/app/models";
import { clusterNow } from "@/lib/app/store";
import { fmtBps, fmtDate, fmtDuration, fmtRatioBps, fmtTime, fmtUsdc, ratioBpsOf } from "@/lib/app/format";
import { Page, ReadStamp } from "../page-frame";
import { MarketGate, StatePlate } from "../states";
import { ConsoleSkeleton } from "../skeletons";
import { CovenantChecklist } from "../checklist";
import { ActivityFeed } from "../activity-feed";
import { PendingChanges } from "../pending-changes";
import { LineStatusNotice } from "../line-console";
import { Countdown, Freshness } from "../timers";
import { CollateralGauge } from "../viz";
import { stateName } from "../lines-table";
import { Cell, DemoDeskBadge, ExplorerLink, Grid, Panel, Rows, Stat, TextLink } from "../primitives";

export function LineDetailView() {
  const params = useParams<{ id: string }>();
  const market = useMarket();
  const id = Number(params?.id);
  return (
    <Page>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <TextLink href={appPath("/lookthrough")} className="text-[0.86rem]">
          All lines in Lookthrough
        </TextLink>
        <ReadStamp updatedAt={market.linesState.updatedAt} stale={!!market.linesState.error} fetching={market.linesState.fetching} />
      </div>
      <MarketGate market={market} skeleton={<ConsoleSkeleton />}>
        {() => <LineDetailBody market={market} id={id} raw={params?.id ?? ""} />}
      </MarketGate>
    </Page>
  );
}

export function LineDetailFallback() {
  return (
    <Page>
      <ConsoleSkeleton />
    </Page>
  );
}

function LineDetailBody({ market, id, raw }: { market: Market; id: number; raw: string }) {
  const pool = market.pool!;
  if (!market.lines) return market.linesState.status === "error" ? <StatePlate tone="breach" title="Lines could not be read">The page retries on its own.</StatePlate> : <ConsoleSkeleton />;
  const view = Number.isInteger(id) ? market.lines.find((l) => l.id === id) : undefined;
  if (!view) {
    return (
      <StatePlate title={`No line #${raw} on this pool`} action={<TextLink href={appPath("/lookthrough")}>See every line</TextLink>}>
        <p>Line ids start at 0 and count up as the Risk Council opens lines. This pool has {market.lines.length}.</p>
      </StatePlate>
    );
  }
  return <LineDetail view={view} pool={pool} market={market} />;
}

function LineDetail({ view, pool, market }: { view: LineView; pool: PoolBundle; market: Market }) {
  const fig = useMemo(() => lineFigures(view, pool, clusterNow()), [view, pool]);
  const snap = useMemo(() => poolFigures(pool, clusterNow()), [pool]);
  const history = useActivity(view.address, 25);
  const n = fig.line;
  const changes = (market.changes ?? []).filter((c) => c.line.equals(view.address));

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 border-b border-seam pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="display text-[clamp(2rem,4.6vw,3rem)] font-semibold">{view.label}</h1>
            <StateChip state={stateName(view)} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.84rem] text-steel">
            <DemoDeskBadge />
            <span>
              Line #{view.id} <ExplorerLink address={view.address} />
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <SwlStamp value={fmtUsdc(n.limit, 0)} className="text-[0.85rem] text-ink" />
          <TextLink href={appPath(`/borrow?desk=${view.id}`)} className="text-[0.86rem]">
            Open in the borrower console
          </TextLink>
        </div>
      </header>

      <LineStatusNotice view={view} pool={pool} />

      <Grid className="grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <Cell>
          <Stat label="Drawn" value={fmtUsdc(n.principal, 0)} />
        </Cell>
        <Cell>
          <Stat label="Interest owed" value={fmtUsdc(n.interestOwed)} />
        </Cell>
        <Cell>
          <Stat label="Debt" value={fmtUsdc(fig.debt, 0)} />
        </Cell>
        <Cell>
          <Stat label="Collateral" value={fmtUsdc(n.collateral, 0)} />
        </Cell>
        <Cell>
          <Stat
            label="Unsecured"
            value={fmtUsdc(fig.unsecured, 0)}
            sub={snap.fenderValue > BigInt(0) ? `${fmtRatioBps(ratioBpsOf(fig.unsecured, snap.fenderValue, "up"))} of Fender` : undefined}
          />
        </Cell>
        <Cell>
          <Stat label="Available" value={fmtUsdc(fig.headroom, 0)} sub={`Factor ${fmtBps(n.availFactorBps, 0)}`} />
        </Cell>
      </Grid>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Collateral ratio">
            <CollateralGauge ratioBps={fig.ratioBps} minBps={n.minCollateralBps} callBps={n.callCollateralBps} />
            <p className="mt-4 text-[0.82rem] leading-relaxed text-steel">
              Below {fmtBps(n.callCollateralBps, 0)}, anyone&apos;s crank margin-calls the line. Draws and withdrawals must leave it at or above{" "}
              {fmtBps(n.minCollateralBps, 0)}.
            </p>
          </Panel>
          <AttestationPanel view={view} pool={pool} />
        </div>
        <Panel title="Covenant status" meta="Draw checks, standing now">
          <CovenantChecklist view={view} pool={pool} amount={BigInt(0)} />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Panel title="Parameters">
          <Rows
            rows={[
              ["Borrower", <ExplorerLink key="b" address={view.borrower} />],
              ["Draw wallet", <ExplorerLink key="d" address={view.drawWallet} />],
              ["Safe working load (limit)", `${fmtUsdc(n.limit, 0)} USDC`],
              ["Available factor", fmtBps(n.availFactorBps, 0)],
              ["Rate", `${fmtBps(n.rateBps, 2)} a year, fixed`],
              ["Minimum collateral", fmtBps(n.minCollateralBps)],
              ["Margin-call ratio", fmtBps(n.callCollateralBps)],
              ["Equity covenant", `${fmtUsdc(n.minEquity, 0)} USDC`],
              ["Maturity", <span key="m">{fmtDate(n.maturity)}, <Countdown to={n.maturity} done="matured" /></span>],
              ["Activates at", n.activatesAt ? fmtTime(n.activatesAt) : "–"],
              ["Call deadline", n.callDeadline ? fmtTime(n.callDeadline) : "None"],
              ["Delinquent since", n.delinquentSince ? fmtTime(n.delinquentSince) : "Never"],
              ["Booked loss", `${fmtUsdc(n.bookedLoss)} USDC`],
              ["Frozen by", n.frozenBy === "none" ? "Not frozen" : freezeReasonLabel(n.frozenBy)],
              ["Interest accrued to", fmtTime(view.numbers.lastAccrual)],
            ]}
          />
        </Panel>
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Pending changes" meta={`Timelock ${fmtDuration(pool.numbers.loosenTimelock)}`}>
            <PendingChanges changes={changes} lines={market.lines} showExecuted empty="No changes have been queued for this line." />
          </Panel>
          <Panel title="History" meta="From transactions">
            <ActivityFeed state={history} lines={market.lines} max={25} empty="No program events found for this line yet." />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function AttestationPanel({ view, pool }: { view: LineView; pool: PoolBundle }) {
  const tx = useAttestationTx(view);
  const n = view.numbers;
  return (
    <Panel title="Attestation" meta="Harbormaster">
      <Freshness last={n.lastAttestation} maxAge={pool.numbers.maxAttestationAge} />
      <Rows
        className="mt-4"
        rows={[
          ["Last attested", n.lastAttestation ? fmtTime(n.lastAttestation) : "Never"],
          ["Attested equity", <span key="e" className={n.lastEquity < n.minEquity ? "text-breach" : undefined}>{fmtUsdc(n.lastEquity, 0)} USDC</span>],
          ["Covenant", `${fmtUsdc(n.minEquity, 0)} USDC`],
          ["Transaction", tx.data ? <ExplorerLink key="t" sig={tx.data.signature} /> : n.lastAttestation ? (tx.status === "loading" ? "Finding…" : "Not found") : "–"],
        ]}
      />
      {view.reportHash ? (
        <div className="mt-4 border-t border-seam pt-4">
          <p className="label">Report hash (sha256 of the memo)</p>
          <p className="num mt-1.5 text-[0.72rem] leading-relaxed break-all">{view.reportHash}</p>
          {tx.data ? (
            <>
              <p className={`mt-2 font-mono text-[0.66rem] uppercase tracking-[0.08em] ${tx.data.verified ? "text-ok" : "text-breach"}`}>
                {tx.data.verified ? "Memo in that transaction hashes to this value" : "Memo does not hash to this value"}
              </p>
              {tx.data.memo ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-[0.82rem] text-rope-ink">Show the report Harbormaster committed</summary>
                  <pre className="num mt-2 overflow-x-auto border border-seam bg-concrete p-3 text-[0.68rem] leading-relaxed">
                    {tx.data.report ? JSON.stringify(tx.data.report, null, 2) : tx.data.memo}
                  </pre>
                </details>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
