"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { v2 } from "@bollard/sdk";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { StateChip } from "@/components/ui/state-chip";
import { appPath } from "@/components/brand/links";
import { useMarketV2, usePoolSnapshot, useValuationInputs, type MarketV2 } from "@/lib/app/v2/hooks";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { lineFiguresV2, type LineViewV2 } from "@/lib/app/v2/models";
import { clusterNow } from "@/lib/app/store";
import { fmtBps, fmtDate, fmtDuration, fmtRatioBps, fmtTime, fmtUsdc, ratioBpsOf } from "@/lib/app/format";
import { Page } from "../../page-frame";
import { StatePlate } from "../../states";
import { ConsoleSkeleton } from "../../skeletons";
import { Cell, DemoDeskBadge, ExplorerLink, Grid, Panel, Rows, Stat, TextLink } from "../../primitives";
import { Countdown, Freshness } from "../../timers";
import { MarketGateV2, PoolStrip } from "../gate";
import { ActivityFeedV2 } from "../activity";
import { CollateralConsole, DrawChecksV2 } from "../line-console";
import { LineStatusNoticeV2, PendingChangesV2, stateNameV2, useAttestationTxV2 } from "../lines";

export function LineDetailViewV2() {
  const params = useParams<{ id: string }>();
  const { choice, href } = usePoolChoice();
  const market = useMarketV2(choice!);
  const id = Number(params?.id);
  return (
    <Page>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <TextLink href={href(appPath("/lookthrough"))} className="text-[0.86rem]">
          All lines in Lookthrough
        </TextLink>
        <PoolStrip market={market} />
      </div>
      <MarketGateV2 market={market} skeleton={<ConsoleSkeleton />}>
        {() => <Body market={market} id={id} raw={params?.id ?? ""} />}
      </MarketGateV2>
    </Page>
  );
}

function Body({ market, id, raw }: { market: MarketV2; id: number; raw: string }) {
  const { href } = usePoolChoice();
  if (!market.lines) {
    return market.linesState.status === "error" ? <StatePlate tone="breach" title="Lines could not be read">The page retries on its own.</StatePlate> : <ConsoleSkeleton />;
  }
  const view = Number.isInteger(id) ? market.lines.find((l) => l.id === id) : undefined;
  if (!view) {
    return (
      <StatePlate title={`No line #${raw} on the ${market.config.stable.symbol} pool`} action={<TextLink href={href(appPath("/lookthrough"))}>See every line</TextLink>}>
        <p>Line ids start at 0 in each pool and count up as the Risk Council approves applications. This pool has {market.lines.length}.</p>
      </StatePlate>
    );
  }
  return <Detail market={market} view={view} />;
}

function Detail({ market, view }: { market: MarketV2; view: LineViewV2 }) {
  const pool = market.pool!;
  const { href } = usePoolChoice();
  const inputs = useValuationInputs(pool, market.assets);
  const snap = usePoolSnapshot(pool)!;
  const fig = useMemo(() => (inputs ? lineFiguresV2(view, pool, inputs.assets, inputs.prices, clusterNow()) : null), [view, pool, inputs]);
  const changes = (market.changes ?? []).filter((c) => c.target.equals(view.address));
  const app = view.application ? market.applications?.find((a) => a.address.equals(view.application!)) : undefined;
  if (!fig) return <ConsoleSkeleton />;
  const n = fig.line;
  const sym = pool.symbols.stable;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 border-b border-seam pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="display text-[clamp(2rem,4.6vw,3rem)] font-semibold">{view.label}</h1>
            <StateChip state={stateNameV2(view)} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.84rem] text-steel">
            <DemoDeskBadge />
            <span>
              Line #{view.id} <ExplorerLink address={view.address} />
            </span>
            {view.desk ? <span>Demo scenario: {view.desk.scenario}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <SwlStamp value={fmtUsdc(n.limit, 0)} unit={sym} className="text-[0.85rem] text-ink" />
          <TextLink href={href(appPath(`/borrow?desk=${view.id}`))} className="text-[0.86rem]">
            Open in the borrower console
          </TextLink>
        </div>
      </header>

      <LineStatusNoticeV2 view={view} symbol={sym} />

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
          <Stat label="Collateral value" value={fig.value === null ? "–" : fmtUsdc(fig.value, 0)} sub={fig.valuation ? `${fmtUsdc(fig.valuation.market, 0)} at market` : fig.value === null ? "Price stale" : undefined} />
        </Cell>
        <Cell>
          <Stat
            label="Unsecured"
            value={fig.unsecured === null ? "–" : fmtUsdc(fig.unsecured, 0)}
            sub={fig.unsecured !== null && snap.fenderValue > BigInt(0) ? `${fmtRatioBps(ratioBpsOf(fig.unsecured, snap.fenderValue, "up"))} of Fender` : undefined}
          />
        </Cell>
        <Cell>
          <Stat label="Available" value={fmtUsdc(fig.headroom, 0)} sub={`Factor ${fmtBps(n.availFactorBps, 0)}`} />
        </Cell>
      </Grid>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Collateral console" meta="Valued as the program values it">
            <CollateralConsole market={market} view={view} />
          </Panel>
          <AttestationPanel market={market} view={view} />
        </div>
        <Panel title="Covenant status" meta="Draw checks, standing now">
          <DrawChecksV2 market={market} view={view} amount={BigInt(0)} />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Panel title="Parameters">
          <Rows
            rows={[
              ["Borrower", <ExplorerLink key="b" address={view.borrower} />],
              ["Draw wallet", <ExplorerLink key="d" address={view.drawWallet} />],
              ["Application", view.application ? <ExplorerLink key="a" address={view.application}>{app ? `#${app.id}, applied ${fmtTime(app.createdAt)}` : undefined}</ExplorerLink> : "Opened directly"],
              ["Safe working load (limit)", `${fmtUsdc(n.limit, 0)} ${sym}`],
              ["Available factor", fmtBps(n.availFactorBps, 0)],
              ["Rate", `${fmtBps(n.rateBps, 2)} a year, fixed`],
              ["Minimum collateral", fmtBps(n.minCollateralBps)],
              ["Margin-call ratio", fmtBps(n.callCollateralBps)],
              ["Equity covenant", `${fmtUsdc(n.minEquity, 0)} ${sym}`],
              ["Maturity", <span key="m">{fmtDate(n.maturity)}, <Countdown to={n.maturity} done="matured" /></span>],
              ["Activates at", n.activatesAt ? fmtTime(n.activatesAt) : "–"],
              ["Call deadline", n.callDeadline ? fmtTime(n.callDeadline) : "None"],
              ["Delinquent since", n.delinquentSince ? fmtTime(n.delinquentSince) : "Never"],
              ["Booked loss", `${fmtUsdc(n.bookedLoss)} ${sym}`],
              ["Frozen by", n.frozenBy === "none" ? "Not frozen" : v2.freezeReasonLabel(n.frozenBy)],
              ["Last valuation stored", n.valuedAt ? `${fmtUsdc(n.collateralValue)} at ${fmtTime(n.valuedAt)}` : "Never"],
              ["Change version", String(n.version)],
            ]}
          />
        </Panel>
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Pending changes" meta={`Timelock ${fmtDuration(pool.numbers.loosenTimelock)}`}>
            <PendingChangesV2 market={market} changes={changes} showDone empty="No changes have been queued for this line." />
          </Panel>
          <Panel title="History" meta="From transactions">
            <ActivityFeedV2 market={market} address={view.address} limit={40} max={25} empty="No program events found for this line yet." />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function AttestationPanel({ market, view }: { market: MarketV2; view: LineViewV2 }) {
  const pool = market.pool!;
  const tx = useAttestationTxV2(view);
  const n = view.numbers;
  return (
    <Panel title="Attestation" meta="Harbormaster">
      <Freshness last={n.lastAttestation} maxAge={pool.numbers.maxAttestationAge} />
      <Rows
        className="mt-4"
        rows={[
          ["Last attested", n.lastAttestation ? fmtTime(n.lastAttestation) : "Never"],
          ["Attested equity", <span key="e" className={n.lastEquity < n.minEquity ? "text-breach" : undefined}>{fmtUsdc(n.lastEquity, 0)} {pool.symbols.stable}</span>],
          ["Covenant", `${fmtUsdc(n.minEquity, 0)} ${pool.symbols.stable}`],
          ["Transaction", tx.data ? <ExplorerLink key="t" sig={tx.data.signature} /> : n.lastAttestation ? (tx.status === "loading" ? "Finding…" : "Not found") : "–"],
        ]}
      />
      {view.desk && !view.desk.attest ? <p className="mt-3 text-[0.8rem] text-steel">The Harbormaster does not attest this demo desk: {view.desk.reason}.</p> : null}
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
                  <summary className="cursor-pointer text-[0.82rem] text-rope-ink">Show the report the Harbormaster committed (v2: prices and collateral value included)</summary>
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
