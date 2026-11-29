"use client";

import Link from "next/link";
import { useConnection } from "@solana/wallet-adapter-react";
import { v2 } from "@bollard/sdk";
import { StateChip, type LineStateName } from "@/components/ui/state-chip";
import { appPath } from "@/components/brand/links";
import { findAttestation, type AttestationTx } from "@/lib/app/attestation";
import type { MarketV2, LineRowV2 } from "@/lib/app/v2/hooks";
import type { AssetView, ChangeViewV2, LineViewV2, PoolBundleV2 } from "@/lib/app/v2/models";
import { useQuery, useNow } from "@/lib/app/store";
import { fmtBps, fmtDate, fmtRatioBps, fmtTime, fmtUsdc, fmtUsdcCompact, ratioBpsOf, shortAddr, shortHash, usdcFloat } from "@/lib/app/format";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { Countdown, Freshness } from "../timers";
import { CollateralGauge, LoadBar } from "../viz";
import { Btn, DemoDeskBadge, ExplorerLink, Notice, cx } from "../primitives";

const ZERO = BigInt(0);

export function stateNameV2(view: LineViewV2): LineStateName {
  return v2.lineStateLabel(view.numbers.state) as LineStateName;
}

export function stateDetailV2(n: v2.LineNumbersV2): string | null {
  if (n.state === "frozen" && n.frozenBy !== "none") return `Frozen by ${v2.freezeReasonLabel(n.frozenBy).toLowerCase()}`;
  return null;
}

/** Status banner for anything other than a healthy Active line. */
export function LineStatusNoticeV2({ view, symbol }: { view: LineViewV2; symbol: string }) {
  const n = view.numbers;
  if (n.state === "approved") {
    return (
      <Notice tone="neutral" title="Approved, waiting on the timelock">
        Anyone can activate it in <Countdown to={n.activatesAt} done="now" />. Until then it cannot draw.
      </Notice>
    );
  }
  if (n.state === "frozen") {
    return (
      <Notice tone="warn" title={stateDetailV2(n) ?? "Frozen"}>
        {n.frozenBy === "staleData"
          ? "The Harbormaster's attestation went stale, so a crank froze the line. A fresh attestation unfreezes it."
          : "Draws are blocked until the Risk Council restores the line. Repaying and posting collateral still work."}
      </Notice>
    );
  }
  if (n.state === "called") {
    return (
      <Notice tone="warn" title="Margin called">
        Cure by posting collateral or repaying until the collateral value is back at or above the {fmtBps(n.minCollateralBps, 0)} minimum; a price
        recovery cures it too. Deadline <Countdown to={n.callDeadline} done="passed: the next crank marks it delinquent" />.
      </Notice>
    );
  }
  if (n.state === "delinquent") {
    return (
      <Notice tone="breach" title="Delinquent">
        The cure window passed. {fmtUsdc(n.bookedLoss, 0)} {symbol} of expected loss is booked against the pool and re-marked on every valued crank. Repaying in
        full releases it; otherwise the Risk Council can declare default and seize the collateral.
      </Notice>
    );
  }
  if (n.state === "defaulted") {
    return (
      <Notice tone="breach" title="Defaulted">
        Collateral covering the debt was seized into the pool&apos;s recovery vaults (stable straight to cash) and the rest of the debt was written off. Any
        collateral left over can still be withdrawn by the borrower.
      </Notice>
    );
  }
  if (n.state === "closed") {
    return (
      <Notice tone="neutral" title="Closed">
        This line has no debt, no booked loss and no collateral, and it can no longer be used.
      </Notice>
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// Report hash (v2 reports verify the same way: sha256 of the memo)
// ---------------------------------------------------------------------------

export function useAttestationTxV2(view: LineViewV2 | undefined) {
  const { connection } = useConnection();
  const at = view?.numbers.lastAttestation ?? 0;
  const key = view && view.reportHash && at > 0 ? `v2:attest:${view.key}:${at}` : null;
  return useQuery<AttestationTx | null>(key, () => findAttestation(connection, undefined as never, view!.address, at, view!.reportHash!), {
    interval: 0,
    staleMs: Infinity,
  });
}

export function ReportHashV2({ view }: { view: LineViewV2 }) {
  const tx = useAttestationTxV2(view);
  const { href } = usePoolChoice();
  if (!view.reportHash) return <span className="num text-[0.75rem] text-steel">None yet</span>;
  const text = shortHash(view.reportHash, 5);
  if (tx.data) {
    return (
      <span className="inline-flex min-w-0 flex-col gap-0.5">
        <ExplorerLink sig={tx.data.signature} className="text-[0.75rem] break-all">
          {text}
        </ExplorerLink>
        <span className={cx("font-mono text-[0.6rem] uppercase tracking-[0.08em]", tx.data.verified ? "text-ok" : "text-breach")}>
          {tx.data.verified ? "Memo matches hash" : "Memo does not match"}
        </span>
      </span>
    );
  }
  if (tx.status === "loading") return <span className="num text-[0.75rem] break-all text-steel">{text}</span>;
  return (
    <Link href={href(appPath(`/lines/${view.id}`))} className="num text-[0.75rem] break-all text-rope-ink underline decoration-rope/30 underline-offset-[3px]">
      {text}
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Pending changes (kinds 0–16)
// ---------------------------------------------------------------------------

export function changeTargetName(c: ChangeViewV2, lines: LineViewV2[] | undefined, assets: AssetView[] | undefined): string {
  const kind = v2.changeTarget(c.kind);
  if (kind === "line") return lines?.find((l) => l.address.equals(c.target))?.label ?? `line ${shortAddr(c.target)}`;
  if (kind === "asset") return assets?.find((a) => a.address.equals(c.target))?.symbol ?? `asset ${shortAddr(c.target)}`;
  return "the pool";
}

export function changeValueV2(c: ChangeViewV2, symbol: string): string {
  switch (c.kind) {
    case "raiseLimit":
      return `SWL to ${fmtUsdc(c.value, 0)} ${symbol}`;
    case "restoreFactor":
      return `factor to ${fmtBps(Number(c.value), 0)}`;
    case "setMinCollateral":
    case "setCallCollateral":
      return `${fmtBps(Number(c.value), 1)} of debt`;
    case "setMinEquity":
      return `${fmtUsdc(c.value, 0)} ${symbol}`;
    case "setMaturity":
      return fmtDate(Number(c.value));
    case "setRate":
      return `${fmtBps(Number(c.value), 2)} a year`;
    case "lowerHaircut":
      return `haircut to ${fmtBps(Number(c.value), 0)}`;
    case "raiseMaxShare":
      return `max share to ${fmtBps(Number(c.value), 0)}`;
    case "enableAsset":
    case "allowPar":
      return "";
    default:
      return `to ${shortAddr(c.target)}`;
  }
}

/** Timelocked changes with their countdowns; anyone can execute once the eta passes. */
export function PendingChangesV2({
  market,
  changes,
  onExecute,
  busy,
  showDone = false,
  empty = "Nothing is queued. Every loosening, listing and covenant edit appears here with its countdown first.",
}: {
  market: MarketV2;
  changes: ChangeViewV2[];
  onExecute?: (c: ChangeViewV2) => void;
  busy?: boolean;
  showDone?: boolean;
  empty?: string;
}) {
  const now = useNow();
  const { href } = usePoolChoice();
  const list = changes.filter((c) => showDone || (!c.executed && !c.cancelled));
  if (!list.length) return <p className="text-[0.86rem] leading-relaxed text-steel">{empty}</p>;
  return (
    <ul className="divide-y divide-seam border-y border-seam">
      {list.map((c) => {
        const ready = !c.executed && !c.cancelled && now > 0 && now >= c.eta;
        const line = v2.changeTarget(c.kind) === "line" ? market.lines?.find((l) => l.address.equals(c.target)) : undefined;
        const val = changeValueV2(c, market.config.stable.symbol);
        return (
          <li key={c.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <p className="text-[0.88rem] text-ink">
                {v2.changeKindLabelV2(c.kind)} <span className="text-steel">for</span>{" "}
                {line ? (
                  <Link href={href(appPath(`/lines/${line.id}`))} className="underline decoration-seam underline-offset-[3px] hover:decoration-ink">
                    {line.label}
                  </Link>
                ) : (
                  changeTargetName(c, market.lines, market.assets)
                )}
                {val ? (
                  <>
                    : <span className="num">{val}</span>
                  </>
                ) : null}
              </p>
              <p className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[0.68rem] text-steel">
                <span>eta {fmtTime(c.eta)}</span>
                <span>version {c.version}</span>
                <ExplorerLink address={c.address}>account</ExplorerLink>
              </p>
            </div>
            <div className="flex items-center gap-3">
              {c.executed ? (
                <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ok">Executed</span>
              ) : c.cancelled ? (
                <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-steel">Cancelled</span>
              ) : (
                <span className={cx("text-[0.84rem]", ready ? "text-ok" : "text-ink")}>
                  {ready ? (
                    "Timelock passed"
                  ) : (
                    <>
                      Executable in <Countdown to={c.eta} />
                    </>
                  )}
                </span>
              )}
              {onExecute && !c.executed && !c.cancelled ? (
                <Btn size="sm" variant={ready ? "primary" : "quiet"} disabled={!ready || busy} onClick={() => onExecute(c)}>
                  Execute
                </Btn>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Lines table
// ---------------------------------------------------------------------------

function UnsecuredCell({ row, fender, symbol }: { row: LineRowV2; fender: bigint; symbol: string }) {
  const u = row.fig.unsecured;
  if (u === null) return <span className="num text-[0.78rem] text-warn">Can&apos;t value</span>;
  const shareBps = ratioBpsOf(u, fender, "up");
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="num text-[0.82rem]">
        {fmtUsdc(u, 0)} <span className="text-steel">{symbol}</span>
      </span>
      <span className={cx("num text-[0.7rem]", u > fender && fender > ZERO ? "text-breach" : "text-steel")}>
        {shareBps === null ? "no Fender" : `${fmtRatioBps(shareBps)} of Fender`}
      </span>
    </span>
  );
}

function RatioCell({ row }: { row: LineRowV2 }) {
  const n = row.fig.line;
  const r = row.fig.ratioBps;
  return (
    <span className="flex min-w-0 flex-col">
      <span className={cx("num block text-[0.82rem]", r !== null && r < n.minCollateralBps && "text-warn", r !== null && r < n.callCollateralBps && "text-breach", row.fig.value === null && "text-warn")}>
        {row.fig.value === null ? "Price stale" : r === null ? "No debt" : fmtRatioBps(r)}
      </span>
      <span className="mt-1.5 block">
        <CollateralGauge compact ratioBps={r} minBps={n.minCollateralBps} callBps={n.callCollateralBps} />
      </span>
      <span className="num mt-1.5 block text-[0.68rem] text-steel">
        {row.fig.value !== null ? `${fmtUsdcCompact(row.fig.value)} counted` : "no valuation"}, min {fmtBps(n.minCollateralBps, 0)}
      </span>
    </span>
  );
}

function PendingCell({ changes }: { changes: ChangeViewV2[] }) {
  const open = changes.filter((c) => !c.executed && !c.cancelled);
  if (!open.length) return <span className="text-[0.8rem] text-steel">None</span>;
  const next = open.reduce((a, b) => (b.eta < a.eta ? b : a));
  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-[0.8rem]">{open.length} queued</span>
      <span className="text-[0.72rem] text-steel">
        next <Countdown to={next.eta} done="executable" />
      </span>
    </span>
  );
}

/** Every line's live risk (cards below the lg breakpoint). Collateral is counted at haircut value. */
export function LinesTableV2({ rows, pool, fender, changes }: { rows: LineRowV2[]; pool: PoolBundleV2; fender: bigint; changes: ChangeViewV2[] }) {
  const { href } = usePoolChoice();
  const changesFor = (r: LineRowV2) => changes.filter((c) => c.target.equals(r.view.address));
  const maxAge = pool.numbers.maxAttestationAge;
  const sym = pool.symbols.stable;
  return (
    <>
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Credit lines with their live risk</caption>
          <thead>
            <tr className="border-b border-seam">
              {["Line", "State", "Utilization", "Collateral value", "Unsecured", "Attestation", "Report hash", "Pending"].map((h) => (
                <th key={h} scope="col" className="label px-3 py-2.5 font-normal first:pl-4 last:pr-4">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-seam">
            {rows.map((r) => {
              const n = r.fig.line;
              return (
                <tr key={r.view.key} className="align-top hover:bg-concrete/60">
                  <td className="py-3.5 pr-3 pl-4">
                    <Link href={href(appPath(`/lines/${r.view.id}`))} className="group block min-w-0">
                      <span className="block text-[0.92rem] font-medium group-hover:underline group-hover:underline-offset-[3px]">{r.view.label}</span>
                      <span className="num mt-0.5 block text-[0.7rem] text-steel">
                        #{r.view.id} SWL {fmtUsdcCompact(n.limit)}
                      </span>
                    </Link>
                    <DemoDeskBadge className="mt-1.5" />
                  </td>
                  <td className="px-3 py-3.5">
                    <StateChip state={stateNameV2(r.view)} />
                    {stateDetailV2(n) ? <span className="mt-1 block text-[0.7rem] text-steel">{stateDetailV2(n)}</span> : null}
                    {n.state === "called" && n.callDeadline > 0 ? (
                      <span className="mt-1 block text-[0.7rem] text-warn">
                        cure <Countdown to={n.callDeadline} done="deadline passed" />
                      </span>
                    ) : null}
                    {n.state === "delinquent" ? <span className="num mt-1 block text-[0.7rem] text-breach">loss {fmtUsdcCompact(n.bookedLoss)} booked</span> : null}
                  </td>
                  <td className="w-[10rem] px-3 py-3.5">
                    <span className="num block text-[0.82rem]">{fmtBps(r.fig.utilizationBps)}</span>
                    <span className="mt-1 block">
                      <LoadBar value={usdcFloat(n.principal)} max={usdcFloat(r.fig.available)} label={`${r.view.label} utilization`} />
                    </span>
                    <span className="num mt-1 block text-[0.68rem] text-steel">
                      {fmtUsdcCompact(n.principal)} of {fmtUsdcCompact(r.fig.available)}
                      {n.availFactorBps < 10_000 ? `, factor ${fmtBps(n.availFactorBps, 0)}` : ""}
                    </span>
                  </td>
                  <td className="w-[11rem] px-3 py-3.5">
                    <RatioCell row={r} />
                  </td>
                  <td className="px-3 py-3.5">
                    <UnsecuredCell row={r} fender={fender} symbol={sym} />
                  </td>
                  <td className="px-3 py-3.5">
                    <Freshness compact last={n.lastAttestation} maxAge={maxAge} />
                  </td>
                  <td className="max-w-[9rem] px-3 py-3.5">
                    <ReportHashV2 view={r.view} />
                  </td>
                  <td className="py-3.5 pr-4 pl-3">
                    <PendingCell changes={changesFor(r)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-seam lg:hidden">
        {rows.map((r) => {
          const n = r.fig.line;
          return (
            <li key={r.view.key} className="px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link href={href(appPath(`/lines/${r.view.id}`))} className="min-w-0">
                  <span className="block text-[0.98rem] font-medium underline decoration-seam underline-offset-[3px]">{r.view.label}</span>
                  <span className="num mt-0.5 block text-[0.7rem] text-steel">
                    #{r.view.id} SWL {fmtUsdc(n.limit, 0)}
                  </span>
                </Link>
                <StateChip state={stateNameV2(r.view)} />
              </div>
              <DemoDeskBadge className="mt-2" />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                <div className="min-w-0">
                  <dt className="label">Utilization</dt>
                  <dd className="num mt-1 text-[0.82rem]">{fmtBps(r.fig.utilizationBps)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="label">Collateral value</dt>
                  <dd className="mt-1">
                    <RatioCell row={r} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="label">Unsecured</dt>
                  <dd className="mt-1">
                    <UnsecuredCell row={r} fender={fender} symbol={sym} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="label">Attestation</dt>
                  <dd className="mt-1">
                    <Freshness compact last={n.lastAttestation} maxAge={maxAge} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="label">Report hash</dt>
                  <dd className="mt-1">
                    <ReportHashV2 view={r.view} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="label">Pending</dt>
                  <dd className="mt-1">
                    <PendingCell changes={changesFor(r)} />
                  </dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ul>
    </>
  );
}
