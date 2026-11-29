"use client";

import Link from "next/link";
import { lineStateLabel } from "@bollard/sdk";
import { StateChip, type LineStateName } from "@/components/ui/state-chip";
import { appPath } from "@/components/brand/links";
import type { ChangeView, LineFigures, LineView, PoolBundle } from "@/lib/app/models";
import { stateDetail } from "@/lib/app/models";
import { fmtBps, fmtRatioBps, fmtUsdc, fmtUsdcCompact, ratioBpsOf, usdcFloat } from "@/lib/app/format";
import { Countdown, Freshness } from "./timers";
import { CollateralGauge, LoadBar } from "./viz";
import { ReportHash } from "./report-hash";
import { DemoDeskBadge, cx } from "./primitives";

export interface LineRow {
  view: LineView;
  fig: LineFigures;
}

const ZERO = BigInt(0);

export function stateName(view: LineView): LineStateName {
  return lineStateLabel(view.numbers.state) as LineStateName;
}

function PendingCell({ changes }: { changes: ChangeView[] }) {
  const open = changes.filter((c) => !c.executed);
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

function UnsecuredCell({ fig, fender }: { fig: LineFigures; fender: bigint }) {
  // Rounded up: the draw check is unsecured <= Fender, so an over-cover line never reads 100.00%.
  const shareBps = ratioBpsOf(fig.unsecured, fender, "up");
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="num text-[0.82rem]">{fmtUsdc(fig.unsecured, 0)}</span>
      <span className={cx("num text-[0.7rem]", fig.unsecured > fender && fender > ZERO ? "text-breach" : "text-steel")}>
        {shareBps === null ? "no Fender" : `${fmtRatioBps(shareBps)} of Fender`}
      </span>
    </span>
  );
}

/** Every line's live risk: the Lookthrough table (cards below the lg breakpoint). */
export function LinesTable({
  rows,
  pool,
  fender,
  changes,
}: {
  rows: LineRow[];
  pool: PoolBundle;
  fender: bigint;
  changes: ChangeView[];
}) {
  const changesFor = (r: LineRow) => changes.filter((c) => c.line.equals(r.view.address));
  const maxAge = pool.numbers.maxAttestationAge;
  return (
    <>
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Credit lines with their live risk</caption>
          <thead>
            <tr className="border-b border-seam">
              {["Line", "State", "Utilization", "Collateral ratio", "Unsecured", "Attestation", "Report hash", "Pending"].map((h) => (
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
                    <Link href={appPath(`/lines/${r.view.id}`)} className="group block min-w-0">
                      <span className="block text-[0.92rem] font-medium group-hover:underline group-hover:underline-offset-[3px]">{r.view.label}</span>
                      <span className="num mt-0.5 block text-[0.7rem] text-steel">
                        #{r.view.id} SWL {fmtUsdcCompact(n.limit)}
                      </span>
                    </Link>
                    <DemoDeskBadge className="mt-1.5" />
                  </td>
                  <td className="px-3 py-3.5">
                    <StateChip state={stateName(r.view)} />
                    {stateDetail(n) ? <span className="mt-1 block text-[0.7rem] text-steel">{stateDetail(n)}</span> : null}
                    {n.state === "called" && n.callDeadline > 0 ? (
                      <span className="mt-1 block text-[0.7rem] text-warn">
                        cure <Countdown to={n.callDeadline} done="deadline passed" />
                      </span>
                    ) : null}
                  </td>
                  <td className="w-[11rem] px-3 py-3.5">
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
                    <span className={cx("num block text-[0.82rem]", r.fig.ratioBps !== null && r.fig.ratioBps < n.minCollateralBps && "text-warn", r.fig.ratioBps !== null && r.fig.ratioBps < n.callCollateralBps && "text-breach")}>
                      {r.fig.ratioBps === null ? "No debt" : fmtRatioBps(r.fig.ratioBps)}
                    </span>
                    <span className="mt-1.5 block">
                      <CollateralGauge compact ratioBps={r.fig.ratioBps} minBps={n.minCollateralBps} callBps={n.callCollateralBps} />
                    </span>
                    <span className="num mt-1.5 block text-[0.68rem] text-steel">
                      min {fmtBps(n.minCollateralBps, 0)}, call {fmtBps(n.callCollateralBps, 0)}
                    </span>
                  </td>
                  <td className="px-3 py-3.5">
                    <UnsecuredCell fig={r.fig} fender={fender} />
                  </td>
                  <td className="px-3 py-3.5">
                    <Freshness compact last={n.lastAttestation} maxAge={maxAge} />
                  </td>
                  <td className="max-w-[9rem] px-3 py-3.5">
                    <ReportHash view={r.view} />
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
                <Link href={appPath(`/lines/${r.view.id}`)} className="min-w-0">
                  <span className="block text-[0.98rem] font-medium underline decoration-seam underline-offset-[3px]">{r.view.label}</span>
                  <span className="num mt-0.5 block text-[0.7rem] text-steel">
                    #{r.view.id} SWL {fmtUsdc(n.limit, 0)}
                  </span>
                </Link>
                <StateChip state={stateName(r.view)} />
              </div>
              <DemoDeskBadge className="mt-2" />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                <div className="min-w-0">
                  <dt className="label">Utilization</dt>
                  <dd className="num mt-1 text-[0.82rem]">{fmtBps(r.fig.utilizationBps)}</dd>
                  <dd className="mt-1">
                    <LoadBar value={usdcFloat(n.principal)} max={usdcFloat(r.fig.available)} label={`${r.view.label} utilization`} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="label">Collateral ratio</dt>
                  <dd className="num mt-1 text-[0.82rem]">{r.fig.ratioBps === null ? "No debt" : fmtRatioBps(r.fig.ratioBps)}</dd>
                  <dd className="mt-1.5">
                    <CollateralGauge compact ratioBps={r.fig.ratioBps} minBps={n.minCollateralBps} callBps={n.callCollateralBps} />
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="label">Unsecured</dt>
                  <dd className="mt-1">
                    <UnsecuredCell fig={r.fig} fender={fender} />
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
                    <ReportHash view={r.view} />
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
