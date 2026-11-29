"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { Transaction } from "@solana/web3.js";
import { v2 } from "@bollard/sdk";
import { useEpochs, useMarketV2, usePoolSnapshot, usePositionsV2, useProgramV2, useLineRowsV2, type MarketV2 } from "@/lib/app/v2/hooks";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import {
  cancelRedeemIxs,
  claimRedeemIxs,
  depositIxsV2,
  processEpochIxs,
  redeemFenderIxs,
  requestRedeemIxs,
  thawFenderIxs,
  unlockFenderIxs,
} from "@/lib/app/v2/actions";
import { explainErrorV2, programErrorTextV2 } from "@/lib/app/v2/errors";
import { claimPreview, shareValueV2, type EpochView, type PoolBundleV2, type PositionsV2 } from "@/lib/app/v2/models";
import { TxFailure } from "@/lib/app/errors";
import { clusterNow, invalidate, useNow } from "@/lib/app/store";
import { useTx } from "@/lib/app/tx";
import { useToast } from "@/lib/app/toast";
import { fmtBps, fmtDate, fmtDuration, fmtNav, fmtRatioBps, fmtTime, fmtUsdc, parseUsdc, ratioBpsOf } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { Page, PageHeader } from "../../page-frame";
import { ConnectPrompt, NoSolNotice } from "../../states";
import { ConsoleSkeleton } from "../../skeletons";
import { AmountField } from "../../amount-field";
import { Btn, ExplorerLink, Notice, Panel, Rows, Skel, Stat, TextLink, cx } from "../../primitives";
import { Countdown } from "../../timers";
import { MarketGateV2, PoolStrip } from "../gate";
import { EpochBar, WaterfallV2, WindowBar } from "../viz";

const ZERO = BigInt(0);
const { TRANCHE, poolMath } = v2;
type Tranche = v2.Tranche;
const SLIPPAGE = [10, 50, 100] as const;

export function LendViewV2() {
  const { choice } = usePoolChoice();
  const market = useMarketV2(choice!);
  return (
    <Page>
      <PageHeader title="Lend" aside={<PoolStrip market={market} />}>
        Deposit test {market.config.stable.symbol} into Senior or Fender. Each tranche needs a demo credential first. Senior exits through a redemption queue
        settled by epoch; Fender is locked for a while after each deposit and redeems inside windows.
      </PageHeader>
      <MarketGateV2 market={market} skeleton={<ConsoleSkeleton />}>
        {() => <Body market={market} />}
      </MarketGateV2>
    </Page>
  );
}

function Body({ market }: { market: MarketV2 }) {
  const pool = market.pool!;
  const snap = usePoolSnapshot(pool)!;
  const rows = useLineRowsV2(market.lines, pool, market.assets);
  const { publicKey } = useWallet();
  const positions = usePositionsV2(pool);
  const epochs = useEpochs(market.config);
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tranche: Tranche = search.get("tranche") === "fender" ? TRANCHE.FENDER : TRANCHE.SENIOR;
  const setTranche = (t: Tranche) => {
    const q = new URLSearchParams(search.toString());
    if (t === TRANCHE.FENDER) q.set("tranche", "fender");
    else q.delete("tranche");
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const p = pool.numbers;
  const pos = positions.data;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        <fieldset className="grid gap-px border border-seam bg-seam sm:grid-cols-2">
          <legend className="sr-only">Tranche</legend>
          <TrancheOption checked={tranche === TRANCHE.SENIOR} onSelect={() => setTranche(TRANCHE.SENIOR)} name="Senior" symbol={pool.symbols.senior} nav={snap.seniorNav} value={snap.seniorValue} swatch="bg-ink">
            Paid first; its claim grows toward a {fmtBps(p.seniorTargetBps, 2)} yearly target. It loses money only if losses exceed Fender&apos;s whole value,{" "}
            {fmtUsdc(snap.fenderValue, 0)} {pool.symbols.stable} today. Exits by epoch every {fmtDuration(p.epochLength)}. Needs the lender credential.
          </TrancheOption>
          <TrancheOption checked={tranche === TRANCHE.FENDER} onSelect={() => setTranche(TRANCHE.FENDER)} name="Fender" symbol={pool.symbols.fender} nav={snap.fenderNav} value={snap.fenderValue} swatch="bg-rope">
            Takes every loss first and keeps what the pool earns beyond Senior&apos;s claim.{" "}
            {p.fenderLockup > 0 ? `Locked ${fmtDuration(p.fenderLockup)} after each deposit; ` : ""}
            {p.windowPeriod > 0 ? `redeems in a ${fmtDuration(p.windowLength)} window every ${fmtDuration(p.windowPeriod)}. ` : "redeems at any time. "}
            Needs the professional credential{pool.gated ? " and a place on the allowlist (the share is gated by Token ACL)" : ""}.
          </TrancheOption>
        </fieldset>

        {!publicKey ? (
          <Panel title={`Lend into ${tranche === TRANCHE.SENIOR ? "Senior" : "Fender"}`}>
            <ConnectPrompt title="Connect a wallet to lend">
              <p>
                You will need devnet SOL for fees and test {pool.symbols.stable} from the <TextLink href={appPath("/faucet")}>faucet</TextLink>.
              </p>
            </ConnectPrompt>
          </Panel>
        ) : !pos ? (
          <ConsoleSkeleton />
        ) : (
          <>
            {pos.lamports === 0 ? <NoSolNotice /> : null}
            <Onboarding pool={pool} tranche={tranche} pos={pos} />
            <TradePanel market={market} tranche={tranche} pos={pos} />
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <PositionPanel pool={pool} pos={pos} connected={!!publicKey} snap={snap} epochs={epochs.data} />
        {tranche === TRANCHE.SENIOR ? (
          <QueuePanel pool={pool} pos={pos} epochs={epochs.data} epochsLoading={epochs.status === "loading"} />
        ) : (
          <FenderPanel pool={pool} pos={pos} />
        )}
        <Panel title="Who loses first" meta="Live values">
          {rows ? (
            <WaterfallV2
              lines={rows.map((r) => ({ value: r.fig.value, debt: r.fig.debt }))}
              fender={snap.fenderValue}
              senior={snap.seniorValue}
              recovery={p.recoveryValue}
              symbol={pool.symbols.stable}
            />
          ) : (
            <Skel h={120} />
          )}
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
  children: ReactNode;
}) {
  return (
    <label
      className={cx(
        "relative flex cursor-pointer flex-col gap-3 bg-slab p-5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-rope",
        checked ? "shadow-[inset_0_0_0_2px_var(--rope)]" : "hover:bg-concrete/60",
      )}
    >
      <input type="radio" name="tranche" value={name.toLowerCase()} aria-label={`${name} (${symbol})`} className="sr-only" checked={checked} onChange={onSelect} />
      <span className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <i className={cx("h-3 w-3", swatch)} aria-hidden />
          <span className="display text-[1.5rem] font-semibold">{name}</span>
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.08em] text-steel">{symbol}</span>
        </span>
        <span aria-hidden className={cx("h-4 w-4 rounded-full border-[1.5px]", checked ? "border-rope bg-rope shadow-[inset_0_0_0_3px_var(--slab)]" : "border-steel")} />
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

// ---------------------------------------------------------------------------
// Onboarding: credential, allowlist, thaw (a real sequence, so it is numbered)
// ---------------------------------------------------------------------------

type StepState = "done" | "next" | "blocked";

function Step({ n, state, title, children, action }: { n: number; state: StepState; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 py-3.5">
      <span
        className={cx(
          "num flex h-7 w-7 items-center justify-center rounded-[2px] border-[1.5px] text-[0.72rem]",
          state === "done" ? "border-ok text-ok" : state === "next" ? "border-rope bg-rope text-white" : "border-dashed border-seam text-steel",
        )}
        aria-hidden
      >
        {state === "done" ? "✓" : n}
      </span>
      <div className="min-w-0">
        <p className={cx("text-[0.9rem] font-medium", state === "blocked" && "text-steel")}>
          <span className="sr-only">Step {n}, {state === "done" ? "done" : state === "next" ? "to do now" : "waiting"}: </span>
          {title}
        </p>
        {children ? <div className="mt-1 text-[0.82rem] leading-relaxed text-steel">{children}</div> : null}
        {action ? <div className="mt-3 flex flex-wrap items-center gap-3">{action}</div> : null}
      </div>
    </li>
  );
}

interface CredentialResponse {
  ok: boolean;
  already?: boolean;
  error?: string;
  notice?: string;
  transaction?: string;
  lastValidBlockHeight?: number;
  expiry?: number | null;
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function Onboarding({ pool, tranche, pos }: { pool: PoolBundleV2; tranche: Tranche; pos: PositionsV2 }) {
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const { show } = useToast();
  const [ack, setAck] = useState(false);
  const [asking, setAsking] = useState(false);
  const senior = tranche === TRANCHE.SENIOR;
  const cred = senior ? pos.lender : pos.professional;
  const kind = senior ? "lender" : "professional";
  const schemaName = senior ? "verified lender" : "professional investor";
  const issuer = v2.DEVNET_V2.credentials;
  const gated = !senior && pool.gated;
  const credOk = !cred.required || cred.check.ok;
  const listed = !gated || pos.allowlisted === true;
  const thawed = !gated || (pos.fenderAtaExists && !pos.fenderFrozen);

  const request = async () => {
    if (!publicKey) return;
    setAsking(true);
    try {
      const r = await fetch("/api/credential", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: publicKey.toBase58(), schema: kind }),
      });
      const body = (await r.json().catch(() => ({ ok: false, error: "The credential endpoint is not available on this site." }))) as CredentialResponse;
      if (!r.ok || !body.ok) {
        show({ tone: "error", title: "Credential not issued", body: body.error ?? `The issuer answered ${r.status}.` });
        return;
      }
      if (body.already || !body.transaction) {
        show({ tone: "info", title: "You already hold it", body: "The demo issuer has already attested this wallet." });
        invalidate("v2:positions:");
        return;
      }
      const bytes = fromBase64(body.transaction);
      await run({
        label: senior ? "Lender credential" : "Professional credential",
        prebuilt: async () => ({ tx: Transaction.from(bytes), lastValidBlockHeight: body.lastValidBlockHeight! }),
        success: `Demo ${schemaName} credential issued${gated ? " and allowlisted for Fender" : ""}`,
        explain: explainErrorV2,
        invalidate: ["v2:positions:"],
      });
    } catch (e) {
      show({ tone: "error", title: "Credential not issued", body: e instanceof TxFailure ? e.friendly.detail : "Could not reach the issuer. Try again." });
    } finally {
      setAsking(false);
    }
  };

  const thaw = () =>
    publicKey &&
    void run({
      label: "Thaw Fender account",
      build: async () => thawFenderIxs(pool, publicKey),
      success: `Your ${pool.symbols.fender} account is thawed: Fender deposits can land in it`,
      explain: explainErrorV2,
      invalidate: ["v2:positions:"],
    });

  const all = credOk && listed && thawed;
  const issuerName = issuer?.name ?? "Bollard demo issuer (not KYC)";

  return (
    <Panel title={all ? "Ready to deposit" : "Before your first deposit"} meta={senior ? "Senior" : "Fender"}>
      <ol className="divide-y divide-seam border-y border-seam">
        <Step
          n={1}
          state={credOk ? "done" : "next"}
          title={cred.required ? `Hold the “${schemaName}” credential` : "No credential needed for this tranche"}
          action={
            !credOk ? (
              <>
                <label className="flex cursor-pointer items-start gap-2.5 text-[0.82rem] leading-relaxed text-ink">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--rope)]" />
                  <span>
                    I understand this is a devnet demo credential from the {issuerName}. It is not KYC and says nothing about who I am.
                  </span>
                </label>
                <Btn onClick={request} disabled={!ack || busy || asking} busy={asking}>
                  Request demo credential
                </Btn>
              </>
            ) : null
          }
        >
          {credOk ? (
            cred.required ? (
              <>
                Attested by the {issuerName} on the Solana Attestation Service
                {cred.expiry ? `, valid until ${fmtDate(cred.expiry)}` : ""}. <ExplorerLink address={cred.address!}>attestation</ExplorerLink>
              </>
            ) : (
              "The pool sets no schema for this tranche."
            )
          ) : cred.exists && cred.check.ok === false && cred.check.error === "CredentialExpired" ? (
            "Your credential has expired. Deposits check it; redemptions and claims never do."
          ) : (
            <>
              The program checks a Solana Attestation Service attestation on every {senior ? "Senior" : "Fender"} deposit. This demo issuer gives one to any
              devnet wallet that asks; your wallet pays its rent (about 0.002 SOL){gated ? " and the allowlist entry" : ""}.
            </>
          )}
        </Step>
        {gated ? (
          <Step
            n={2}
            state={listed ? "done" : credOk ? "next" : "blocked"}
            title="Be on the Fender allowlist"
            action={
              !listed && credOk ? (
                <Btn variant="secondary" onClick={request} disabled={busy || asking} busy={asking}>
                  Add me to the allowlist
                </Btn>
              ) : null
            }
          >
            {listed
              ? "Your wallet is on the Token ACL gate list that decides who may hold this pool's Fender."
              : "The gate list is managed by the same demo issuer; it adds your wallet together with the professional credential."}
          </Step>
        ) : null}
        {gated ? (
          <Step
            n={3}
            state={thawed ? "done" : listed && credOk ? "next" : "blocked"}
            title={`Thaw your ${pool.symbols.fender} account`}
            action={
              !thawed && listed ? (
                <Btn onClick={thaw} disabled={busy}>
                  Thaw through Token ACL
                </Btn>
              ) : null
            }
          >
            {thawed
              ? "Your Token-2022 Fender account is thawed, so deposits can mint into it (or into the lockup escrow for you)."
              : "Every Fender account in this pool starts frozen. Token ACL thaws it when the gate finds your wallet on the allowlist; anyone can run the thaw, and you pay a small transient account."}
          </Step>
        ) : null}
        <Step n={gated ? 4 : 2} state={all ? "next" : "blocked"} title="Deposit">
          {all ? "Use the form below." : "Available once the steps above are done."}
        </Step>
      </ol>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Deposit / redeem
// ---------------------------------------------------------------------------

function SlippagePicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="label">Slippage limit</span>
      <div role="radiogroup" aria-label="Slippage limit" className="flex border border-seam">
        {SLIPPAGE.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={value === s}
            onClick={() => onChange(s)}
            className={cx("px-2.5 py-1 font-mono text-[0.66rem]", value === s ? "bg-ink text-concrete" : "text-steel hover:text-ink")}
          >
            {fmtBps(s, s < 100 ? 1 : 0)}
          </button>
        ))}
      </div>
    </div>
  );
}

const minusBps = (v: bigint, bps: number) => (v * BigInt(10_000 - bps)) / BigInt(10_000);

function TradePanel({ market, tranche, pos }: { market: MarketV2; tranche: Tranche; pos: PositionsV2 }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const senior = tranche === TRANCHE.SENIOR;
  const [mode, setMode] = useState<"deposit" | "exit">("deposit");
  const [input, setInput] = useState("");
  const [slip, setSlip] = useState<number>(50);
  const sym = pool.symbols;
  const now = Math.max(clusterNow(), pool.numbers.seniorLastAccrual);
  const amount = parseUsdc(input);
  const invalid = input.trim() !== "" && amount === null;
  const supply = senior ? pool.seniorSupply : pool.fenderSupply;
  const cred = senior ? pos.lender : pos.professional;
  const frozen = !senior && pool.gated && (!pos.fenderAtaExists || pos.fenderFrozen);
  const exitLabel = senior ? "Queue redemption" : "Redeem";
  const snapNow = poolMath.poolSnapshotV2(pool.numbers, pool.seniorSupply, pool.fenderSupply, now);

  let content: ReactNode;
  if (mode === "deposit") {
    const preview = amount && amount > ZERO ? poolMath.previewDepositV2(pool.numbers, supply, tranche, amount, now, { credential: cred.check, lenderSharesFrozen: frozen }) : null;
    const shares = preview && "shares" in preview ? preview.shares ?? null : null;
    const minShares = shares !== null && shares !== undefined ? minusBps(shares, slip) : ZERO;
    const over = amount !== null && amount > pos.stable;
    const blocked = preview && !preview.ok ? programErrorTextV2(preview.error) : null;
    const can = !!amount && amount > ZERO && !invalid && !over && !!preview?.ok && !busy;
    const unlockAt = preview && preview.ok ? preview.unlockAt : 0;
    content = (
      <div className="flex flex-col gap-5">
        {pool.numbers.pausedDeposits ? <Notice tone="warn" title="Deposits are paused">The Guardian or Risk Council paused deposits. Redemptions and claims still work.</Notice> : null}
        <AmountField
          label="Amount"
          unit={sym.stable}
          value={input}
          onChange={setInput}
          invalid={invalid || over}
          max={pos.stable}
          maxLabel="Wallet"
          hint={
            invalid ? (
              "Enter a number with up to 6 decimals."
            ) : over ? (
              <>
                You hold {fmtUsdc(pos.stable)} test {sym.stable}. <TextLink href={appPath("/faucet")}>Get more</TextLink>.
              </>
            ) : pos.stable === ZERO ? (
              <>
                This wallet has no test {sym.stable}. <TextLink href={appPath("/faucet")}>Get some from the faucet</TextLink>.
              </>
            ) : null
          }
        />
        <SlippagePicker value={slip} onChange={setSlip} />
        <Rows
          rows={[
            [`${senior ? "Senior" : "Fender"} NAV`, fmtNav(senior ? snapNow.seniorNav : snapNow.fenderNav)],
            ["You receive", shares ? `${fmtUsdc(shares)} ${senior ? sym.senior : sym.fender}` : "–"],
            ["At least (min_shares)", shares ? `${fmtUsdc(minShares)}` : "–"],
            ...(senior ? [] : ([["Unlocks", unlockAt ? `${fmtTime(unlockAt)}, ${fmtDuration(unlockAt - now)} after deposit` : pool.numbers.fenderLockup > 0 ? `${fmtDuration(pool.numbers.fenderLockup)} after deposit` : "At once"]] as Array<[ReactNode, ReactNode]>)),
          ]}
        />
        {blocked ? (
          <Notice tone="breach" title={blocked.title}>
            {blocked.detail} The program would reject this, so nothing will be sent.
          </Notice>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Btn
            onClick={async () => {
              if (!publicKey || !amount || !preview?.ok) return;
              const sig = await run({
                label: `Deposit into ${senior ? "Senior" : "Fender"}`,
                build: () => depositIxsV2(program, pool, publicKey, tranche, amount, minShares),
                success: `Deposited ${fmtUsdc(amount)} ${sym.stable} for at least ${fmtUsdc(minShares)} ${senior ? sym.senior : sym.fender}`,
                explain: explainErrorV2,
              });
              if (sig) setInput("");
            }}
            disabled={!can}
            busy={busy}
            className="min-w-[10rem]"
          >
            Deposit into {senior ? "Senior" : "Fender"}
          </Btn>
          <span className="text-[0.8rem] text-steel">Simulated on devnet first. The program refuses fewer shares than the minimum.</span>
        </div>
      </div>
    );
  } else if (senior) {
    const over = amount !== null && amount > pos.senior;
    const estimate = amount && amount > ZERO ? shareValueV2(amount, pool.seniorSupply, snapNow.seniorValue) : null;
    const fill =
      amount && amount > ZERO
        ? poolMath.previewProcessEpoch({ ...pool.numbers, queuedShares: pool.numbers.queuedShares + amount, epochEndsAt: 0 }, pool.seniorSupply, now)
        : null;
    const fillBps = fill && fill.ok && fill.requestedShares > ZERO ? ratioBpsOf(fill.filledShares, fill.requestedShares) : null;
    const can = !!amount && amount > ZERO && !invalid && !over && !busy;
    content = (
      <div className="flex flex-col gap-5">
        <AmountField
          label="Shares to queue"
          unit={sym.senior}
          value={input}
          onChange={setInput}
          invalid={invalid || over}
          max={pos.senior}
          maxLabel="Held"
          hint={invalid ? "Enter a number with up to 6 decimals." : over ? `You hold ${fmtUsdc(pos.senior)} ${sym.senior}.` : "Shares move into the queue's escrow now and are paid at the NAV of the epoch that fills them."}
        />
        <Rows
          rows={[
            ["Worth at today's NAV", estimate !== null ? `${fmtUsdc(estimate)} ${sym.stable}` : "–"],
            ["Joins epoch", `${pool.numbers.epochId}, closes ${fmtTime(pool.numbers.epochEndsAt)}`],
            ["If it closed now", fillBps === null ? "–" : `${fmtRatioBps(fillBps)} of the queue would fill`],
          ]}
        />
        <p className="text-[0.8rem] leading-relaxed text-steel">
          Until the epoch is processed you can take these shares back. What it cannot fill rolls into the next epoch committed: it can no longer be
          cancelled, and it counts ahead of Fender exits.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Btn
            onClick={async () => {
              if (!publicKey || !amount) return;
              const sig = await run({
                label: "Queue redemption",
                build: () => requestRedeemIxs(program, pool, publicKey, amount, pos),
                success: `Queued ${fmtUsdc(amount)} ${sym.senior} into epoch ${pool.numbers.epochId}`,
                explain: explainErrorV2,
              });
              if (sig) setInput("");
            }}
            disabled={!can}
            busy={busy}
          >
            Queue {amount ? fmtUsdc(amount) : ""} {sym.senior}
          </Btn>
        </div>
      </div>
    );
  } else {
    const over = amount !== null && amount > pos.fender;
    const preview = amount && amount > ZERO ? poolMath.previewRedeemFender(pool.numbers, pool.seniorSupply, pool.fenderSupply, amount, now) : null;
    const payout = preview && "payout" in preview ? preview.payout ?? null : null;
    const minPayout = payout ? minusBps(payout, slip) : ZERO;
    const blocked = preview && !preview.ok ? programErrorTextV2(preview.error) : null;
    const can = !!amount && amount > ZERO && !invalid && !over && !!preview?.ok && !busy;
    content = (
      <div className="flex flex-col gap-5">
        <AmountField
          label="Shares to redeem"
          unit={sym.fender}
          value={input}
          onChange={setInput}
          invalid={invalid || over}
          max={pos.fender}
          maxLabel="Unlocked"
          hint={invalid ? "Enter a number with up to 6 decimals." : over ? `You hold ${fmtUsdc(pos.fender)} unlocked ${sym.fender}.` : pos.lock ? "Locked shares unlock first (see Fender lockup)." : undefined}
        />
        <SlippagePicker value={slip} onChange={setSlip} />
        <Rows
          rows={[
            ["You receive", payout ? `${fmtUsdc(payout)} ${sym.stable}` : "–"],
            ["At least (min_payout)", payout ? fmtUsdc(minPayout) : "–"],
          ]}
        />
        {blocked ? (
          <Notice tone="breach" title={blocked.title}>
            {blocked.detail} The program would reject this, so nothing will be sent.
          </Notice>
        ) : null}
        <Btn
          onClick={async () => {
            if (!publicKey || !amount || !preview?.ok) return;
            const sig = await run({
              label: "Redeem Fender",
              build: () => redeemFenderIxs(program, pool, publicKey, amount, minPayout),
              success: `Redeemed ${fmtUsdc(amount)} ${sym.fender} for at least ${fmtUsdc(minPayout)} ${sym.stable}`,
              explain: explainErrorV2,
            });
            if (sig) setInput("");
          }}
          disabled={!can}
          busy={busy}
          className="self-start"
        >
          Redeem {sym.fender}
        </Btn>
      </div>
    );
  }

  return (
    <Panel
      title={mode === "deposit" ? `Deposit into ${senior ? "Senior" : "Fender"}` : senior ? "Queue a Senior redemption" : "Redeem Fender"}
      meta={
        <div role="tablist" aria-label="Action" className="flex border border-seam">
          {(["deposit", "exit"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={mode === k}
              onClick={() => {
                setMode(k);
                setInput("");
              }}
              className={cx("px-3 py-1 font-mono text-[0.64rem] uppercase tracking-[0.08em]", mode === k ? "bg-ink text-concrete" : "text-steel hover:text-ink")}
            >
              {k === "deposit" ? "Deposit" : exitLabel}
            </button>
          ))}
        </div>
      }
    >
      {content}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Position, queue, Fender lockup
// ---------------------------------------------------------------------------

function PositionPanel({
  pool,
  pos,
  connected,
  snap,
  epochs,
}: {
  pool: PoolBundleV2;
  pos: PositionsV2 | undefined;
  connected: boolean;
  snap: v2.PoolSnapshotV2;
  epochs: EpochView[] | undefined;
}) {
  const sym = pool.symbols;
  if (!connected) {
    return (
      <Panel title="Your position">
        <p className="text-[0.86rem] text-steel">Connect a wallet to see its balances, its queued Senior shares and its locked Fender.</p>
      </Panel>
    );
  }
  if (!pos) {
    return (
      <Panel title="Your position">
        <div className="flex flex-col gap-3">
          <Skel h={18} />
          <Skel h={18} />
          <Skel h={18} />
        </div>
      </Panel>
    );
  }
  const claim = pos.request && epochs ? claimPreview(pos.request, epochs, pool.numbers.epochId) : null;
  return (
    <Panel title="Your position">
      <div className="grid grid-cols-2 gap-x-6 gap-y-5">
        <Stat size="sm" label={`Test ${sym.stable}`} value={fmtUsdc(pos.stable)} />
        <Stat size="sm" label="Devnet SOL" value={(pos.lamports / 1e9).toFixed(3)} />
        <Stat size="sm" label="Senior" value={fmtUsdc(pos.senior)} unit={sym.senior} sub={`Worth ${fmtUsdc(shareValueV2(pos.senior, pool.seniorSupply, snap.seniorValue))} ${sym.stable}`} />
        <Stat
          size="sm"
          label="Senior in the queue"
          value={fmtUsdc(pos.request?.shares ?? ZERO)}
          unit={sym.senior}
          sub={claim && claim.payable > ZERO ? `${fmtUsdc(claim.payable)} ${sym.stable} to claim` : pos.request ? "Nothing to claim yet" : "No request"}
        />
        <Stat size="sm" label="Fender" value={fmtUsdc(pos.fender)} unit={sym.fender} sub={`Worth ${fmtUsdc(shareValueV2(pos.fender, pool.fenderSupply, snap.fenderValue))} ${sym.stable}`} />
        <Stat
          size="sm"
          label="Fender locked"
          value={fmtUsdc(pos.lock?.lockedShares ?? ZERO)}
          unit={sym.fender}
          sub={pos.lock ? <>unlocks <Countdown to={pos.lock.unlockAt} done="now" /></> : "Nothing locked"}
        />
      </div>
    </Panel>
  );
}

function QueuePanel({ pool, pos, epochs, epochsLoading }: { pool: PoolBundleV2; pos: PositionsV2 | undefined; epochs: EpochView[] | undefined; epochsLoading: boolean }) {
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const now = useNow();
  const [cancelInput, setCancelInput] = useState("");
  const p = pool.numbers;
  const sym = pool.symbols;
  const r = pos?.request ?? null;
  const ended = now > 0 && now >= p.epochEndsAt;
  const claim = r && epochs ? claimPreview(r, epochs, p.epochId) : null;
  const canClaim = !!r && !!claim && (claim.payable > ZERO || claim.settledEpochs > 0);
  const inOpen = !!r && r.epoch >= p.epochId;
  const cancelAmt = parseUsdc(cancelInput);
  const cancelOver = cancelAmt !== null && r !== null && cancelAmt > r.cancellable;
  const committed = r ? (r.shares > r.cancellable ? r.shares - r.cancellable : ZERO) : ZERO;

  const process = () =>
    publicKey &&
    void run({
      label: `Process epoch ${p.epochId}`,
      build: () => processEpochIxs(program, pool, publicKey),
      success: `Epoch ${p.epochId} processed`,
      explain: explainErrorV2,
    });

  return (
    <Panel title="Senior redemption queue" meta={`Epochs of ${fmtDuration(p.epochLength)}`}>
      <div className="flex flex-col gap-5">
        <EpochBar endsAt={p.epochEndsAt} length={p.epochLength} id={p.epochId} />
        <Rows
          rows={[
            ["Queued in the pool", `${fmtUsdc(p.queuedShares)} ${sym.senior}`],
            ["Committed (rolled over)", `${fmtUsdc(p.queuedShares > p.cancellableShares ? p.queuedShares - p.cancellableShares : ZERO)}`],
            ["Cancellable (this epoch)", fmtUsdc(p.cancellableShares)],
            ["Set aside for claims", `${fmtUsdc(p.pendingPayouts)} ${sym.stable}`],
          ]}
        />
        {ended ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-l-[3px] border-ok bg-concrete/50 py-2 pr-2 pl-3">
            <p className="text-[0.84rem] leading-snug">
              Epoch {p.epochId} has ended. Anyone can process it; the Harbormaster keeper does every few minutes.
              {p.queuedShares > ZERO ? " Processing pays a small rent for the epoch record." : ""}
            </p>
            <Btn size="sm" variant="secondary" onClick={process} disabled={!publicKey || busy}>
              Process epoch
            </Btn>
          </div>
        ) : null}

        {publicKey && r ? (
          <section aria-labelledby="myq-h" className="flex flex-col gap-3 border-t border-seam pt-4">
            <h3 id="myq-h" className="text-[0.9rem] font-medium">
              Your request
            </h3>
            <Rows
              rows={[
                ["Shares still queued", `${fmtUsdc(r.shares)} ${sym.senior}`],
                ["Cancellable now", inOpen ? fmtUsdc(r.cancellable) : "0.00 (settle first)"],
                ["Committed", fmtUsdc(inOpen ? committed : r.shares)],
                ["Claimable now", claim ? `${fmtUsdc(claim.payable)} ${sym.stable}` : epochsLoading ? "Reading epochs…" : "–"],
              ]}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Btn
                size="sm"
                disabled={!canClaim || busy}
                onClick={() =>
                  publicKey &&
                  claim &&
                  void run({
                    label: "Claim",
                    build: () => claimRedeemIxs(program, pool, publicKey, r.epoch, minusBps(claim.payable, 10)),
                    success: claim.payable > ZERO ? `Claimed ${fmtUsdc(claim.payable)} ${sym.stable}` : "Request settled against the processed epochs",
                    explain: explainErrorV2,
                  })
                }
              >
                {claim && claim.payable > ZERO ? `Claim ${fmtUsdc(claim.payable)} ${sym.stable}` : claim && claim.settledEpochs > 0 ? "Settle request" : "Nothing to claim yet"}
              </Btn>
            </div>
            {inOpen && r.cancellable > ZERO ? (
              <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <AmountField
                  label="Take back from the queue"
                  unit={sym.senior}
                  value={cancelInput}
                  onChange={setCancelInput}
                  max={r.cancellable}
                  maxLabel="Cancellable"
                  invalid={cancelOver}
                  hint={cancelOver ? `Only ${fmtUsdc(r.cancellable)} were queued into this epoch.` : undefined}
                />
                <Btn
                  variant="secondary"
                  disabled={!cancelAmt || cancelAmt <= ZERO || cancelOver || busy}
                  onClick={async () => {
                    if (!publicKey || !cancelAmt) return;
                    const sig = await run({
                      label: "Cancel redemption",
                      build: () => cancelRedeemIxs(program, pool, publicKey, cancelAmt),
                      success: `Took back ${fmtUsdc(cancelAmt)} ${sym.senior} from the queue`,
                      explain: explainErrorV2,
                    });
                    if (sig) setCancelInput("");
                  }}
                  className="h-12"
                >
                  Take back
                </Btn>
              </div>
            ) : committed > ZERO || !inOpen ? (
              <p className="text-[0.8rem] leading-relaxed text-steel">Shares rolled over from a processed epoch are committed: they stay queued until an epoch fills them.</p>
            ) : null}
          </section>
        ) : publicKey ? (
          <p className="border-t border-seam pt-4 text-[0.84rem] text-steel">You have no redemption request on this pool. Queue Senior shares from the form.</p>
        ) : null}

        <section aria-labelledby="fills-h" className="flex flex-col gap-2 border-t border-seam pt-4">
          <h3 id="fills-h" className="text-[0.9rem] font-medium">
            Fill history
          </h3>
          {!epochs ? (
            <Skel h={60} />
          ) : epochs.length === 0 ? (
            <p className="text-[0.84rem] text-steel">No epoch has had Senior shares queued yet. Epochs with an empty queue leave no record.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">Processed redemption epochs</caption>
                <thead>
                  <tr className="border-b border-seam">
                    {["Epoch", "Queued", "Filled", "Paid", "NAV", "Processed"].map((h) => (
                      <th key={h} scope="col" className="label py-2 pr-3 font-normal last:pr-0">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-seam">
                  {epochs.slice(0, 8).map((e) => (
                    <tr key={e.id}>
                      <td className="num py-2 pr-3 text-[0.76rem]">
                        <ExplorerLink address={e.address}>{String(e.id)}</ExplorerLink>
                      </td>
                      <td className="num py-2 pr-3 text-[0.76rem]">{fmtUsdc(e.requestedShares, 0)}</td>
                      <td className="num py-2 pr-3 text-[0.76rem]">{fmtRatioBps(ratioBpsOf(e.filledShares, e.requestedShares))}</td>
                      <td className="num py-2 pr-3 text-[0.76rem]">{fmtUsdc(e.payout, 0)}</td>
                      <td className="num py-2 pr-3 text-[0.76rem]">{fmtNav(poolMath.navPerShare(e.seniorValue, e.seniorSupply))}</td>
                      <td className="num py-2 text-[0.76rem] text-steel">{fmtTime(e.processedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </Panel>
  );
}

function FenderPanel({ pool, pos }: { pool: PoolBundleV2; pos: PositionsV2 | undefined }) {
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const now = useNow();
  const p = pool.numbers;
  const sym = pool.symbols;
  const lock = pos?.lock ?? null;
  const ready = !!lock && now > 0 && now >= lock.unlockAt;
  return (
    <Panel title="Fender lockup and windows" meta={pool.gated ? "Gated share" : undefined}>
      <div className="flex flex-col gap-5">
        <WindowBar anchor={p.windowAnchor} period={p.windowPeriod} length={p.windowLength} />
        <Rows
          rows={[
            ["Lockup after each deposit", p.fenderLockup > 0 ? fmtDuration(p.fenderLockup) : "None"],
            ["Redemption window", p.windowPeriod > 0 ? `${fmtDuration(p.windowLength)} every ${fmtDuration(p.windowPeriod)}` : "Always open"],
            ["Committed Senior ahead of Fender", fmtUsdc(p.queuedShares > p.cancellableShares ? p.queuedShares - p.cancellableShares : ZERO)],
          ]}
        />
        {publicKey && lock ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-seam pt-4">
            <p className="text-[0.86rem]">
              <span className="num">{fmtUsdc(lock.lockedShares)}</span> {sym.fender} locked,{" "}
              {ready ? <span className="text-ok">unlockable now</span> : <>unlocks in <Countdown to={lock.unlockAt} /></>}
              {pool.gated && (!pos?.fenderAtaExists || pos.fenderFrozen) ? <span className="block text-[0.78rem] text-steel">The unlock thaws your Fender account first.</span> : null}
            </p>
            <Btn
              size="sm"
              disabled={!ready || busy}
              onClick={() =>
                publicKey &&
                void run({
                  label: "Unlock Fender",
                  build: () => unlockFenderIxs(program, pool, publicKey, pos),
                  success: `Unlocked ${fmtUsdc(lock.lockedShares)} ${sym.fender} to your wallet`,
                  explain: explainErrorV2,
                })
              }
            >
              Unlock
            </Btn>
          </div>
        ) : publicKey ? (
          <p className="border-t border-seam pt-4 text-[0.84rem] text-steel">No locked Fender in this wallet. A deposit locks its shares for {fmtDuration(p.fenderLockup)}; the timer restarts with each deposit.</p>
        ) : null}
        <p className="text-[0.8rem] leading-relaxed text-steel">
          Fender exits also have to leave the cash buffer, the {fmtBps(p.minFenderBps, 0)} Fender minimum and the committed Senior queue intact; the form checks all three before you sign.
        </p>
      </div>
    </Panel>
  );
}
