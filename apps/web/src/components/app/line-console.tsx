"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { poolMath } from "@bollard/sdk";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { StateChip } from "@/components/ui/state-chip";
import { appPath } from "@/components/brand/links";
import { usePositions, useProgram } from "@/lib/app/hooks";
import { lineFigures, poolFigures, stateDetail, type LineView, type PoolBundle } from "@/lib/app/models";
import { drawChecklist, maxWithdraw } from "@/lib/app/covenants";
import { drawIxs, postCollateralIxs, repayIxs, withdrawCollateralIxs } from "@/lib/app/actions";
import { clusterNow } from "@/lib/app/store";
import { useTx } from "@/lib/app/tx";
import { useWalletModal } from "@/lib/app/wallet-modal";
import { fmtBps, fmtDate, fmtRatioBps, fmtUsdc, parseUsdc, ratioBpsOf } from "@/lib/app/format";
import { AmountField } from "./amount-field";
import { CovenantChecklist } from "./checklist";
import { ReportHash } from "./report-hash";
import { Countdown, Freshness } from "./timers";
import { CollateralGauge } from "./viz";
import { Btn, Cell, DemoDeskBadge, Grid, Notice, Panel, Rows, Stat, TextLink, cx } from "./primitives";
import { stateName } from "./lines-table";

const ZERO = BigInt(0);
type Tab = "draw" | "repay" | "post" | "withdraw";
const TABS: Array<{ key: Tab; label: string }> = [
  { key: "draw", label: "Draw" },
  { key: "repay", label: "Repay" },
  { key: "post", label: "Post collateral" },
  { key: "withdraw", label: "Withdraw" },
];

/** Status banner for anything other than a healthy Active line. */
export function LineStatusNotice({ view, pool }: { view: LineView; pool: PoolBundle }) {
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
      <Notice tone="warn" title={stateDetail(n) ?? "Frozen"}>
        {n.frozenBy === "staleData"
          ? "Harbormaster's attestation went stale, so crank froze the line. A fresh attestation unfreezes it automatically."
          : "Draws and collateral withdrawals are blocked until the Risk Council restores the line. Repaying and posting collateral still work."}
      </Notice>
    );
  }
  if (n.state === "called") {
    return (
      <Notice tone="warn" title="Margin called">
        Cure by posting collateral or repaying until the line is back above its {fmtBps(n.minCollateralBps, 0)} minimum. Deadline in{" "}
        <Countdown to={n.callDeadline} done="passed: crank will mark it delinquent" />.
      </Notice>
    );
  }
  if (n.state === "delinquent") {
    return (
      <Notice tone="breach" title="Delinquent">
        The cure window passed. {fmtUsdc(n.bookedLoss, 0)} USDC of expected loss is booked against the pool. Repaying in full releases it;
        otherwise the Risk Council can declare default.
      </Notice>
    );
  }
  if (n.state === "defaulted") {
    return (
      <Notice tone="breach" title="Defaulted">
        Collateral up to the debt moved to the pool and the rest of the debt was written off. Any collateral above the debt can still be withdrawn by the borrower.
      </Notice>
    );
  }
  void pool;
  return null;
}

/**
 * A borrower's console for one line: limits, collateral, attestation, the live
 * draw checklist and the four line actions.
 */
export function LineConsole({ view, pool, readOnlyReason }: { view: LineView; pool: PoolBundle; readOnlyReason?: string }) {
  const { publicKey } = useWallet();
  const program = useProgram();
  const positions = usePositions(pool);
  const { run, busy } = useTx();
  const { setOpen } = useWalletModal();
  const [tab, setTab] = useState<Tab>("draw");
  const [input, setInput] = useState("");

  const fig = useMemo(() => lineFigures(view, pool, clusterNow()), [view, pool]);
  const snap = useMemo(() => poolFigures(pool, clusterNow()), [pool]);
  const n = fig.line;
  const isBorrower = !!publicKey && view.borrower.equals(publicKey);
  const amount = parseUsdc(input);
  const invalid = input.trim() !== "" && amount === null;
  const wallet = positions.data?.usdc ?? null;
  const draws = tab === "draw" && amount ? amount : ZERO;

  const withdrawMax = maxWithdraw(view, pool, clusterNow());
  const repayMax = wallet === null ? fig.debt : wallet < fig.debt ? wallet : fig.debt;
  const max = { draw: fig.maxDraw, repay: repayMax, post: wallet, withdraw: withdrawMax }[tab];

  const needsBorrower = tab === "draw" || tab === "withdraw";
  const firstFail = tab === "draw" && amount && amount > ZERO ? drawChecklist(view, pool, amount, clusterNow()).firstFailure : null;
  const overWallet = (tab === "repay" || tab === "post") && amount !== null && wallet !== null && amount > wallet;
  const overMax = tab === "withdraw" && amount !== null && amount > withdrawMax;
  const repayPreview = tab === "repay" && amount && amount > ZERO ? poolMath.previewRepay(view.numbers, pool.numbers, amount, Math.max(clusterNow(), view.numbers.lastAccrual)) : null;
  const postRatio =
    tab === "post" && amount && amount > ZERO && fig.debt > ZERO ? ratioBpsOf(n.collateral + amount, fig.debt) : null;

  const disabledReason = !publicKey
    ? null
    : needsBorrower && !isBorrower
      ? readOnlyReason ?? "Only the line's borrower key can draw or withdraw collateral."
      : null;
  const canSend =
    !!publicKey && !disabledReason && !!amount && amount > ZERO && !invalid && !firstFail && !overWallet && !overMax && !busy;

  const submit = async () => {
    if (!publicKey || !amount) return;
    const a = fmtUsdc(amount);
    const spec = {
      draw: { label: "Draw", build: () => drawIxs(program, pool, view, publicKey, amount), success: `Drew ${a} USDC from ${view.label}` },
      repay: { label: "Repay", build: () => repayIxs(program, pool, view, publicKey, amount), success: `Repaid ${a} USDC on ${view.label}` },
      post: { label: "Post collateral", build: () => postCollateralIxs(program, pool, view, publicKey, amount), success: `Posted ${a} USDC collateral to ${view.label}` },
      withdraw: {
        label: "Withdraw collateral",
        build: () => withdrawCollateralIxs(program, pool, view, publicKey, amount),
        success: `Withdrew ${a} USDC collateral from ${view.label}`,
      },
    }[tab];
    const sig = await run(spec);
    if (sig) setInput("");
  };

  return (
    <article className="flex flex-col gap-4" aria-label={view.label}>
      <header className="flex flex-col gap-3 border border-seam bg-slab p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="display text-[1.75rem] font-semibold">{view.label}</h2>
          <StateChip state={stateName(view)} />
          <DemoDeskBadge />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SwlStamp value={fmtUsdc(n.limit, 0)} className="text-ink" />
          <TextLink href={appPath(`/lines/${view.id}`)} className="text-[0.84rem]">
            Line #{view.id} details
          </TextLink>
        </div>
      </header>

      <LineStatusNotice view={view} pool={pool} />

      <Grid className="grid-cols-2 lg:grid-cols-5">
        <Cell>
          <Stat label="Drawn" value={fmtUsdc(n.principal, 0)} unit="USDC" />
        </Cell>
        <Cell>
          <Stat label="Interest owed" value={fmtUsdc(n.interestOwed)} sub={`${fmtBps(n.rateBps, 2)} a year, fixed`} />
        </Cell>
        <Cell>
          <Stat
            label="Available now"
            value={fmtUsdc(fig.headroom, 0)}
            sub={n.availFactorBps < 10_000 ? `Factor cut to ${fmtBps(n.availFactorBps, 0)} of SWL` : `of ${fmtUsdc(fig.available, 0)} usable`}
            tone={n.availFactorBps < 10_000 ? "warn" : undefined}
          />
        </Cell>
        <Cell>
          <Stat label="Max draw now" value={fmtUsdc(fig.maxDraw, 0)} sub="After every check" />
        </Cell>
        <Cell className="col-span-2 lg:col-span-1">
          <Stat label="Matures" value={fmtDate(n.maturity)} size="sm" sub={<>in <Countdown to={n.maturity} done="matured" /></>} />
        </Cell>
      </Grid>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Collateral">
            <CollateralGauge ratioBps={fig.ratioBps} minBps={n.minCollateralBps} callBps={n.callCollateralBps} />
            <Rows
              className="mt-4"
              rows={[
                ["Collateral held", fmtUsdc(n.collateral)],
                ["Debt (principal + interest)", fmtUsdc(fig.debt)],
                ["Unsecured", fmtUsdc(fig.unsecured)],
                ["Fender can absorb", fmtUsdc(snap.fenderValue, 0)],
              ]}
            />
          </Panel>
          <Panel title="Attestation" meta="Harbormaster">
            <Freshness last={n.lastAttestation} maxAge={pool.numbers.maxAttestationAge} />
            <Rows
              className="mt-4"
              rows={[
                [
                  "Attested equity",
                  <span key="eq" className={n.lastEquity < n.minEquity ? "text-breach" : undefined}>
                    {fmtUsdc(n.lastEquity, 0)}
                  </span>,
                ],
                ["Equity covenant", fmtUsdc(n.minEquity, 0)],
                ["Last report hash", <ReportHash key="rh" view={view} />],
              ]}
            />
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel
            title="Act on this line"
            meta={readOnlyReason ? "Read-only preview" : isBorrower ? "Your line" : undefined}
          >
            <div role="tablist" aria-label="Line action" className="mb-4 grid grid-cols-2 gap-px border border-seam bg-seam sm:grid-cols-4">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => {
                    setTab(t.key);
                    setInput("");
                  }}
                  className={cx("h-9 px-2 text-[0.82rem]", tab === t.key ? "bg-ink text-concrete" : "bg-slab text-steel hover:text-ink")}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-4">
              <AmountField
                label={{ draw: "Draw amount", repay: "Repay amount", post: "Collateral to post", withdraw: "Collateral to withdraw" }[tab]}
                value={input}
                onChange={setInput}
                invalid={invalid || overWallet || overMax}
                max={max}
                maxLabel={{ draw: "Max", repay: wallet !== null && wallet < fig.debt ? "Wallet" : "All debt", post: "Wallet", withdraw: "Max" }[tab]}
                disabled={!!disabledReason && needsBorrower}
                hint={
                  invalid
                    ? "Enter a number with up to 6 decimals."
                    : overWallet
                      ? `This wallet holds ${fmtUsdc(wallet ?? ZERO)} test USDC.`
                      : overMax
                        ? `At most ${fmtUsdc(withdrawMax)} can leave without breaking the minimum ratio or the Fender cover.`
                        : tab === "draw"
                          ? `Goes to the draw wallet only. Interest accrues at ${fmtBps(n.rateBps, 2)} a year.`
                          : tab === "repay"
                            ? "Anyone can repay. Interest is paid first, then principal."
                            : tab === "post"
                              ? "Anyone can post collateral. It also cures a margin call once the ratio is back above the minimum."
                              : "Borrower only, and only while the line is Active."
                }
              />
              {repayPreview ? (
                <Rows
                  rows={[
                    ["Interest paid", fmtUsdc(repayPreview.interestPaid)],
                    ["Principal paid", fmtUsdc(repayPreview.principalPaid)],
                    ["Debt after", fmtUsdc(repayPreview.debtAfter)],
                  ]}
                />
              ) : null}
              {postRatio !== null ? <Rows rows={[["Collateral ratio after", fmtRatioBps(postRatio)]]} /> : null}
              {disabledReason && needsBorrower ? <p className="text-[0.82rem] text-steel">{disabledReason}</p> : null}
              {firstFail ? (
                <p className="text-[0.84rem] text-breach">
                  Check {firstFail.n} fails: {firstFail.reason}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                {publicKey ? (
                  <Btn onClick={submit} disabled={!canSend} busy={busy} className="min-w-[9rem]">
                    {TABS.find((t) => t.key === tab)!.label}
                  </Btn>
                ) : (
                  <Btn variant="secondary" onClick={() => setOpen(true)}>
                    Connect wallet
                  </Btn>
                )}
                <span className="text-[0.78rem] text-steel">Simulated before you sign.</span>
              </div>
            </div>
          </Panel>
          <Panel title="Draw checks" meta={draws > ZERO ? `For ${fmtUsdc(draws, 0)} USDC` : "Standing now"}>
            <CovenantChecklist view={view} pool={pool} amount={draws} dense />
          </Panel>
        </div>
      </div>
      {publicKey && positions.data && positions.data.lamports === 0 ? (
        <p className="text-[0.82rem] text-warn">
          This wallet has no devnet SOL for fees. <Link className="underline" href={appPath("/faucet")}>Get some</Link>.
        </p>
      ) : null}
    </article>
  );
}
