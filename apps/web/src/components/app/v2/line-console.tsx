"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { v2 } from "@bollard/sdk";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { StateChip } from "@/components/ui/state-chip";
import { appPath } from "@/components/brand/links";
import { usePositionsV2, useProgramV2, useValuationInputs, type MarketV2 } from "@/lib/app/v2/hooks";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { isSolMint, lineFiguresV2, poolSnapshot, type AssetView, type LineViewV2 } from "@/lib/app/v2/models";
import { canClose, drawChecklistV2, maxWithdrawV2, valueAfter } from "@/lib/app/v2/covenants";
import { closeLineIxs, drawIxsV2, postCollateralIxsV2, repayIxsV2, withdrawCollateralIxsV2 } from "@/lib/app/v2/actions";
import { explainErrorV2 } from "@/lib/app/v2/errors";
import { fmtAmount, parseAmount, toAmountInput } from "@/lib/app/v2/history";
import { clusterNow, useNow } from "@/lib/app/store";
import { useTx } from "@/lib/app/tx";
import { useWalletModal } from "@/lib/app/wallet-modal";
import { fmtBps, fmtDate, fmtRatioBps, fmtUsdc, ratioBpsOf } from "@/lib/app/format";
import { Countdown, Freshness } from "../timers";
import { CollateralGauge } from "../viz";
import { Btn, Cell, CheckMark, DemoDeskBadge, Grid, Notice, Panel, Rows, Stat, TextLink, cx } from "../primitives";
import { LineStatusNoticeV2, ReportHashV2, stateNameV2 } from "./lines";
import { PriceTag } from "./viz";

const ZERO = BigInt(0);
type Tab = "draw" | "repay" | "post" | "withdraw";
const TABS: Array<{ key: Tab; label: string }> = [
  { key: "draw", label: "Draw" },
  { key: "repay", label: "Repay" },
  { key: "post", label: "Post collateral" },
  { key: "withdraw", label: "Withdraw" },
];

/** The collateral console: every held asset with its price, haircut, cap and what it counts for, against the line's marks. */
export function CollateralConsole({ market, view }: { market: MarketV2; view: LineViewV2 }) {
  const pool = market.pool!;
  const assets = market.assets ?? [];
  const inputs = useValuationInputs(pool, market.assets);
  const fig = useMemo(() => (inputs ? lineFiguresV2(view, pool, inputs.assets, inputs.prices, clusterNow()) : null), [view, pool, inputs]);
  if (!fig) return null;
  const n = fig.line;
  const sym = pool.symbols.stable;
  const held = n.positions.map((p, slot) => ({ ...p, slot })).filter((p) => p.amount > ZERO);
  const slotVal = (slot: number) => fig.valuation?.slots.find((s) => s.slot === slot);
  return (
    <div className="flex flex-col gap-5">
      <CollateralGauge ratioBps={fig.value === null ? null : fig.ratioBps} minBps={n.minCollateralBps} callBps={n.callCollateralBps} />
      {fig.value === null ? (
        <Notice tone="warn" title="Collateral can't be valued right now">
          A held asset&apos;s Pyth price is older than the pool&apos;s {pool.numbers.maxPriceAge}s limit. Draws and withdrawals wait for a fresh price; a crank
          without a price only checks attestation freshness. The devnet feed normally updates every few seconds.
        </Notice>
      ) : null}
      {held.length === 0 ? (
        <p className="text-[0.86rem] text-steel">No collateral posted yet. The first post of a mint takes the next of the line&apos;s four slots.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] border-collapse text-left">
            <caption className="sr-only">Collateral positions and how each one is counted</caption>
            <thead>
              <tr className="border-b border-seam">
                {["Asset", "Held", "Price", "Market value", "Haircut", "Cap", "Counts for"].map((h) => (
                  <th key={h} scope="col" className="label py-2 pr-3 font-normal last:pr-0 last:text-right">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-seam">
              {held.map((p) => {
                const a = assets.find((x) => x.mintKey === p.mint);
                const s = slotVal(p.slot);
                const price = a && !a.par ? pool.prices.find((x) => x.feedId === a.numbers.feedId) : undefined;
                const capped = s ? s.counted < s.haircutValue : false;
                return (
                  <tr key={p.slot} className="align-top">
                    <td className="py-2.5 pr-3 text-[0.86rem] font-medium">
                      {a?.symbol ?? p.mint.slice(0, 4)}
                      {a && !a.numbers.enabled ? <span className="block text-[0.68rem] font-normal text-steel">disabled for new posts</span> : null}
                    </td>
                    <td className="num py-2.5 pr-3 text-[0.8rem]">{fmtAmount(p.amount, a?.decimals ?? 6)}</td>
                    <td className="py-2.5 pr-3">{a?.par ? <span className="num text-[0.8rem] text-steel">par</span> : <PriceTag compact price={price} maxAge={pool.numbers.maxPriceAge} />}</td>
                    <td className="num py-2.5 pr-3 text-[0.8rem]">{s ? fmtUsdc(s.market) : "–"}</td>
                    <td className="num py-2.5 pr-3 text-[0.8rem]">{fmtBps(a?.numbers.haircutBps ?? 0, 0)}</td>
                    <td className={cx("num py-2.5 pr-3 text-[0.8rem]", capped && "text-warn")}>
                      {fmtBps(a?.numbers.maxShareBps ?? 0, 0)}
                      {capped ? <span className="block text-[0.66rem]">binding</span> : null}
                    </td>
                    <td className="num py-2.5 text-right text-[0.84rem]">{s ? fmtUsdc(s.counted) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-ink">
                <td className="py-2.5 pr-3 text-[0.84rem] font-medium" colSpan={3}>
                  Total
                </td>
                <td className="num py-2.5 pr-3 text-[0.8rem]">{fig.valuation ? fmtUsdc(fig.valuation.market) : "–"}</td>
                <td colSpan={2} />
                <td className="num py-2.5 text-right text-[0.9rem] font-medium">{fig.value === null ? "–" : `${fmtUsdc(fig.value)}`}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <Rows
        rows={[
          ["Debt (principal + interest)", `${fmtUsdc(fig.debt)} ${sym}`],
          ["Collateral value counted", fig.value === null ? "Can't value" : `${fmtUsdc(fig.value)} ${sym}`],
          ["Unsecured", fig.unsecured === null ? "–" : `${fmtUsdc(fig.unsecured)} ${sym}`],
          ["Fender can absorb", `${fmtUsdc(poolSnapshot(pool, clusterNow()).fenderValue, 0)} ${sym}`],
        ]}
      />
      <p className="text-[0.78rem] leading-relaxed text-steel">
        Each asset counts at its market value less its haircut, and no asset counts for more than its cap (max share) of the line&apos;s total. The pool&apos;s
        stable counts at par. Below {fmtBps(n.callCollateralBps, 0)} of debt anyone&apos;s crank margin-calls the line; at {fmtBps(n.minCollateralBps, 0)} or
        more a call is cured, by a post, a repayment or a price recovery.
      </p>
    </div>
  );
}

/** The v2 draw checklist, re-evaluated every second. */
export function DrawChecksV2({ market, view, amount }: { market: MarketV2; view: LineViewV2; amount: bigint }) {
  const tick = useNow();
  const inputs = useValuationInputs(market.pool, market.assets);
  if (!inputs) return null;
  const { rows, firstFailure } = drawChecklistV2(view, market.pool!, inputs.assets, inputs.prices, amount, tick || clusterNow());
  const passed = rows.filter((r) => r.pass).length;
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <p className={cx("text-[0.9rem] font-medium", firstFailure ? "text-breach" : "text-ok")}>
          {firstFailure ? `Draw blocked at check ${firstFailure.n}` : amount > ZERO ? "This draw passes every check" : "Every draw check passes now"}
        </p>
        <span className="num text-[0.74rem] text-steel">
          {passed}/{rows.length} pass
        </span>
      </div>
      <ol className="divide-y divide-seam border-y border-seam">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[1.4rem_1rem_minmax(0,1fr)] items-start gap-x-2.5 py-2">
            <span className="num pt-px text-[0.72rem] text-steel">{r.n}</span>
            <span className="pt-0.5">
              <CheckMark pass={r.pass} />
            </span>
            <div className="min-w-0">
              <p className={cx("text-[0.86rem] leading-snug", r.pass ? "text-ink" : "font-medium text-breach")}>{r.label}</p>
              <p className="num mt-0.5 text-[0.72rem] leading-relaxed text-steel">{r.reason}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * A borrower's console for one v2 line: limits, the collateral console, the
 * attestation, the draw checklist and the four line actions (SOL or the stable
 * for collateral).
 */
export function LineConsoleV2({ market, view, readOnlyReason }: { market: MarketV2; view: LineViewV2; readOnlyReason?: string }) {
  const pool = market.pool!;
  const assets = market.assets ?? [];
  const { publicKey } = useWallet();
  const program = useProgramV2();
  const positions = usePositionsV2(pool);
  const { run, busy } = useTx();
  const { setOpen } = useWalletModal();
  const { href } = usePoolChoice();
  const inputs = useValuationInputs(pool, market.assets);
  const [tab, setTab] = useState<Tab>("draw");
  const [input, setInput] = useState("");
  const postable = assets.filter((a) => a.numbers.enabled);
  const heldMints = view.numbers.positions.filter((p) => p.amount > ZERO).map((p) => p.mint);
  const withdrawable = assets.filter((a) => heldMints.includes(a.mintKey));
  const [assetKey, setAssetKey] = useState<string>("");
  const list = tab === "withdraw" ? withdrawable : postable;
  const asset: AssetView | undefined = list.find((a) => a.mintKey === assetKey) ?? list[0];
  const sym = pool.symbols.stable;

  const fig = useMemo(() => (inputs ? lineFiguresV2(view, pool, inputs.assets, inputs.prices, clusterNow()) : null), [view, pool, inputs]);
  if (!fig || !inputs) return null;
  const n = fig.line;
  const pos = positions.data;
  const isBorrower = !!publicKey && view.borrower.equals(publicKey);
  const decimals = tab === "post" || tab === "withdraw" ? asset?.decimals ?? 6 : 6;
  const amount = parseAmount(input, decimals);
  const invalid = input.trim() !== "" && amount === null;
  const now = clusterNow();
  const valued = fig.valuation !== null;

  const walletOf = (a: AssetView | undefined): bigint | null => {
    if (!pos || !a) return null;
    if (a.isStable) return pos.stable;
    if (isSolMint(a.mint)) {
      // Native SOL can be wrapped on the way; keep enough for fees and two vaults' rent.
      const spare = BigInt(Math.max(0, pos.lamports - 6_000_000));
      return pos.wsol + spare;
    }
    return null;
  };
  const wallet = tab === "repay" || tab === "draw" ? pos?.stable ?? null : walletOf(asset);
  const withdrawMax = tab === "withdraw" && asset ? maxWithdrawV2(view, pool, inputs.assets, inputs.prices, asset.mintKey, now + 120) : null;
  const repayMax = wallet === null ? fig.debt : wallet < fig.debt ? wallet : fig.debt;
  const max = { draw: fig.maxDraw, repay: repayMax, post: wallet, withdraw: withdrawMax }[tab];
  const needsBorrower = tab === "draw" || tab === "withdraw";
  const drawCheck = tab === "draw" && amount && amount > ZERO ? drawChecklistV2(view, pool, inputs.assets, inputs.prices, amount, now) : null;
  const overWallet = (tab === "repay" || tab === "post") && amount !== null && wallet !== null && amount > wallet;
  const overMax = tab === "withdraw" && amount !== null && withdrawMax !== null && amount > withdrawMax;
  const repayPreview = tab === "repay" && amount && amount > ZERO ? v2.poolMath.previewRepayV2(view.numbers, pool.numbers, amount, Math.max(now, view.numbers.lastAccrual)) : null;
  const afterValue =
    (tab === "post" || tab === "withdraw") && asset && amount && amount > ZERO
      ? valueAfter(view, pool, inputs.assets, inputs.prices, asset.mintKey, tab === "post" ? amount : -amount)
      : null;
  const ratioAfter = afterValue !== null && fig.debt > ZERO ? ratioBpsOf(afterValue, fig.debt) : null;
  const newSlot = tab === "post" && asset && !heldMints.includes(asset.mintKey);
  const slotsFull = newSlot && heldMints.length >= v2.MAX_POSITIONS;
  const postNeedsBorrower = newSlot && !isBorrower;
  const disabledReason = !publicKey
    ? null
    : needsBorrower && !isBorrower
      ? readOnlyReason ?? "Only the line's borrower key can draw or withdraw collateral."
      : postNeedsBorrower
        ? `Only the borrower can add a new asset to the line; anyone can top up an asset it already holds.`
        : slotsFull
          ? "All four collateral slots are in use."
          : tab === "withdraw" && withdrawMax === null
            ? "The collateral can't be valued right now, so a withdrawal against debt would fail."
            : null;
  const canSend =
    !!publicKey && !disabledReason && !!amount && amount > ZERO && !invalid && !drawCheck?.firstFailure && !overWallet && !overMax && !busy && (tab !== "post" && tab !== "withdraw" ? true : !!asset);

  const submit = async () => {
    if (!publicKey || !amount) return;
    const a = fmtUsdc(amount);
    let spec;
    if (tab === "draw") spec = { label: "Draw", build: () => drawIxsV2(program, pool, assets, view, publicKey, amount), success: `Drew ${a} ${sym} from ${view.label}` };
    else if (tab === "repay") spec = { label: "Repay", build: () => repayIxsV2(program, pool, assets, view, publicKey, amount, valued), success: `Repaid ${a} ${sym} on ${view.label}` };
    else if (tab === "post")
      spec = {
        label: "Post collateral",
        build: () => postCollateralIxsV2(program, pool, assets, view, asset!, publicKey, amount, pos, valued),
        success: `Posted ${fmtAmount(amount, asset!.decimals)} ${asset!.symbol} to ${view.label}`,
      };
    else
      spec = {
        label: "Withdraw collateral",
        build: () => withdrawCollateralIxsV2(program, pool, assets, view, asset!, publicKey, amount, pos),
        success: `Withdrew ${fmtAmount(amount, asset!.decimals)} ${asset!.symbol} from ${view.label}`,
      };
    const sig = await run({ ...spec, explain: explainErrorV2 });
    if (sig) setInput("");
  };

  const fmtMax = (v: bigint) => (tab === "post" || tab === "withdraw" ? fmtAmount(v, decimals) : fmtUsdc(v));

  return (
    <article className="flex flex-col gap-4" aria-label={view.label}>
      <header className="flex flex-col gap-3 border border-seam bg-slab p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="display text-[1.75rem] font-semibold">{view.label}</h2>
          <StateChip state={stateNameV2(view)} />
          <DemoDeskBadge />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SwlStamp value={fmtUsdc(n.limit, 0)} unit={sym} className="text-ink" />
          <TextLink href={href(appPath(`/lines/${view.id}`))} className="text-[0.84rem]">
            Line #{view.id} details
          </TextLink>
        </div>
      </header>

      <LineStatusNoticeV2 view={view} symbol={sym} />

      <Grid className="grid-cols-2 lg:grid-cols-5">
        <Cell>
          <Stat label="Drawn" value={fmtUsdc(n.principal, 0)} unit={sym} />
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
          <Stat label="Max draw now" value={fmtUsdc(fig.maxDraw, 0)} sub={valued || !fig.needsOracle ? "After every check" : "Waiting for a fresh price"} />
        </Cell>
        <Cell className="col-span-2 lg:col-span-1">
          <Stat label="Matures" value={fmtDate(n.maturity)} size="sm" sub={<>in <Countdown to={n.maturity} done="matured" /></>} />
        </Cell>
      </Grid>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Collateral console" meta={`${view.numbers.positions.filter((p) => p.amount > ZERO).length}/${v2.MAX_POSITIONS} slots`}>
            <CollateralConsole market={market} view={view} />
          </Panel>
          <Panel title="Attestation" meta="Harbormaster">
            <Freshness last={n.lastAttestation} maxAge={pool.numbers.maxAttestationAge} />
            <Rows
              className="mt-4"
              rows={[
                ["Attested equity", <span key="eq" className={n.lastEquity < n.minEquity ? "text-breach" : undefined}>{fmtUsdc(n.lastEquity, 0)}</span>],
                ["Equity covenant", fmtUsdc(n.minEquity, 0)],
                ["Last report hash", <ReportHashV2 key="rh" view={view} />],
              ]}
            />
            {view.desk && !view.desk.attest ? <p className="mt-3 text-[0.8rem] text-steel">The Harbormaster does not attest this demo desk: {view.desk.reason}.</p> : null}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Act on this line" meta={readOnlyReason ? "Read-only preview" : isBorrower ? "Your line" : undefined}>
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
              {(tab === "post" || tab === "withdraw") && list.length ? (
                <fieldset>
                  <legend className="label mb-1.5">Asset</legend>
                  <div className="flex flex-wrap gap-2">
                    {list.map((a) => (
                      <label
                        key={a.mintKey}
                        className={cx(
                          "inline-flex cursor-pointer items-center gap-2 rounded-[2px] border px-3 py-1.5 text-[0.84rem] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-rope",
                          asset?.mintKey === a.mintKey ? "border-ink bg-ink text-concrete" : "border-seam hover:border-ink",
                        )}
                      >
                        <input
                          type="radio"
                          name={`asset-${view.key}`}
                          className="sr-only"
                          checked={asset?.mintKey === a.mintKey}
                          onChange={() => {
                            setAssetKey(a.mintKey);
                            setInput("");
                          }}
                        />
                        {a.symbol}
                        <span className={cx("font-mono text-[0.6rem] uppercase tracking-[0.06em]", asset?.mintKey === a.mintKey ? "text-concrete/70" : "text-steel")}>
                          {a.par ? "par" : `haircut ${fmtBps(a.numbers.haircutBps, 0)}`}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              {(tab === "post" || tab === "withdraw") && !list.length ? (
                <p className="text-[0.84rem] text-steel">{tab === "withdraw" ? "This line holds no collateral." : "No collateral asset is enabled for posting."}</p>
              ) : (
                <AmountField2
                  label={{ draw: "Draw amount", repay: "Repay amount", post: "Collateral to post", withdraw: "Collateral to withdraw" }[tab]}
                  unit={tab === "post" || tab === "withdraw" ? asset?.symbol ?? "" : sym}
                  value={input}
                  onChange={setInput}
                  invalid={invalid || overWallet || overMax}
                  max={max}
                  maxText={max !== null && max !== undefined ? fmtMax(max) : null}
                  maxLabel={{ draw: "Max", repay: wallet !== null && wallet < fig.debt ? "Wallet" : "All debt", post: "Wallet", withdraw: "Max" }[tab]}
                  decimals={decimals}
                  disabled={!!disabledReason && (needsBorrower || !!postNeedsBorrower)}
                  hint={
                    invalid
                      ? `Enter a number with up to ${decimals} decimals.`
                      : overWallet
                        ? `This wallet holds less than that.`
                        : overMax
                          ? `At most ${fmtMax(withdrawMax ?? ZERO)} can leave without breaking the minimum ratio or the Fender cover.`
                          : tab === "draw"
                            ? `Goes to the draw wallet only. Interest accrues at ${fmtBps(n.rateBps, 2)} a year.`
                            : tab === "repay"
                              ? "Anyone can repay. Interest is paid first, then principal."
                              : tab === "post"
                                ? asset && isSolMint(asset.mint)
                                  ? "SOL is wrapped on the way in; anyone can top up an asset the line already holds."
                                  : "Anyone can top up an asset the line already holds. A post at or above the minimum cures a margin call."
                                : asset && isSolMint(asset.mint)
                                  ? "Borrower only. Withdrawn SOL is unwrapped back to your wallet."
                                  : "Borrower only, while the line is Active (or leftovers after a default)."
                  }
                />
              )}
              {repayPreview ? (
                <Rows
                  rows={[
                    ["Interest paid", fmtUsdc(repayPreview.interestPaid)],
                    ["Principal paid", fmtUsdc(repayPreview.principalPaid)],
                    ["Debt after", fmtUsdc(repayPreview.debtAfter)],
                  ]}
                />
              ) : null}
              {afterValue !== null ? (
                <Rows
                  rows={[
                    ["Collateral value after", `${fmtUsdc(afterValue)} ${sym}`],
                    ["Ratio after", ratioAfter === null ? "No debt" : fmtRatioBps(ratioAfter)],
                  ]}
                />
              ) : null}
              {disabledReason ? <p className="text-[0.82rem] text-steel">{disabledReason}</p> : null}
              {drawCheck?.firstFailure ? (
                <p className="text-[0.84rem] text-breach">
                  Check {drawCheck.firstFailure.n} fails: {drawCheck.firstFailure.reason}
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
                <span className="text-[0.78rem] text-steel">Simulated before you sign. Valued with the live Pyth price.</span>
              </div>
              {publicKey && canClose(n) && (isBorrower || publicKey.equals(pool.account.authority)) ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-seam pt-4">
                  <p className="text-[0.84rem] text-steel">This line owes nothing and holds no collateral. Closing it is final.</p>
                  <Btn
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void run({ label: "Close line", build: () => closeLineIxs(program, pool, publicKey, view.address), success: `${view.label} closed`, explain: explainErrorV2 })}
                  >
                    Close line
                  </Btn>
                </div>
              ) : null}
            </div>
          </Panel>
          <Panel title="Draw checks" meta={tab === "draw" && amount && amount > ZERO ? `For ${fmtUsdc(amount, 0)} ${sym}` : "Standing now"}>
            <DrawChecksV2 market={market} view={view} amount={tab === "draw" && amount ? amount : ZERO} />
          </Panel>
        </div>
      </div>
      {publicKey && pos && pos.lamports === 0 ? (
        <p className="text-[0.82rem] text-warn">
          This wallet has no devnet SOL for fees. <Link className="underline" href={appPath("/faucet")}>Get some</Link>.
        </p>
      ) : null}
    </article>
  );
}

/** AmountField for any decimals (SOL has 9). */
function AmountField2({
  label,
  unit,
  value,
  onChange,
  invalid,
  max,
  maxText,
  maxLabel,
  decimals,
  disabled,
  hint,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  max: bigint | null | undefined;
  maxText: string | null;
  maxLabel: string;
  decimals: number;
  disabled?: boolean;
  hint?: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="label">
          {label}
        </label>
        {max !== null && max !== undefined && maxText ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(toAmountInput(max, decimals))}
            className="num text-[0.72rem] text-rope-ink underline decoration-rope/30 underline-offset-[3px] hover:decoration-rope disabled:text-steel disabled:no-underline"
          >
            {maxLabel} {maxText}
          </button>
        ) : null}
      </div>
      <div className={cx("flex h-12 items-center border bg-concrete focus-within:border-rope", invalid ? "border-breach" : "border-seam", disabled && "opacity-60")}>
        <input
          id={id}
          name={label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          placeholder="0.00"
          value={value}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
          className="num h-full min-w-0 flex-1 bg-transparent px-3 text-[1.15rem] text-ink outline-none placeholder:text-steel/60"
        />
        <span className="pr-3 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-steel">{unit}</span>
      </div>
      {hint ? <div className="text-[0.8rem] leading-snug text-steel">{hint}</div> : null}
    </div>
  );
}
