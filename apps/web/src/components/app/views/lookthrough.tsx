"use client";

import { useMarket, type Market } from "@/lib/app/hooks";
import { useLineRows, usePoolFigures } from "@/lib/app/derived";
import { fmtBps, fmtDuration, fmtUsdc } from "@/lib/app/format";
import { Page, PageHeader, ReadStamp } from "../page-frame";
import { MarketGate, StatePlate } from "../states";
import { OverviewSkeleton, RowsSkeleton } from "../skeletons";
import { LinesTable } from "../lines-table";
import { PendingChanges } from "../pending-changes";
import { Cell, Grid, Panel, Skel, Stat } from "../primitives";
import { LiveWaterfall } from "../viz";

export function LookthroughView() {
  const market = useMarket();
  return (
    <Page>
      <PageHeader
        title="Lookthrough"
        aside={<ReadStamp updatedAt={market.linesState.updatedAt} stale={!!market.linesState.error} fetching={market.linesState.fetching} />}
      >
        Every line&apos;s live risk, read from Bollard&apos;s program accounts on Solana devnet with no login. Each figure can
        be checked against the chain; each report hash links to the transaction that committed it.
      </PageHeader>
      <MarketGate market={market} skeleton={<OverviewSkeleton />}>
        {() => <LookthroughBody market={market} />}
      </MarketGate>
    </Page>
  );
}

function LookthroughBody({ market }: { market: Market }) {
  const pool = market.pool!;
  const snap = usePoolFigures(pool)!;
  const rows = useLineRows(market.lines, pool);
  const p = snap.pool;
  const totalUnsecured = rows?.reduce((a, r) => a + r.fig.unsecured, BigInt(0)) ?? null;
  const largest = rows?.reduce((a, r) => (r.fig.unsecured > a ? r.fig.unsecured : a), BigInt(0)) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <Grid className="grid-cols-2 lg:grid-cols-4">
        <Cell>
          <Stat label="Fender value" value={fmtUsdc(snap.fenderValue, 0)} unit="USDC" sub="First-loss capital today" />
        </Cell>
        <Cell>
          <Stat
            label="Unsecured, all lines"
            value={totalUnsecured === null ? "–" : fmtUsdc(totalUnsecured, 0)}
            tone={totalUnsecured !== null && totalUnsecured > snap.fenderValue ? "breach" : undefined}
            sub="Debt not covered by collateral"
          />
        </Cell>
        <Cell>
          <Stat
            label="Largest single line"
            value={largest === null ? "–" : fmtUsdc(largest, 0)}
            sub="Unsecured; each draw keeps this within Fender"
          />
        </Cell>
        <Cell>
          <Stat
            label="Attestations"
            value={`≤ ${fmtDuration(p.maxAttestationAge)}`}
            sub={`Older freezes the line. Loosening waits ${fmtDuration(p.loosenTimelock)}.`}
            size="md"
          />
        </Cell>
      </Grid>

      <Panel title="Lines" meta={rows ? `${rows.length} on this pool` : undefined} bodyClassName="p-0">
        {!rows ? (
          market.linesState.status === "error" ? (
            <p className="px-4 py-6 text-[0.86rem] text-steel">Lines could not be read. Retrying.</p>
          ) : (
            <RowsSkeleton rows={3} />
          )
        ) : rows.length === 0 ? (
          <div className="p-4">
            <StatePlate title="No lines yet">
              <p>Lines appear here the moment the Risk Council opens them, with their timelock running.</p>
            </StatePlate>
          </div>
        ) : (
          <LinesTable rows={rows} pool={pool} fender={snap.fenderValue} changes={market.changes ?? []} />
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="Pending changes" meta={`Timelock ${fmtDuration(p.loosenTimelock)}`}>
          {market.changes ? (
            <PendingChanges changes={market.changes} lines={market.lines} />
          ) : market.changesState.status === "error" ? (
            <p className="text-[0.86rem] text-steel">Pending changes could not be read. Retrying.</p>
          ) : (
            <Skel h={60} />
          )}
          <p className="mt-4 text-[0.8rem] leading-relaxed text-steel">
            Raising a limit or restoring an available factor loosens a line, so it waits {fmtDuration(p.loosenTimelock)} in public first.
            Tightening (freeze, factor cut, margin call) takes effect at once. Minimum Fender share {fmtBps(p.minFenderBps, 0)}.
          </p>
        </Panel>
        <Panel title="Pool waterfall" meta="Who loses first">
          {rows ? <LiveWaterfall figures={rows.map((r) => r.fig)} fender={snap.fenderValue} senior={snap.seniorValue} /> : <Skel h={140} />}
        </Panel>
      </div>
    </div>
  );
}
