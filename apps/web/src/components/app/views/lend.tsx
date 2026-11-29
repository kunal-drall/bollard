"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { TRANCHE, poolMath, type Tranche } from "@bollard/sdk";
import { useMarket, usePositions, useProgram, type Market } from "@/lib/app/hooks";
import { useLineRows, usePoolFigures } from "@/lib/app/derived";
import { depositIxs, redeemIxs } from "@/lib/app/actions";
import { programErrorText } from "@/lib/app/errors";
import { shareValue } from "@/lib/app/models";
import { clusterNow } from "@/lib/app/store";
import { useTx } from "@/lib/app/tx";
import { fmtBps, fmtNav, fmtUsdc, parseUsdc } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { Page, PageHeader, ReadStamp } from "../page-frame";
import { ConnectPrompt, MarketGate, NoSolNotice } from "../states";
import { ConsoleSkeleton } from "../skeletons";
import { AmountField } from "../amount-field";
import { Btn, Notice, Panel, Rows, Skel, Stat, TextLink, cx } from "../primitives";
import { LiveWaterfall } from "../viz";

const ZERO = BigInt(0);
const META = {
  [TRANCHE.SENIOR]: { name: "Senior", symbol: "blUSDC" },
  [TRANCHE.FENDER]: { name: "Fender", symbol: "bfUSDC" },
} as const;

export function LendView() {
  const market = useMarket();
  return (
    <Page>
      <PageHeader
        title="Lend"
        aside={<ReadStamp updatedAt={market.poolState.updatedAt} stale={!!market.poolState.error} fetching={market.poolState.fetching} />}
      >
        Deposit test USDC into one of two tranches. Shares are priced at NAV; redemptions pay at NAV from the pool&apos;s
        free cash, as long as the cash buffer and the Fender minimum still hold.
      </PageHeader>
      <MarketGate market={market} skeleton={<ConsoleSkeleton />}>
        {() => <LendBody market={market} />}
      </MarketGate>
    </Page>
  );
}

function LendBody({ market }: { market: Market }) {
  const pool = market.pool!;
  const snap = usePoolFigures(pool)!;
  const rows = useLineRows(market.lines, pool);
  const { publicKey } = useWallet();
  const positions = usePositions(pool);
  const program = useProgram();
  const { run, busy } = useTx();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // The chosen tranche lives in the URL (?tranche=fender) so it can be linked.
  const tranche: Tranche = search.get("tranche") === "fender" ? TRANCHE.FENDER : TRANCHE.SENIOR;
  const setTranche = (t: Tranche) => {
    const q = new URLSearchParams(search.toString());
    if (t === TRANCHE.FENDER) q.set("tranche", "fender");
    else q.delete("tranche");
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const [mode, setMode] = useState<"deposit" | "redeem">("deposit");
  const [input, setInput] = useState("");

  const amount = parseUsdc(input);
  const invalid = input.trim() !== "" && amount === null;
  const m = META[tranche];
  const supply = tranche === TRANCHE.SENIOR ? pool.seniorSupply : pool.fenderSupply;
  const value = tranche === TRANCHE.SENIOR ? snap.seniorValue : snap.fenderValue;
  const nav = tranche === TRANCHE.SENIOR ? snap.seniorNav : snap.fenderNav;
  const pos = positions.data;
  const shares = pos ? (tranche === TRANCHE.SENIOR ? pos.senior : pos.fender) : null;
  const now = clusterNow();

  const preview =
    amount && amount > ZERO
      ? mode === "deposit"
        ? poolMath.previewDeposit(pool.numbers, pool.cash, supply, tranche, amount, Math.max(now, pool.numbers.seniorLastAccrual))
        : poolMath.previewRedeem(pool.numbers, pool.cash, pool.seniorSupply, pool.fenderSupply, tranche, amount, Math.max(now, pool.numbers.seniorLastAccrual))
      : null;

  const overBalance =
    amount !== null && pos ? (mode === "deposit" ? amount > pos.usdc : shares !== null && amount > shares) : false;
  const blocked = preview && !preview.ok ? programErrorText(preview.error) : null;
  const canSend = !!publicKey && !!amount && amount > ZERO && !invalid && !overBalance && !!preview?.ok && !busy;

  const submit = async () => {
    if (!publicKey || !amount || !preview?.ok) return;
    if (mode === "deposit") {
      const got = "shares" in preview ? preview.shares : ZERO;
      const sig = await run({
        label: `Deposit into ${m.name}`,
        build: () => depositIxs(program, pool, publicKey, tranche, amount),
        success: `Deposited ${fmtUsdc(amount)} USDC into ${m.name} for ${fmtUsdc(got)} ${m.symbol}`,
      });
      if (sig) setInput("");
    } else {
      const paid = "payout" in preview ? preview.payout : ZERO;
      const sig = await run({
        label: `Redeem ${m.name}`,
        build: () => redeemIxs(program, pool, publicKey, tranche, amount),
        success: `Redeemed ${fmtUsdc(amount)} ${m.symbol} for ${fmtUsdc(paid)} USDC`,
      });
      if (sig) setInput("");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        <fieldset className="grid gap-px border border-seam bg-seam sm:grid-cols-2">
          <legend className="sr-only">Tranche</legend>
          <TrancheOption
            checked={tranche === TRANCHE.SENIOR}
            onSelect={() => setTranche(TRANCHE.SENIOR)}
            name="Senior"
            symbol="blUSDC"
            nav={snap.seniorNav}
            value={snap.seniorValue}
            swatch="bg-ink"
          >
            Paid first. Its claim grows toward a {fmtBps(pool.numbers.seniorTargetBps, 2)} yearly target. It loses money only
            if losses exceed Fender&apos;s whole value, {fmtUsdc(snap.fenderValue, 0)} USDC today. Deposits stop when they would
            leave Fender under {fmtBps(pool.numbers.minFenderBps, 0)} of the pool.
          </TrancheOption>
          <TrancheOption
            checked={tranche === TRANCHE.FENDER}
            onSelect={() => setTranche(TRANCHE.FENDER)}
            name="Fender"
            symbol="bfUSDC"
            nav={snap.fenderNav}
            value={snap.fenderValue}
            swatch="bg-rope"
          >
            Takes every loss first. Keeps whatever the pool earns beyond Senior&apos;s claim, so its return moves with how the
            lines perform. Redemptions stop when they would leave Fender under its minimum while Senior is outstanding.
          </TrancheOption>
        </fieldset>

        <Panel
          title={`${mode === "deposit" ? "Deposit into" : "Redeem from"} ${m.name}`}
          meta={
            <div role="tablist" aria-label="Action" className="flex border border-seam">
              {(["deposit", "redeem"] as const).map((k) => (
                <button
                  key={k}
                  role="tab"
                  type="button"
                  aria-selected={mode === k}
                  onClick={() => {
                    setMode(k);
                    setInput("");
                  }}
                  className={cx(
                    "px-3 py-1 font-mono text-[0.64rem] uppercase tracking-[0.08em]",
                    mode === k ? "bg-ink text-concrete" : "text-steel hover:text-ink",
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          }
        >
          {!publicKey ? (
            <ConnectPrompt title="Connect a wallet to lend">
              <p>
                You will need devnet SOL for fees and Bollard&apos;s test USDC, from the{" "}
                <TextLink href={appPath("/faucet")}>faucet</TextLink>.
              </p>
            </ConnectPrompt>
          ) : (
            <div className="flex flex-col gap-5">
              {pos && pos.lamports === 0 ? <NoSolNotice /> : null}
              {mode === "deposit" && pool.numbers.pausedDeposits ? (
                <Notice tone="warn" title="Deposits are paused">The Guardian or Risk Council paused deposits. Redemptions still work.</Notice>
              ) : null}
              <AmountField
                label={mode === "deposit" ? "Amount" : "Shares to redeem"}
                unit={mode === "deposit" ? "USDC" : m.symbol}
                value={input}
                onChange={setInput}
                invalid={invalid || overBalance}
                max={pos ? (mode === "deposit" ? pos.usdc : shares) : undefined}
                maxLabel={mode === "deposit" ? "Wallet" : "Held"}
                hint={
                  invalid ? (
                    "Enter a number with up to 6 decimals."
                  ) : overBalance ? (
                    mode === "deposit" ? (
                      <>
                        You hold {fmtUsdc(pos?.usdc ?? ZERO)} test USDC. <TextLink href={appPath("/faucet")}>Get more</TextLink>.
                      </>
                    ) : (
                      `You hold ${fmtUsdc(shares ?? ZERO)} ${m.symbol}.`
                    )
                  ) : pos && mode === "deposit" && pos.usdc === ZERO ? (
                    <>
                      This wallet has no test USDC. <TextLink href={appPath("/faucet")}>Get some from the faucet</TextLink>.
                    </>
                  ) : null
                }
              />

              <Rows
                rows={[
                  [`${m.name} NAV`, fmtNav(nav)],
                  [
                    "You receive",
                    preview?.ok
                      ? "shares" in preview
                        ? `${fmtUsdc(preview.shares)} ${m.symbol}`
                        : `${fmtUsdc(preview.payout)} USDC`
                      : "–",
                  ],
                  mode === "deposit"
                    ? [`${m.name} value after`, amount && preview?.ok ? fmtUsdc(value + amount, 0) : fmtUsdc(value, 0)]
                    : ["Free cash in pool", fmtUsdc(snap.freeCash, 0)],
                ]}
              />

              {blocked ? (
                <Notice tone="breach" title={blocked.title}>
                  {blocked.detail} The program would reject this, so nothing will be sent.
                </Notice>
              ) : null}

              <div className="flex flex-wrap items-center gap-3">
                <Btn onClick={submit} disabled={!canSend} busy={busy} className="min-w-[10rem]">
                  {mode === "deposit" ? `Deposit into ${m.name}` : `Redeem ${m.symbol}`}
                </Btn>
                <span className="text-[0.8rem] text-steel">Simulated on devnet before your wallet asks to sign.</span>
              </div>
            </div>
          )}
        </Panel>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <Panel title="Your position">
          {!publicKey ? (
            <p className="text-[0.86rem] text-steel">Connect a wallet to see its balances and what its shares are worth at NAV.</p>
          ) : !pos ? (
            <div className="flex flex-col gap-3">
              <Skel h={18} />
              <Skel h={18} />
              <Skel h={18} />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-6 gap-y-5">
              <Stat size="sm" label="Test USDC" value={fmtUsdc(pos.usdc)} />
              <Stat size="sm" label="Devnet SOL" value={(pos.lamports / 1e9).toFixed(3)} />
              <Stat
                size="sm"
                label="Senior"
                value={fmtUsdc(pos.senior)}
                unit="blUSDC"
                sub={`Worth ${fmtUsdc(shareValue(pos.senior, pool.seniorSupply, snap.seniorValue))} USDC`}
              />
              <Stat
                size="sm"
                label="Fender"
                value={fmtUsdc(pos.fender)}
                unit="bfUSDC"
                sub={`Worth ${fmtUsdc(shareValue(pos.fender, pool.fenderSupply, snap.fenderValue))} USDC`}
              />
            </div>
          )}
        </Panel>
        <Panel title="Who loses first" meta="Live values">
          {rows ? <LiveWaterfall figures={rows.map((r) => r.fig)} fender={snap.fenderValue} senior={snap.seniorValue} /> : <Skel h={120} />}
        </Panel>
      </div>
    </div>
  );
}

function TrancheOption({
  checked,
  onSelect,
  name,
  symbol,
  nav,
  value,
  swatch,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  name: string;
  symbol: string;
  nav: number;
  value: bigint;
  swatch: string;
  children: React.ReactNode;
}) {
  return (
    <label
      className={cx(
        "relative flex cursor-pointer flex-col gap-3 bg-slab p-5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-rope",
        checked ? "shadow-[inset_0_0_0_2px_var(--rope)]" : "hover:bg-concrete/60",
      )}
    >
      <input type="radio" name="tranche" className="sr-only" checked={checked} onChange={onSelect} />
      <span className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <i className={cx("h-3 w-3", swatch)} aria-hidden />
          <span className="display text-[1.5rem] font-semibold">{name}</span>
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-steel">{symbol}</span>
        </span>
        <span
          aria-hidden
          className={cx("h-4 w-4 rounded-full border-[1.5px]", checked ? "border-rope bg-rope shadow-[inset_0_0_0_3px_var(--slab)]" : "border-steel")}
        />
      </span>
      <span className="text-[0.86rem] leading-relaxed text-steel">{children}</span>
      <span className="mt-auto flex gap-6 border-t border-seam pt-3">
        <span>
          <span className="label block">NAV</span>
          <span className="num mt-1 block text-[0.95rem]">{fmtNav(nav)}</span>
        </span>
        <span>
          <span className="label block">Value</span>
          <span className="num mt-1 block text-[0.95rem]">{fmtUsdc(value, 0)}</span>
        </span>
      </span>
    </label>
  );
}
