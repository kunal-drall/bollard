"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { v2 } from "@bollard/sdk";
import { useLineRowsV2, useMarketV2, usePoolSnapshot, useProgramV2, type MarketV2 } from "@/lib/app/v2/hooks";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { markRecoveryIxs } from "@/lib/app/v2/actions";
import { explainErrorV2 } from "@/lib/app/v2/errors";
import { fmtAmount } from "@/lib/app/v2/history";
import { priceBook, type AssetView } from "@/lib/app/v2/models";
import { useTx } from "@/lib/app/tx";
import { fmtBps, fmtDuration, fmtUsdc } from "@/lib/app/format";
import { Page, PageHeader } from "../../page-frame";
import { StatePlate } from "../../states";
import { OverviewSkeleton, RowsSkeleton } from "../../skeletons";
import { Btn, Cell, ExplorerLink, Grid, Panel, Skel, Stat } from "../../primitives";
import { MarketGateV2, PoolStrip } from "../gate";
import { LinesTableV2, PendingChangesV2 } from "../lines";
import { ActivityFeedV2 } from "../activity";
import { PriceTag, WaterfallV2 } from "../viz";

const ZERO = BigInt(0);
const { poolMath } = v2;

export function LookthroughViewV2() {
  const { choice } = usePoolChoice();
  const market = useMarketV2(choice!);
  return (
    <Page>
      <PageHeader title="Lookthrough" aside={<PoolStrip market={market} />}>
        Every line&apos;s live risk, read from bollard_v2&apos;s accounts on Solana devnet with no login. Collateral is valued the way the program values it:
        Pyth price or par, less the haircut, capped per asset. Seized collateral is shown at its book and its mark until it is sold.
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
  const p = snap.pool;
  const sym = pool.symbols.stable;
  const totalUnsecured = rows?.reduce((a, r) => a + (r.fig.unsecured ?? r.fig.debt), ZERO) ?? null;
  const largest = rows?.reduce((a, r) => ((r.fig.unsecured ?? r.fig.debt) > a ? r.fig.unsecured ?? r.fig.debt : a), ZERO) ?? null;
  const defaulted = (market.lines ?? []).filter((l) => l.numbers.state === "defaulted");

  return (
    <div className="flex flex-col gap-6">
      <Grid className="grid-cols-2 lg:grid-cols-4">
        <Cell>
          <Stat label="Fender value" value={fmtUsdc(snap.fenderValue, 0)} unit={sym} sub="First-loss capital today" />
        </Cell>
        <Cell>
          <Stat
            label="Unsecured, all lines"
            value={totalUnsecured === null ? "–" : fmtUsdc(totalUnsecured, 0)}
            tone={totalUnsecured !== null && totalUnsecured > snap.fenderValue ? "breach" : undefined}
            sub="Debt above counted collateral value"
          />
        </Cell>
        <Cell>
          <Stat label="Largest single line" value={largest === null ? "–" : fmtUsdc(largest, 0)} sub="Unsecured; each draw keeps this within Fender" />
        </Cell>
        <Cell>
          <Stat label="Seized collateral" value={fmtUsdc(p.recoveryValue)} unit={sym} sub={p.recoveryValue > ZERO ? "Marked value awaiting sale" : "Nothing held for sale"} />
        </Cell>
      </Grid>

      <Panel title="Lines" meta={rows ? `${rows.length} on this pool` : undefined} bodyClassName="p-0">
        {!rows ? (
          market.linesState.status === "error" ? <p className="px-4 py-6 text-[0.86rem] text-steel">Lines could not be read. Retrying.</p> : <RowsSkeleton rows={3} />
        ) : rows.length === 0 ? (
          <div className="p-4">
            <StatePlate title="No lines yet">
              <p>Lines appear here the moment the Risk Council approves an application, with their activation timelock running.</p>
            </StatePlate>
          </div>
        ) : (
          <LinesTableV2 rows={rows} pool={pool} fender={snap.fenderValue} changes={market.changes ?? []} />
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel title="Recovery: seized collateral" meta="Booked at default, marked to market">
          <RecoveryPanel market={market} />
        </Panel>
        <Panel title="Pool waterfall" meta="Who loses first">
          {rows ? (
            <WaterfallV2 lines={rows.map((r) => ({ value: r.fig.value, debt: r.fig.debt }))} fender={snap.fenderValue} senior={snap.seniorValue} recovery={p.recoveryValue} symbol={sym} />
          ) : (
            <Skel h={140} />
          )}
        </Panel>
      </div>

      {defaulted.length ? (
        <Panel title="Defaults" meta={`${defaulted.length} line${defaulted.length === 1 ? "" : "s"}`}>
          <div className="grid gap-6 lg:grid-cols-2">
            {defaulted.map((l) => (
              <section key={l.key} aria-labelledby={`def-${l.key}`} className="min-w-0">
                <h3 id={`def-${l.key}`} className="text-[0.92rem] font-medium">
                  {l.label} <ExplorerLink address={l.address} className="text-[0.74rem]" />
                </h3>
                <ActivityFeedV2
                  market={market}
                  address={l.address}
                  limit={40}
                  max={8}
                  filter={(n) => n === "collateralSeized" || n === "lineDefaulted" || n === "lineStateChanged" || n === "lossRebooked"}
                  empty="No seizure events found in this line's recent transactions."
                />
              </section>
            ))}
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel title="Collateral registry" meta={`${market.assets?.length ?? 0} assets`}>
          <Registry market={market} />
        </Panel>
        <Panel title="Pending changes" meta={`Timelock ${fmtDuration(p.loosenTimelock)}`}>
          {market.changes ? (
            <PendingChangesV2 market={market} changes={market.changes} />
          ) : market.changesState.status === "error" ? (
            <p className="text-[0.86rem] text-steel">Pending changes could not be read. Retrying.</p>
          ) : (
            <Skel h={60} />
          )}
          <p className="mt-4 text-[0.8rem] leading-relaxed text-steel">
            Every loosening, asset listing, covenant edit and role change waits {fmtDuration(p.loosenTimelock)} in public, and a change whose target moved after it was
            queued can no longer execute. Tightening (freeze, factor cut, margin call, a higher haircut) takes effect at once.
          </p>
        </Panel>
      </div>
    </div>
  );
}

function RecoveryPanel({ market }: { market: MarketV2 }) {
  const pool = market.pool!;
  const { publicKey } = useWallet();
  const prices = priceBook(pool);
  const held = (market.assets ?? []).filter((a) => a.numbers.recoveryAmount > ZERO || a.numbers.recoveryBook > ZERO);
  if (!held.length) {
    return (
      <p className="text-[0.86rem] leading-relaxed text-steel">
        Nothing is held for sale. When the council declares a delinquent line in default, collateral covering its debt is seized slot by slot: the pool&apos;s stable
        straight into cash, any other asset into its recovery vault, booked at its value after the haircut in force. It is then marked to market both ways
        (never above the book) until the council sells it at no less than the floor.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {held.map((a) => (
        <RecoveryRow key={a.mintKey} a={a} market={market} prices={prices} />
      ))}
      <p className="text-[0.78rem] leading-relaxed text-steel">
        The mark is min(book, value now at the seizure haircut); anyone can apply it with mark_recovery, and the Harbormaster keeper does after price moves. A
        sale must pay at least max(book released, value at today&apos;s price and the seizure haircut).
        {!publicKey ? " Connect a wallet to apply a mark." : ""}
      </p>
    </div>
  );
}

function RecoveryRow({ a, market, prices }: { a: AssetView; market: MarketV2; prices: Map<string, v2.OraclePrice> }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const n = a.numbers;
  const sym = pool.symbols.stable;
  const price = a.par ? null : prices.get(n.feedId) ?? null;
  const priceView = a.par ? undefined : pool.prices.find((x) => x.feedId === n.feedId);
  const canPrice = a.par || !!price;
  const markNow = canPrice ? poolMath.markRecoveryValue(n, price, pool.numbers.stableDecimals) : null;
  const sale = canPrice && n.recoveryAmount > ZERO ? poolMath.recordRecoveryPreview(n, n.recoveryAmount, ZERO, price, pool.numbers.stableDecimals) : null;
  const floor = sale && "floor" in sale ? sale.floor ?? null : null;
  const stale = markNow !== null && markNow !== n.recoveryValue;
  return (
    <section className="flex flex-col gap-3 border-b border-seam pb-5 last:border-0 last:pb-0" aria-label={`Seized ${a.symbol}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p className="text-[0.95rem] font-medium">
          {fmtAmount(n.recoveryAmount, a.decimals)} {a.symbol} <span className="text-[0.8rem] font-normal text-steel">seized, not yet sold</span>
        </p>
        <ExplorerLink address={a.recoveryVault} className="text-[0.74rem]">
          recovery vault
        </ExplorerLink>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <div>
          <dt className="label">Book</dt>
          <dd className="num mt-1 text-[0.9rem]">{fmtUsdc(n.recoveryBook)}</dd>
        </div>
        <div>
          <dt className="label">Mark on chain</dt>
          <dd className="num mt-1 text-[0.9rem]">{fmtUsdc(n.recoveryValue)}</dd>
        </div>
        <div>
          <dt className="label">Mark now</dt>
          <dd className={stale ? "num mt-1 text-[0.9rem] text-warn" : "num mt-1 text-[0.9rem]"}>{markNow === null ? "price stale" : fmtUsdc(markNow)}</dd>
        </div>
        <div>
          <dt className="label">Sale floor</dt>
          <dd className="num mt-1 text-[0.9rem]">{floor === null ? "–" : fmtUsdc(floor)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <p className="text-[0.8rem] text-steel">
            Seizure haircut {fmtBps(n.recoveryHaircutBps, 0)}; values in {sym}.{a.par ? " Par-priced." : ""}
          </p>
          {a.par ? null : <PriceTag compact price={priceView} maxAge={pool.numbers.maxPriceAge} />}
        </div>
        {stale ? (
          <Btn
            size="sm"
            variant="secondary"
            disabled={!publicKey || busy}
            onClick={() =>
              publicKey &&
              void run({
                label: "Mark recovery",
                build: () => markRecoveryIxs(program, pool, a),
                success: `Seized ${a.symbol} marked to ${fmtUsdc(markNow!)} ${sym}`,
                explain: explainErrorV2,
              })
            }
          >
            Apply today&apos;s mark
          </Btn>
        ) : null}
      </div>
    </section>
  );
}

function Registry({ market }: { market: MarketV2 }) {
  const pool = market.pool!;
  const assets = market.assets ?? [];
  if (!assets.length) return <p className="text-[0.86rem] text-steel">No collateral asset is registered yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] border-collapse text-left">
        <caption className="sr-only">Collateral assets registered for this pool</caption>
        <thead>
          <tr className="border-b border-seam">
            {["Asset", "Pricing", "Haircut", "Max share", "Weight", "Status"].map((h) => (
              <th key={h} scope="col" className="label py-2 pr-3 font-normal last:pr-0">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-seam">
          {assets.map((a) => {
            const n = a.numbers;
            const pv = a.par ? undefined : pool.prices.find((x) => x.feedId === n.feedId);
            return (
              <tr key={a.mintKey} className="align-top">
                <td className="py-2.5 pr-3">
                  <span className="block text-[0.88rem] font-medium">{a.symbol}</span>
                  <ExplorerLink address={a.address} className="text-[0.68rem]">
                    asset
                  </ExplorerLink>
                </td>
                <td className="py-2.5 pr-3">{a.par ? <span className="text-[0.8rem] text-steel">Par{a.isStable ? " (pool stable)" : ""}</span> : <PriceTag compact price={pv} maxAge={pool.numbers.maxPriceAge} />}</td>
                <td className="num py-2.5 pr-3 text-[0.8rem]">{fmtBps(n.haircutBps, 0)}</td>
                <td className="num py-2.5 pr-3 text-[0.8rem]">{fmtBps(n.maxShareBps, 0)}</td>
                <td className="num py-2.5 pr-3 text-[0.8rem]">{fmtBps(poolMath.assetWeightBps(n.haircutBps, n.maxShareBps), 0)}</td>
                <td className="py-2.5 text-[0.8rem]">
                  {n.enabled ? <span className="text-ok">Enabled</span> : <span className="text-steel">Not enabled</span>}
                  <span className="num block text-[0.66rem] text-steel">version {n.version}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-[0.78rem] leading-relaxed text-steel">
        Weight is (100% − haircut) × max share: the least an asset can count for, relative to its market value. The program keeps it at or above{" "}
        {fmtBps(v2.MIN_ASSET_WEIGHT_BPS, 0)}, so no tightening can value an asset at zero.
      </p>
    </div>
  );
}
