"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { StateChip } from "@/components/ui/state-chip";
import { appPath } from "@/components/brand/links";
import { useMarketV2, useProgramV2, type MarketV2 } from "@/lib/app/v2/hooks";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { requestLineIxs } from "@/lib/app/v2/actions";
import { explainErrorV2 } from "@/lib/app/v2/errors";
import type { ApplicationView, LineViewV2, PoolBundleV2 } from "@/lib/app/v2/models";
import { clusterNow } from "@/lib/app/store";
import { useTx } from "@/lib/app/tx";
import { fmtBps, fmtDate, fmtDuration, fmtTime, fmtUsdc, parsePctToBps, parseUsdc, shortAddr } from "@/lib/app/format";
import { Page, PageHeader } from "../../page-frame";
import { ConnectPrompt, StatePlate } from "../../states";
import { ConsoleSkeleton } from "../../skeletons";
import { AmountField, TextField } from "../../amount-field";
import { Btn, ExplorerLink, Notice, Panel, Rows, cx } from "../../primitives";
import { MarketGateV2, PoolStrip } from "../gate";
import { LineConsoleV2 } from "../line-console";
import { stateNameV2 } from "../lines";

export function BorrowViewV2() {
  const { choice } = usePoolChoice();
  const market = useMarketV2(choice!);
  return (
    <Page>
      <PageHeader title="Borrow" aside={<PoolStrip market={market} />}>
        A desk applies on chain; the Risk Council approves through a Squads proposal. Once a line is active, its collateral console values SOL by Pyth
        and the stable at par, after haircuts and caps, and every draw check is shown live with the numbers it compares.
      </PageHeader>
      <MarketGateV2 market={market} skeleton={<ConsoleSkeleton />}>
        {() => <Body market={market} />}
      </MarketGateV2>
    </Page>
  );
}

function Body({ market }: { market: MarketV2 }) {
  const pool = market.pool!;
  const { publicKey } = useWallet();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const lines = market.lines;
  const deskParam = search.get("desk");
  const previewKey = deskParam !== null ? (lines?.find((l) => String(l.id) === deskParam)?.key ?? null) : null;
  const setPreviewKey = (key: string | null) => {
    const q = new URLSearchParams(search.toString());
    const line = key ? lines?.find((l) => l.key === key) : undefined;
    if (line) q.set("desk", String(line.id));
    else q.delete("desk");
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  if (!lines) {
    return market.linesState.status === "error" ? (
      <StatePlate tone="breach" title="Lines could not be read">
        <p>The devnet RPC refused the request. The page retries on its own.</p>
      </StatePlate>
    ) : (
      <ConsoleSkeleton />
    );
  }

  const mine = publicKey ? lines.filter((l) => l.borrower.equals(publicKey) && l.numbers.state !== "closed") : [];
  const myApps = publicKey ? (market.applications ?? []).filter((a) => a.borrower.equals(publicKey)) : [];
  const previewed = lines.find((l) => l.key === previewKey) ?? null;

  return (
    <div className="flex flex-col gap-10">
      {mine.length ? (
        <div className="flex flex-col gap-12">
          {mine.map((l) => (
            <LineConsoleV2 key={l.key} market={market} view={l} />
          ))}
        </div>
      ) : !publicKey ? (
        <ConnectPrompt title="Connect the desk's borrower wallet">
          <p>This console shows the lines whose borrower is the connected wallet. Without one, open a demo desk below in read-only mode, or connect to apply.</p>
        </ConnectPrompt>
      ) : (
        <StatePlate title="This wallet has no active credit lines">
          <p>
            No line on this pool names <span className="num text-ink">{shortAddr(publicKey)}</span> as its borrower. Apply below: the application is an
            on-chain record, and the Risk Council approves or rejects it through a Squads proposal.
          </p>
        </StatePlate>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel title="Apply for a credit line" meta="request_line">
          {publicKey ? (
            <ApplyForm pool={pool} />
          ) : (
            <p className="text-[0.86rem] text-steel">Connect a wallet to apply. Applying costs only the rent of the application record (about 0.002 SOL).</p>
          )}
        </Panel>
        <Panel title="Your applications" meta={publicKey ? `${myApps.length} on this pool` : undefined}>
          {!publicKey ? (
            <p className="text-[0.86rem] text-steel">Connect a wallet to see its applications.</p>
          ) : myApps.length === 0 ? (
            <p className="text-[0.86rem] text-steel">None yet. Once you apply, the application appears here and in the council&apos;s review queue.</p>
          ) : (
            <ApplicationList apps={myApps} market={market} />
          )}
        </Panel>
      </div>

      {lines.length ? <DeskPicker lines={lines} selected={previewKey} onSelect={setPreviewKey} /> : <p className="text-[0.88rem] text-steel">There are no lines on this pool yet.</p>}

      {previewed ? (
        <div className="flex flex-col gap-4">
          <Notice tone="rope" title={`Previewing ${previewed.label}`}>
            Read-only for drawing and withdrawing: those need the desk&apos;s borrower key ({shortAddr(previewed.borrower)}). Repaying and topping up an asset the
            line already holds work from any wallet.
          </Notice>
          <LineConsoleV2 market={market} view={previewed} readOnlyReason="Previewing a demo desk: only its borrower key can draw or withdraw." />
        </div>
      ) : null}
    </div>
  );
}

const STATUS_TONE: Record<ApplicationView["status"], string> = {
  pending: "border-warn text-warn",
  approved: "border-ok/50 text-ok",
  rejected: "border-seam text-steel",
};

export function ApplicationChip({ status }: { status: ApplicationView["status"] }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.08em]", STATUS_TONE[status])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {status}
    </span>
  );
}

export function ApplicationList({ apps, market }: { apps: ApplicationView[]; market: MarketV2 }) {
  const { href } = usePoolChoice();
  const sym = market.config.stable.symbol;
  return (
    <ul className="divide-y divide-seam border-y border-seam">
      {apps.map((a) => {
        const line = a.line ? market.lines?.find((l) => l.address.equals(a.line!)) : undefined;
        return (
          <li key={a.key} className="flex flex-col gap-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[0.92rem] font-medium">
                {a.label} <span className="num text-[0.72rem] font-normal text-steel">application #{a.id}</span>
              </p>
              <ApplicationChip status={a.status} />
            </div>
            <p className="num text-[0.74rem] leading-relaxed text-steel">
              SWL {fmtUsdc(a.terms.limit, 0)} {sym}, {fmtBps(a.terms.rateBps, 2)} APR, min {fmtBps(a.terms.minCollateralBps, 0)} / call {fmtBps(a.terms.callCollateralBps, 0)}, equity{" "}
              {fmtUsdc(a.terms.minEquity, 0)}, matures {fmtDate(a.terms.maturity)}
            </p>
            <p className="flex flex-wrap gap-x-3 font-mono text-[0.68rem] text-steel">
              <span>applied {fmtTime(a.createdAt)}</span>
              {a.decidedAt ? <span>decided {fmtTime(a.decidedAt)}</span> : null}
              <ExplorerLink address={a.address}>record</ExplorerLink>
              {line ? (
                <Link href={href(appPath(`/lines/${line.id}`))} className="text-rope-ink underline decoration-rope/30 underline-offset-[3px]">
                  line #{line.id}
                </Link>
              ) : null}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function parseKey(s: string): PublicKey | null {
  try {
    return s.trim() ? new PublicKey(s.trim()) : null;
  } catch {
    return null;
  }
}

function ApplyForm({ pool }: { pool: PoolBundleV2 }) {
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const [f, setF] = useState({ label: "", drawWallet: "", limit: "", rate: "11", min: "35", call: "30", equity: "", days: "180" });
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const drawWallet = f.drawWallet.trim() ? parseKey(f.drawWallet) : publicKey;
  const limit = parseUsdc(f.limit);
  const equity = parseUsdc(f.equity || "0");
  const rate = parsePctToBps(f.rate);
  const min = parsePctToBps(f.min);
  const call = parsePctToBps(f.call);
  const days = Number(f.days);
  const labelBytes = new TextEncoder().encode(f.label).length;
  const sym = pool.symbols.stable;

  const problems: string[] = [];
  if (!f.label.trim()) problems.push("Give the desk a label.");
  if (labelBytes > 32) problems.push("Labels are at most 32 bytes.");
  if (f.drawWallet.trim() && !drawWallet) problems.push("The draw wallet is not a valid address.");
  if (!limit || limit <= BigInt(0)) problems.push("Ask for a limit above zero.");
  if (rate === null || rate > 10_000) problems.push("Rate must be between 0% and 100%.");
  if (min === null || call === null || call > min) problems.push("The call ratio must be at or below the minimum ratio.");
  if (equity === null) problems.push("The equity covenant is not a number.");
  if (!Number.isFinite(days) || days <= 0) problems.push("Maturity must be in the future.");

  const submit = async () => {
    if (!publicKey || problems.length || !drawWallet || !limit || rate === null || min === null || call === null || equity === null) return;
    const sig = await run({
      label: "Apply",
      build: () =>
        requestLineIxs(program, pool, publicKey, {
          drawWallet,
          label: f.label.trim(),
          limit,
          rateBps: rate,
          minCollateralBps: min,
          callCollateralBps: call,
          minEquity: equity,
          maturity: clusterNow() + Math.round(days * 86_400),
        }),
      success: `Applied for ${fmtUsdc(limit, 0)} ${sym} as ${f.label.trim()}: application #${pool.account.applicationCount} is with the council`,
      explain: explainErrorV2,
    });
    if (sig) setF((s) => ({ ...s, label: "", limit: "" }));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Desk label" value={f.label} onChange={set("label")} placeholder="Desk Sorrel…" mono={false} hint={`${labelBytes}/32 bytes. Fictional devnet desks only.`} invalid={labelBytes > 32} />
        <AmountField label={`Limit asked (SWL, ${sym})`} value={f.limit} onChange={set("limit")} unit={sym} />
        <TextField label="Draw wallet" value={f.drawWallet} onChange={set("drawWallet")} placeholder="This wallet" invalid={!!f.drawWallet && !drawWallet} hint="The only owner drawn funds can go to." />
        <TextField label="Rate" value={f.rate} onChange={set("rate")} suffix="% APR" inputMode="decimal" invalid={rate === null} />
        <TextField label="Minimum collateral" value={f.min} onChange={set("min")} suffix="% of debt" inputMode="decimal" invalid={min === null} />
        <TextField label="Margin-call ratio" value={f.call} onChange={set("call")} suffix="% of debt" inputMode="decimal" invalid={call === null || (min !== null && call > min)} />
        <AmountField label="Equity covenant" value={f.equity} onChange={set("equity")} unit={sym} />
        <TextField label="Maturity" value={f.days} onChange={set("days")} suffix="days" inputMode="numeric" />
      </div>
      <Rows
        rows={[
          ["Application id", `#${pool.account.applicationCount}`],
          ["After approval", `Approved, activatable after the ${fmtDuration(pool.numbers.loosenTimelock)} timelock`],
          ["Collateral it can post", "The pool's stable at par, SOL by Pyth"],
        ]}
      />
      {problems.length && (f.label || f.limit) ? <p className="text-[0.82rem] text-breach">{problems[0]}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Btn onClick={submit} disabled={!!problems.length || busy} busy={busy}>
          Submit application
        </Btn>
        <span className="text-[0.78rem] text-steel">The terms are fixed on chain; the council approves exactly these or rejects them.</span>
      </div>
    </div>
  );
}

function DeskPicker({ lines, selected, onSelect }: { lines: LineViewV2[]; selected: string | null; onSelect: (k: string | null) => void }) {
  return (
    <fieldset>
      <legend className="label mb-3">Preview a devnet demo desk</legend>
      <div className="grid gap-px border border-seam bg-seam sm:grid-cols-2 lg:grid-cols-3">
        {lines.map((l) => {
          const on = selected === l.key;
          return (
            <button
              key={l.key}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(on ? null : l.key)}
              className={cx("flex flex-col items-start gap-2 bg-slab p-4 text-left transition-colors", on ? "shadow-[inset_0_0_0_2px_var(--rope)]" : "hover:bg-concrete/60")}
            >
              <span className="flex w-full items-center justify-between gap-3">
                <span className="text-[1rem] font-medium">{l.label}</span>
                <StateChip state={stateNameV2(l)} />
              </span>
              <span className="num text-[0.74rem] text-steel">
                SWL {fmtUsdc(l.numbers.limit, 0)}, drawn {fmtUsdc(l.numbers.principal, 0)}
              </span>
              {l.desk ? <span className="text-[0.74rem] text-steel">Demo scenario: {l.desk.scenario}</span> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
