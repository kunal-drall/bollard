"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { v2 } from "@bollard/sdk";
import { StateChip } from "@/components/ui/state-chip";
import { useLineRowsV2, useMarketV2, useProgramV2, useRolesV2, useValuationInputs, type LineRowV2, type MarketV2 } from "@/lib/app/v2/hooks";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { describeAction, useCouncil, useCouncilAction } from "@/lib/app/v2/council";
import { approveIx, cancelIx, closeIx, executeIx, fundVaultIx, rejectIx } from "@/lib/app/v2/squads";
import {
  activateIxsV2,
  approveLineIxs,
  cancelChangeIxsV2,
  crankIxsV2,
  declareDefaultIxsV2,
  executeChangeIxsV2,
  processEpochIxs,
  queueChangeIxsV2,
  rejectLineIxs,
  restoreIxsV2,
  setPausedIxsV2,
  tightenIxsV2,
} from "@/lib/app/v2/actions";
import { explainErrorV2 } from "@/lib/app/v2/errors";
import { ROLE_LABEL_V2, councilIsSquads, type ApplicationView, type ChangeViewV2, type PoolBundleV2 } from "@/lib/app/v2/models";
import { clusterNow, useNow } from "@/lib/app/store";
import { useTx } from "@/lib/app/tx";
import { fmtBps, fmtDate, fmtDuration, fmtTime, fmtUsdc, parsePctToBps, parseUsdc, shortAddr } from "@/lib/app/format";
import { Page, PageHeader } from "../../page-frame";
import { ConsoleSkeleton } from "../../skeletons";
import { AmountField, TextField } from "../../amount-field";
import { Btn, ExplorerLink, Notice, Panel, Rows, Skel, cx } from "../../primitives";
import { ConfirmBtn } from "../../confirm-button";
import { Countdown } from "../../timers";
import { MarketGateV2, PoolStrip } from "../gate";
import { PendingChangesV2, changeTargetName, changeValueV2, stateNameV2 } from "../lines";
import { ApprovalStamps } from "../viz";
import { ApplicationChip } from "./borrow";

const ZERO = BigInt(0);
const { poolMath, TIGHTEN } = v2;

const CRANK_TEXT: Record<v2.CrankActionV2, string> = {
  freezeStale: "freeze it for stale data",
  cure: "cure its margin call",
  marginCall: "margin-call it",
  delinquent: "mark it delinquent",
  rebookLoss: "re-book its expected loss",
};

export function CouncilViewV2() {
  const { choice } = usePoolChoice();
  const market = useMarketV2(choice!);
  return (
    <Page>
      <PageHeader title="Council" aside={<PoolStrip market={market} />}>
        The Risk Council is a Squads multisig whose vault is this pool&apos;s authority. Every council action is a proposal that members approve up to the
        threshold and then execute; the vault signs the bollard_v2 instruction. Anything that loosens a line also waits on the public timelock.
      </PageHeader>
      <MarketGateV2 market={market} skeleton={<ConsoleSkeleton />}>
        {() => <Body market={market} />}
      </MarketGateV2>
    </Page>
  );
}

function Body({ market }: { market: MarketV2 }) {
  const pool = market.pool!;
  const rows = useLineRowsV2(market.lines, pool, market.assets) ?? [];
  const roles = useRolesV2(pool);
  const { act, mode, busy } = useCouncilAction(pool);
  const can = mode !== "none";
  const council = useCouncil();
  const squads = councilIsSquads(pool);

  return (
    <div className="flex flex-col gap-6">
      <CouncilPanel market={market} roles={roles} />
      {squads ? (
        <Panel title="Proposals" meta={council.data ? `${council.data.threshold} of ${council.data.members.length} to execute` : undefined}>
          <Proposals market={market} />
        </Panel>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel title="Review queue" meta="Line applications">
          <ReviewQueue market={market} act={act} can={can} busy={busy} mode={mode} />
        </Panel>
        <Panel title="Restore and default" meta="Risk Council">
          <RestoreAndDefault market={market} rows={rows} act={act} can={can} busy={busy} />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Queue a timelocked change" meta="Risk Council">
          <QueueChange market={market} act={act} can={can} busy={busy} />
        </Panel>
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Tighten a line" meta="Harbormaster or Risk Council">
            <Tighten market={market} rows={rows} act={act} mode={mode} roles={roles} />
          </Panel>
          <Panel title="Pause" meta="Guardian or Risk Council">
            <Pause market={market} act={act} mode={mode} roles={roles} />
          </Panel>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Permissionless market={market} rows={rows} />
        <Parameters pool={pool} />
      </div>
    </div>
  );
}

type Act = ReturnType<typeof useCouncilAction>["act"];

function ReadOnly({ children }: { children: ReactNode }) {
  return <p className="border-l-2 border-seam pl-3 text-[0.82rem] leading-relaxed text-steel">{children}</p>;
}

function squadsText(pool: PoolBundleV2, council: typeof v2.DEVNET_V2.council): string {
  if (council && pool.account.authority.equals(council.vault)) return `Read-only: council actions need a member of the Squads multisig (${council.threshold} of ${council.members.length}).`;
  return `Read-only: council actions need the pool authority key (${shortAddr(pool.account.authority)}).`;
}

// ---------------------------------------------------------------------------
// The council itself
// ---------------------------------------------------------------------------

function CouncilPanel({ market, roles }: { market: MarketV2; roles: ReturnType<typeof useRolesV2> }) {
  const pool = market.pool!;
  const { publicKey } = useWallet();
  const council = useCouncil();
  const { run, busy } = useTx();
  const [fund, setFund] = useState("0.05");
  const c = council.data;
  const cfg = v2.DEVNET_V2.council;
  const squads = councilIsSquads(pool);
  const lamports = Math.round(Number(fund) * LAMPORTS_PER_SOL);
  const low = !!c && c.vaultLamports < 0.02 * LAMPORTS_PER_SOL;

  return (
    <Panel title="Keys on this pool" meta={publicKey ? (roles.length ? `You hold: ${roles.map((r) => ROLE_LABEL_V2[r]).join(", ")}` : "You hold no pool role") : "Not connected"}>
      <div className="grid gap-px border border-seam bg-seam md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="bg-slab p-4">
          <p className="text-[0.92rem] font-medium">Risk Council {squads ? "(Squads v4 multisig)" : ""}</p>
          {squads && cfg ? (
            <>
              <p className="mt-1 text-[0.8rem] text-steel">
                Multisig <ExplorerLink address={cfg.multisig} />, vault <ExplorerLink address={cfg.vault} /> (the pool authority)
              </p>
              {c ? (
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {c.members.map((m, i) => (
                    <li key={m.toBase58()} className={cx("rounded-[2px] border px-2 py-1 font-mono text-[0.66rem]", publicKey?.equals(m) ? "border-rope text-rope-ink" : "border-seam text-ink")}>
                      Member {i + 1} {shortAddr(m, 3)}
                      {publicKey?.equals(m) ? " (you)" : ""}
                    </li>
                  ))}
                </ul>
              ) : council.status === "loading" ? (
                <Skel h={22} className="mt-3" />
              ) : (
                <p className="mt-3 text-[0.8rem] text-steel">The multisig could not be read.</p>
              )}
              <p className="mt-3 text-[0.8rem] leading-relaxed text-steel">
                {c ? `${c.threshold} of ${c.members.length} approvals execute a proposal; no Squads time lock (the pool's own timelock still applies to loosenings).` : null}
              </p>
            </>
          ) : (
            <>
              <ExplorerLink address={pool.account.authority} className="mt-1 block text-[0.74rem]" />
              <p className="mt-2 text-[0.8rem] text-steel">A single key: its holder signs council actions directly.</p>
            </>
          )}
        </div>
        <div className="bg-slab p-4">
          <p className="text-[0.92rem] font-medium">Harbormaster</p>
          <ExplorerLink address={pool.account.harbormaster} className="mt-1 block text-[0.74rem]" />
          <p className="mt-2 text-[0.8rem] leading-relaxed text-steel">A plain keypair: posts memo-backed attestations and can only tighten. The keeper runs every 10 minutes.</p>
        </div>
        <div className="bg-slab p-4">
          <p className="text-[0.92rem] font-medium">Guardian</p>
          <ExplorerLink address={pool.account.guardian} className="mt-1 block text-[0.74rem]" />
          <p className="mt-2 text-[0.8rem] leading-relaxed text-steel">Can pause deposits and draws. Cannot unpause.</p>
        </div>
      </div>
      {squads && c ? (
        <div className={cx("mt-4 flex flex-wrap items-end justify-between gap-4 border p-4", low ? "border-warn/60" : "border-seam")}>
          <div>
            <p className="label">Council vault balance</p>
            <p className={cx("num mt-1 text-[1.2rem]", low && "text-warn")}>{(c.vaultLamports / LAMPORTS_PER_SOL).toFixed(4)} SOL</p>
            <p className="mt-1 max-w-[52ch] text-[0.8rem] leading-relaxed text-steel">
              The vault pays the rent of what council actions create: about 0.0045 SOL for a line, 0.0021 for a queued change.{low ? " It is running low." : ""}
            </p>
          </div>
          {publicKey ? (
            <div className="flex items-end gap-2">
              <TextField label="Send to the vault" value={fund} onChange={setFund} suffix="SOL" inputMode="decimal" invalid={!(lamports > 0)} />
              <Btn
                variant="secondary"
                className="h-10"
                disabled={!(lamports > 0) || busy}
                onClick={() => void run({ label: "Fund council vault", build: async () => [fundVaultIx(publicKey, lamports)], success: `Sent ${fund} SOL to the council vault`, explain: explainErrorV2, invalidate: ["v2:council"] })}
              >
                Fund vault
              </Btn>
            </div>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

const STATUS_STYLE: Record<string, string> = {
  active: "border-warn text-warn",
  approved: "border-rope text-rope-ink",
  executed: "border-ok/50 text-ok",
  executing: "border-rope text-rope-ink",
  rejected: "border-seam text-steel",
  cancelled: "border-seam text-steel",
  draft: "border-seam text-steel",
  none: "border-dashed border-seam text-steel",
};

function Proposals({ market }: { market: MarketV2 }) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const council = useCouncil();
  const { run, busy } = useTx();
  const c = council.data;
  const ctx = useMemo(() => {
    const pools = new Map(v2.DEVNET_V2.pools.map((p) => [p.pool, p]));
    const lines = new Map((market.lines ?? []).map((l) => [l.key, l.label]));
    const apps = new Map((market.applications ?? []).map((a) => [a.key, `application #${a.id} (${a.label})`]));
    const assets = new Map((market.assets ?? []).map((a) => [a.address.toBase58(), a.symbol]));
    return {
      poolLabel: (p: string) => (p === market.config.pool ? null : pools.get(p)?.label ?? null),
      lineName: (l: string) => lines.get(l) ?? null,
      appName: (a: string) => apps.get(a) ?? null,
      assetName: (a: string) => assets.get(a) ?? null,
    };
  }, [market.lines, market.applications, market.assets, market.config.pool]);

  if (council.status === "loading") return <Skel h={80} />;
  if (!c) return <p className="text-[0.86rem] text-steel">{council.status === "error" ? "The Squads multisig could not be read. Retrying." : "No Squads council is configured for v2."}</p>;
  const isMember = !!publicKey && c.members.some((m) => m.equals(publicKey));
  const list = c.proposals.filter((p) => p.txExists || (p.status !== "none" && p.status !== "executed"));
  if (!list.length) {
    return (
      <p className="text-[0.86rem] leading-relaxed text-steel">
        No open proposals. {c.transactionIndex > ZERO ? `The council has created ${c.transactionIndex.toString()} so far; executed ones are closed to return their rent.` : ""}{" "}
        {isMember ? "Propose one from the review queue or the actions below." : "Members propose from the review queue and the actions below."}
      </p>
    );
  }

  const step = (label: string, build: () => Promise<import("@solana/web3.js").TransactionInstruction[]>, success: string, computeUnits?: number) =>
    void run({ label, build, success, explain: explainErrorV2, invalidate: ["v2:"], computeUnits });

  return (
    <ul className="divide-y divide-seam border-y border-seam">
      {list.map((p) => {
        const mine = !!publicKey && p.approved.some((k) => k.equals(publicKey));
        const open = p.status === "active" || p.status === "draft";
        const approvedEnough = p.status === "approved";
        const done = p.status === "executed" || p.status === "cancelled" || p.status === "rejected";
        return (
          <li key={p.index.toString()} className="flex flex-col gap-3 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="num text-[0.86rem] font-medium">#{p.index.toString()}</span>
                <span className={cx("inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.08em]", STATUS_STYLE[p.status])}>
                  {p.status === "none" ? "No proposal" : p.status}
                </span>
                {p.statusAt ? <span className="num text-[0.7rem] text-steel">{fmtTime(p.statusAt)}</span> : null}
                {p.stale && !done ? <span className="text-[0.74rem] text-warn">stale: the multisig changed since</span> : null}
              </div>
              <ApprovalStamps approved={p.approved} threshold={c.threshold} you={publicKey} />
            </div>
            <ul className="flex flex-col gap-1">
              {p.actions.length ? (
                p.actions.map((a, i) => (
                  <li key={i} className="text-[0.9rem] leading-snug text-ink">
                    {describeAction(a, ctx)}
                  </li>
                ))
              ) : (
                <li className="text-[0.86rem] text-steel">{p.txExists ? "Instructions could not be decoded." : "Transaction account closed."}</li>
              )}
            </ul>
            {p.blocked && !done ? (
              <Notice tone="warn" title="This proposal can no longer execute">
                {p.blocked}
              </Notice>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {p.creator ? <span className="num text-[0.7rem] text-steel">proposed by {shortAddr(p.creator)}</span> : null}
              <ExplorerLink address={p.proposal} className="text-[0.7rem]">
                proposal
              </ExplorerLink>
              <span className="flex-1" />
              {isMember && open && !mine && !p.stale ? (
                <Btn size="sm" disabled={busy} onClick={() => step(`Approve #${p.index}`, async () => [await approveIx(publicKey!, p.index)], `Approved proposal #${p.index}`)}>
                  Approve
                </Btn>
              ) : null}
              {isMember && open && !p.stale ? (
                <ConfirmBtn disabled={busy} onConfirm={() => step(`Reject #${p.index}`, async () => [await rejectIx(publicKey!, p.index)], `Voted to reject proposal #${p.index}`)} confirmLabel="Confirm reject">
                  Reject
                </ConfirmBtn>
              ) : null}
              {isMember && approvedEnough && !p.blocked ? (
                <Btn
                  size="sm"
                  disabled={busy}
                  onClick={() => step(`Execute #${p.index}`, async () => [await executeIx(connection, publicKey!, p.index)], `Proposal #${p.index} executed by the vault`, 400_000)}
                >
                  Execute
                </Btn>
              ) : null}
              {isMember && approvedEnough ? (
                <ConfirmBtn disabled={busy} onConfirm={() => step(`Cancel #${p.index}`, async () => [await cancelIx(publicKey!, p.index)], `Voted to cancel proposal #${p.index}`)} confirmLabel="Confirm cancel vote">
                  Vote to cancel
                </ConfirmBtn>
              ) : null}
              {publicKey && done && p.txExists && c.rentCollector ? (
                <Btn size="sm" variant="quiet" disabled={busy} onClick={() => step(`Close #${p.index}`, async () => [await closeIx(c.rentCollector!, p.index)], `Closed proposal #${p.index}; rent returned to ${shortAddr(c.rentCollector)}`)}>
                  Close, return rent
                </Btn>
              ) : null}
              {!isMember && !done ? <span className="text-[0.78rem] text-steel">Members approve and execute.</span> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Review queue
// ---------------------------------------------------------------------------

function ReviewQueue({ market, act, can, busy, mode }: { market: MarketV2; act: Act; can: boolean; busy: boolean; mode: string }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const council = useCouncil();
  const sym = pool.symbols.stable;
  const apps = market.applications ?? [];
  const pending = apps.filter((a) => a.status === "pending");
  const decided = apps.filter((a) => a.status !== "pending").slice(0, 5);
  const proposalFor = (a: ApplicationView) =>
    council.data?.proposals.find(
      (p) => p.txExists && p.status !== "executed" && p.status !== "cancelled" && p.status !== "rejected" && p.actions.some((x) => (x.name === "approveLine" || x.name === "rejectLine") && x.accounts.application?.equals(a.address)),
    );
  const lineCount = pool.account.lineCount;

  if (!market.applications) return <Skel h={80} />;
  return (
    <div className="flex flex-col gap-5">
      {!can ? <ReadOnly>{squadsText(pool, v2.DEVNET_V2.council)}</ReadOnly> : null}
      {pending.length === 0 ? (
        <p className="text-[0.86rem] leading-relaxed text-steel">No application is waiting. Desks apply from the Borrow page; each application is an on-chain record with fixed terms.</p>
      ) : (
        <ul className="divide-y divide-seam border-y border-seam">
          {pending.map((a) => {
            const prop = proposalFor(a);
            return (
              <li key={a.key} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[0.92rem] font-medium">
                    {a.label} <span className="num text-[0.72rem] font-normal text-steel">#{a.id} from {shortAddr(a.borrower)}</span>
                  </p>
                  <ApplicationChip status={a.status} />
                </div>
                <Rows
                  rows={[
                    ["Limit (SWL)", `${fmtUsdc(a.terms.limit, 0)} ${sym}`],
                    ["Rate", `${fmtBps(a.terms.rateBps, 2)} a year`],
                    ["Collateral ratio", `min ${fmtBps(a.terms.minCollateralBps, 0)}, call ${fmtBps(a.terms.callCollateralBps, 0)}`],
                    ["Equity covenant", `${fmtUsdc(a.terms.minEquity, 0)} ${sym}`],
                    ["Maturity", fmtDate(a.terms.maturity)],
                    ["Draw wallet", <ExplorerLink key="dw" address={a.terms.drawWallet} />],
                  ]}
                />
                <div className="flex flex-wrap items-center gap-2">
                  {prop ? (
                    <span className="text-[0.82rem] text-ink">
                      Proposal #{prop.index.toString()} is {prop.status}: see Proposals above.
                    </span>
                  ) : (
                    <>
                      <Btn
                        size="sm"
                        disabled={!can || busy}
                        onClick={() =>
                          void act(
                            `Approve ${a.label}`,
                            (authority) => approveLineIxs(program, pool, authority, a.address, lineCount),
                            `${a.label} approved as line #${lineCount}; it activates after the ${fmtDuration(pool.numbers.loosenTimelock)} timelock`,
                          )
                        }
                      >
                        {mode === "squads" ? "Propose approval" : "Approve"}
                      </Btn>
                      <ConfirmBtn
                        disabled={!can || busy}
                        onConfirm={() => void act(`Reject ${a.label}`, (authority) => rejectLineIxs(program, pool, authority, a.address), `${a.label} rejected`)}
                        confirmLabel={mode === "squads" ? "Confirm: propose rejection" : "Confirm reject"}
                      >
                        {mode === "squads" ? "Propose rejection" : "Reject"}
                      </ConfirmBtn>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {pending.length > 1 && mode === "squads" ? (
        <p className="text-[0.78rem] leading-relaxed text-steel">
          Each approval opens the next line id. Execute approvals one at a time: an approval proposed before another line opened can no longer execute and is flagged above.
        </p>
      ) : null}
      {decided.length ? (
        <section>
          <h3 className="label mb-2">Recently decided</h3>
          <ul className="divide-y divide-seam border-y border-seam">
            {decided.map((a) => (
              <li key={a.key} className="flex items-center justify-between gap-3 py-2 text-[0.84rem]">
                <span>
                  {a.label} <span className="num text-[0.72rem] text-steel">#{a.id}, {fmtTime(a.decidedAt)}</span>
                </span>
                <ApplicationChip status={a.status} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Restore, default, changes, tighten, pause
// ---------------------------------------------------------------------------

function RestoreAndDefault({ market, rows, act, can, busy }: { market: MarketV2; rows: LineRowV2[]; act: Act; can: boolean; busy: boolean }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const inputs = useValuationInputs(pool, market.assets);
  const frozen = rows.filter((r) => r.view.numbers.state === "frozen");
  const delinquent = rows.filter((r) => r.view.numbers.state === "delinquent");
  const sym = pool.symbols.stable;
  return (
    <div className="flex flex-col gap-5">
      {!can ? <ReadOnly>{squadsText(pool, v2.DEVNET_V2.council)}</ReadOnly> : null}
      <section>
        <h3 className="text-[0.9rem] font-medium">Restore a frozen line</h3>
        <p className="mt-1 text-[0.8rem] text-steel">Lifts a freeze for any reason. The available factor stays where it is; restoring it is a timelocked change.</p>
        {frozen.length === 0 ? (
          <p className="mt-2 text-[0.82rem] text-steel">No line is frozen.</p>
        ) : (
          <ul className="mt-3 divide-y divide-seam border-y border-seam">
            {frozen.map((r) => (
              <li key={r.view.key} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-[0.86rem]">
                  {r.view.label} <span className="text-[0.76rem] text-steel">frozen by {v2.freezeReasonLabel(r.view.numbers.frozenBy).toLowerCase()}</span>
                </span>
                <Btn size="sm" variant="secondary" disabled={!can || busy} onClick={() => void act(`Restore ${r.view.label}`, (a) => restoreIxsV2(program, pool, a, r.view.address), `${r.view.label} restored to Active`)}>
                  Restore
                </Btn>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="text-[0.9rem] font-medium">Declare default</h3>
        <p className="mt-1 text-[0.8rem] text-steel">
          Delinquent lines only. Collateral is seized in slot order until it covers the debt: the stable into cash, other assets into recovery vaults at their haircut
          value. Principal and interest are written off.
        </p>
        {delinquent.length === 0 ? (
          <p className="mt-2 text-[0.82rem] text-steel">No line is delinquent.</p>
        ) : (
          <ul className="mt-3 divide-y divide-seam border-y border-seam">
            {delinquent.map((r) => {
              const preview = inputs ? poolMath.seizurePreview(r.view.numbers, pool.numbers, pool.account.stableMint.toBase58(), inputs.assets, inputs.prices, clusterNow()) : null;
              const sym2 = (m: string) => market.assets?.find((a) => a.mintKey === m)?.symbol ?? m.slice(0, 4);
              return (
                <li key={r.view.key} className="flex flex-col gap-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[0.86rem]">
                      {r.view.label} <span className="num text-[0.76rem] text-steel">booked loss {fmtUsdc(r.view.numbers.bookedLoss, 0)}</span>
                    </span>
                    <ConfirmBtn
                      disabled={!can || busy || !preview?.ok}
                      onConfirm={() => void act(`Declare ${r.view.label} in default`, (a) => declareDefaultIxsV2(program, pool, market.assets ?? [], a, r.view), `${r.view.label} defaulted; collateral seized`)}
                      confirmLabel="Confirm default"
                    >
                      Declare default
                    </ConfirmBtn>
                  </div>
                  {preview?.ok ? (
                    <p className="num text-[0.74rem] leading-relaxed text-steel">
                      Would seize {preview.slots.map((s) => `${sym2(s.mint)} booked ${fmtUsdc(s.booked)}`).join(", ") || "nothing"}; {fmtUsdc(preview.leftOwed)} {sym} uncovered.
                    </p>
                  ) : (
                    <p className="text-[0.74rem] text-warn">Seizure can&apos;t be previewed: a held asset has no fresh price.</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

const LINE_KINDS: v2.ChangeKindV2[] = ["raiseLimit", "restoreFactor", "setRate", "setMinEquity", "setMinCollateral", "setCallCollateral", "setMaturity"];
const ASSET_KINDS: v2.ChangeKindV2[] = ["lowerHaircut", "raiseMaxShare", "enableAsset"];

function QueueChange({ market, act, can, busy }: { market: MarketV2; act: Act; can: boolean; busy: boolean }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const [kind, setKind] = useState<v2.ChangeKindV2>("raiseLimit");
  const [target, setTarget] = useState("");
  const [value, setValue] = useState("");
  const isLine = v2.changeTarget(kind) === "line";
  const lines = (market.lines ?? []).filter((l) => l.numbers.state !== "defaulted" && l.numbers.state !== "closed");
  const assets = market.assets ?? [];
  const line = isLine ? lines.find((l) => l.key === target) : undefined;
  const asset = !isLine ? assets.find((a) => a.address.toBase58() === target) : undefined;
  const sym = pool.symbols.stable;
  const pct = parsePctToBps(value);
  const amt = parseUsdc(value);
  const days = Number(value);
  let raw: bigint | null = null;
  let problem: string | null = null;
  if (kind === "raiseLimit") {
    raw = amt;
    if (line && amt !== null && amt <= line.numbers.limit) problem = `Must be above the current ${fmtUsdc(line.numbers.limit, 0)} ${sym}.`;
  } else if (kind === "setMinEquity") raw = amt;
  else if (kind === "setMaturity") {
    raw = Number.isFinite(days) && days > 0 ? BigInt(clusterNow() + Math.round(days * 86_400)) : null;
  } else if (kind === "enableAsset") raw = ZERO;
  else {
    raw = pct === null ? null : BigInt(pct);
    if (kind === "restoreFactor" && pct !== null && (pct < v2.MIN_AVAIL_FACTOR_BPS || pct > 10_000)) problem = "Between 20% and 100%.";
    if (kind === "setCallCollateral" && line && pct !== null && pct > line.numbers.minCollateralBps) problem = "At or below the minimum ratio.";
    if (kind === "setMinCollateral" && line && pct !== null && pct < line.numbers.callCollateralBps) problem = "At or above the call ratio.";
    if (kind === "lowerHaircut" && asset && pct !== null && pct >= asset.numbers.haircutBps) problem = `Below the current ${fmtBps(asset.numbers.haircutBps, 0)}.`;
    if (kind === "raiseMaxShare" && asset && pct !== null && (pct <= asset.numbers.maxShareBps || pct > 10_000)) problem = `Above the current ${fmtBps(asset.numbers.maxShareBps, 0)}, at most 100%.`;
  }
  if (kind === "enableAsset" && asset && asset.numbers.enabled) problem = "Already enabled.";
  const targetKey = isLine ? line?.address : asset?.address;
  const ready = can && !!targetKey && raw !== null && !problem && (kind === "enableAsset" || value.trim() !== "");
  const changeId = pool.account.changeCount;
  const unit = kind === "raiseLimit" || kind === "setMinEquity" ? sym : kind === "setMaturity" ? "days" : "%";

  return (
    <div className="flex flex-col gap-4">
      {!can ? <ReadOnly>{squadsText(pool, v2.DEVNET_V2.council)}</ReadOnly> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="label">Change</span>
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as v2.ChangeKindV2);
              setTarget("");
              setValue("");
            }}
            className="h-10 border border-seam bg-concrete px-2 text-[0.88rem] text-ink focus:border-rope focus:outline-none"
          >
            <optgroup label="Lines">
              {LINE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {v2.changeKindLabelV2(k)}
                </option>
              ))}
            </optgroup>
            <optgroup label="Collateral assets">
              {ASSET_KINDS.map((k) => (
                <option key={k} value={k}>
                  {v2.changeKindLabelV2(k)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="label">{isLine ? "Line" : "Asset"}</span>
          <select value={target} onChange={(e) => setTarget(e.target.value)} className="h-10 border border-seam bg-concrete px-2 text-[0.88rem] text-ink focus:border-rope focus:outline-none">
            <option value="">{isLine ? (lines.length ? "Choose a line" : "No open lines") : "Choose an asset"}</option>
            {isLine
              ? lines.map((l) => (
                  <option key={l.key} value={l.key}>
                    #{l.id} {l.label} ({stateNameV2(l)})
                  </option>
                ))
              : assets.map((a) => (
                  <option key={a.mintKey} value={a.address.toBase58()}>
                    {a.symbol} (haircut {fmtBps(a.numbers.haircutBps, 0)}, max {fmtBps(a.numbers.maxShareBps, 0)})
                  </option>
                ))}
          </select>
        </label>
      </div>
      {kind === "enableAsset" ? null : kind === "raiseLimit" || kind === "setMinEquity" ? (
        <AmountField label="New value" value={value} onChange={setValue} unit={sym} invalid={!!problem} hint={problem ?? undefined} />
      ) : (
        <TextField
          label={kind === "setMaturity" ? "New maturity, from now" : "New value"}
          value={value}
          onChange={setValue}
          suffix={unit}
          inputMode="decimal"
          invalid={!!problem}
          hint={problem ?? (kind === "setMaturity" && raw !== null ? `Matures ${fmtDate(Number(raw))}.` : undefined)}
        />
      )}
      <p className="text-[0.8rem] leading-relaxed text-steel">
        Executable by anyone {fmtDuration(pool.numbers.loosenTimelock)} after it is queued; it shows in Lookthrough the whole time. Changes on one target run one at a time:
        executing one makes every other change queued on that line or asset stale. Its id will be #{changeId}.
      </p>
      <div>
        <Btn
          disabled={!ready || busy}
          busy={busy}
          onClick={() =>
            targetKey &&
            raw !== null &&
            void act(
              `Queue ${v2.changeKindLabelV2(kind).toLowerCase()}`,
              (authority) => queueChangeIxsV2(program, pool, authority, kind, targetKey, raw!, changeId),
              `Queued ${v2.changeKindLabelV2(kind).toLowerCase()}; executable in ${fmtDuration(pool.numbers.loosenTimelock)}`,
            )
          }
        >
          Queue change
        </Btn>
      </div>
      <CancelChanges market={market} act={act} can={can} busy={busy} />
    </div>
  );
}

function CancelChanges({ market, act, can, busy }: { market: MarketV2; act: Act; can: boolean; busy: boolean }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const open = (market.changes ?? []).filter((c) => !c.executed && !c.cancelled);
  if (!open.length) return null;
  return (
    <section className="border-t border-seam pt-4">
      <h3 className="text-[0.9rem] font-medium">Cancel a queued change</h3>
      <ul className="mt-2 divide-y divide-seam border-y border-seam">
        {open.map((c: ChangeViewV2) => (
          <li key={c.key} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <span className="text-[0.84rem]">
              {v2.changeKindLabelV2(c.kind)} for {changeTargetName(c, market.lines, market.assets)}
              {changeValueV2(c, pool.symbols.stable) ? `: ${changeValueV2(c, pool.symbols.stable)}` : ""}
            </span>
            <ConfirmBtn
              disabled={!can || busy}
              onConfirm={() => void act(`Cancel change`, (a) => cancelChangeIxsV2(program, pool, a, c.address), `Change cancelled`)}
              confirmLabel="Confirm cancel"
            >
              Cancel
            </ConfirmBtn>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tighten({ market, rows, act, mode, roles }: { market: MarketV2; rows: LineRowV2[]; act: Act; mode: string; roles: ReturnType<typeof useRolesV2> }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const [lineKey, setLineKey] = useState("");
  const [factor, setFactor] = useState("75");
  const live = rows.filter((r) => r.view.numbers.state !== "defaulted" && r.view.numbers.state !== "closed");
  const row = live.find((r) => r.view.key === lineKey);
  const isHm = roles.includes("harbormaster");
  const can = isHm || mode !== "none";
  const st = row?.view.numbers.state;
  const fb = parsePctToBps(factor);
  const factorProblem =
    row && fb !== null ? (fb >= row.view.numbers.availFactorBps ? `Must be below the current ${fmtBps(row.view.numbers.availFactorBps, 0)}.` : fb < v2.MIN_AVAIL_FACTOR_BPS ? "The floor is 20%." : null) : null;
  const send = (action: v2.TightenAction, value: number, label: string, success: string) => {
    if (!row || !publicKey) return;
    if (isHm) void run({ label, build: () => tightenIxsV2(program, pool, publicKey, row.view.address, action, value), success, explain: explainErrorV2 });
    else void act(label, (a) => tightenIxsV2(program, pool, a, row.view.address, action, value), success);
  };
  return (
    <div className="flex flex-col gap-4">
      {!can ? <ReadOnly>Read-only: tightening needs the Harbormaster key ({shortAddr(pool.account.harbormaster)}) or the council.</ReadOnly> : null}
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className="label">Line</span>
        <select value={lineKey} onChange={(e) => setLineKey(e.target.value)} className="h-10 border border-seam bg-concrete px-2 text-[0.88rem] text-ink focus:border-rope focus:outline-none">
          <option value="">{live.length ? "Choose a line" : "No open lines"}</option>
          {live.map((r) => (
            <option key={r.view.key} value={r.view.key}>
              #{r.view.id} {r.view.label} ({stateNameV2(r.view)})
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <ConfirmBtn disabled={!can || !row || busy || st !== "active"} onConfirm={() => send(TIGHTEN.FREEZE, 0, "Freeze", `${row?.view.label} frozen`)} confirmLabel="Confirm freeze">
          Freeze
        </ConfirmBtn>
        <ConfirmBtn
          disabled={!can || !row || busy || (st !== "active" && st !== "frozen")}
          onConfirm={() => send(TIGHTEN.MARGIN_CALL, 0, "Margin call", `${row?.view.label} margin-called`)}
          confirmLabel="Confirm margin call"
        >
          Margin call
        </ConfirmBtn>
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <TextField label="Cut available factor to" value={factor} onChange={setFactor} suffix="% of SWL" inputMode="decimal" invalid={!!factorProblem} hint={factorProblem ?? undefined} />
        <ConfirmBtn
          className="h-10"
          disabled={!can || !row || busy || !!factorProblem || fb === null}
          onConfirm={() => fb !== null && send(TIGHTEN.CUT_FACTOR, fb, "Cut factor", `${row?.view.label} factor cut to ${fmtBps(fb, 0)}`)}
          confirmLabel="Confirm cut"
        >
          Cut factor
        </ConfirmBtn>
      </div>
      <p className="text-[0.78rem] text-steel">{isHm ? "Signed by your Harbormaster key, at once." : mode === "squads" ? "As the council this becomes a proposal." : "Tightening takes effect at once; it never loosens anything."}</p>
    </div>
  );
}

function Pause({ market, act, mode, roles }: { market: MarketV2; act: Act; mode: string; roles: ReturnType<typeof useRolesV2> }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const p = pool.numbers;
  const isGuardian = roles.includes("guardian");
  const council = mode !== "none";
  const send = (deposits: boolean, draws: boolean, success: string) => {
    if (!publicKey) return;
    const loosens = (!deposits && p.pausedDeposits) || (!draws && p.pausedDraws);
    if (council && (!isGuardian || loosens)) void act("Set pause", (a) => setPausedIxsV2(program, pool, a, deposits, draws), success);
    else if (isGuardian) void run({ label: "Set pause", build: () => setPausedIxsV2(program, pool, publicKey, deposits, draws), success, explain: explainErrorV2 });
  };
  return (
    <div className="flex flex-col gap-3">
      {!council && !isGuardian ? <ReadOnly>Read-only: pausing needs the guardian ({shortAddr(pool.account.guardian)}) or the council.</ReadOnly> : null}
      {(
        [
          ["Deposits", p.pausedDeposits, (v: boolean) => send(v, p.pausedDraws, `Deposits ${v ? "paused" : "reopened"}`)],
          ["Draws", p.pausedDraws, (v: boolean) => send(p.pausedDeposits, v, `Draws ${v ? "paused" : "reopened"}`)],
        ] as const
      ).map(([name, paused, toggle]) => (
        <div key={name} className="flex items-center justify-between gap-3 border-b border-seam pb-3 last:border-0 last:pb-0">
          <span className="text-[0.88rem]">
            {name} <span className={paused ? "text-warn" : "text-ok"}>{paused ? "paused" : "open"}</span>
          </span>
          {paused ? (
            <Btn size="sm" variant="quiet" disabled={busy || !council} onClick={() => toggle(false)} title={council ? undefined : "Only the council can reopen"}>
              Reopen
            </Btn>
          ) : (
            <ConfirmBtn disabled={busy || (!council && !isGuardian)} onConfirm={() => toggle(true)} confirmLabel={`Confirm: pause ${name.toLowerCase()}`}>
              Pause {name.toLowerCase()}
            </ConfirmBtn>
          )}
        </div>
      ))}
      <p className="text-[0.78rem] text-steel">The guardian can only pause. Reopening needs the council.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Permissionless and parameters
// ---------------------------------------------------------------------------

function Permissionless({ market, rows }: { market: MarketV2; rows: LineRowV2[] }) {
  const pool = market.pool!;
  const program = useProgramV2();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const now = useNow();
  const needCrank = rows.filter((r) => r.fig.crank.length > 0);
  const approved = rows.filter((r) => r.view.numbers.state === "approved");
  const epochDue = now > 0 && now >= pool.numbers.epochEndsAt;
  return (
    <Panel title="Anyone can run these" meta="Permissionless">
      <div className="flex flex-col gap-6">
        <section aria-labelledby="crank2-h">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 id="crank2-h" className="text-[0.9rem] font-medium">
              Crank
            </h3>
            <Btn
              size="sm"
              variant="quiet"
              disabled={busy || !needCrank.length || !publicKey}
              onClick={() =>
                void run({
                  label: "Crank",
                  build: () => crankIxsV2(program, pool, market.assets ?? [], needCrank.slice(0, 3).map((r) => ({ line: r.view, valued: r.fig.valuation !== null }))),
                  success: `Cranked ${needCrank.slice(0, 3).map((r) => r.view.label).join(", ")}`,
                  explain: explainErrorV2,
                })
              }
            >
              {needCrank.length ? `Crank ${Math.min(3, needCrank.length)} ${needCrank.length === 1 ? "line" : "lines"}` : "Nothing to crank"}
            </Btn>
          </div>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-steel">
            The rules nobody has to be trusted with, valued at the live Pyth price: freeze stale lines, cure or margin-call on the collateral ratio, mark expired calls
            delinquent, re-book a delinquent line&apos;s loss.
          </p>
          <ul className="mt-3 divide-y divide-seam border-y border-seam">
            {rows.length === 0 ? <li className="py-2.5 text-[0.82rem] text-steel">No lines yet.</li> : null}
            {rows.map((r) => (
              <li key={r.view.key} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="text-[0.86rem]">{r.view.label}</span>{" "}
                  <span className="text-[0.78rem] text-steel">{r.fig.crank.length ? `would ${r.fig.crank.map((a) => CRANK_TEXT[a]).join(", then ")}` : "nothing to do"}</span>
                </span>
                <StateChip state={stateNameV2(r.view)} />
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="act2-h">
          <h3 id="act2-h" className="text-[0.9rem] font-medium">
            Activate approved lines
          </h3>
          {approved.length === 0 ? (
            <p className="mt-1 text-[0.8rem] text-steel">No line is waiting on its activation timelock.</p>
          ) : (
            <ul className="mt-3 divide-y divide-seam border-y border-seam">
              {approved.map((r) => {
                const ready = now > 0 && now >= r.view.numbers.activatesAt;
                return (
                  <li key={r.view.key} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-[0.86rem]">
                      {r.view.label} <span className="text-[0.78rem] text-steel">{ready ? "timelock passed" : <>activatable in <Countdown to={r.view.numbers.activatesAt} /></>}</span>
                    </span>
                    <Btn
                      size="sm"
                      variant={ready ? "primary" : "quiet"}
                      disabled={!ready || busy || !publicKey}
                      onClick={() => void run({ label: "Activate", build: () => activateIxsV2(program, r.view.address), success: `${r.view.label} is Active`, explain: explainErrorV2 })}
                    >
                      Activate
                    </Btn>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section aria-labelledby="ep2-h">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 id="ep2-h" className="text-[0.9rem] font-medium">
              Process the redemption epoch
            </h3>
            <Btn
              size="sm"
              variant={epochDue ? "primary" : "quiet"}
              disabled={!epochDue || busy || !publicKey}
              onClick={() => void run({ label: `Process epoch ${pool.numbers.epochId}`, build: () => processEpochIxs(program, pool, publicKey!), success: `Epoch ${pool.numbers.epochId} processed`, explain: explainErrorV2 })}
            >
              {epochDue ? `Process epoch ${pool.numbers.epochId}` : "Not ended"}
            </Btn>
          </div>
          <p className="mt-1 text-[0.8rem] text-steel">
            Epoch {pool.numbers.epochId} {epochDue ? "has ended." : <>ends in <Countdown to={pool.numbers.epochEndsAt} />.</>} {fmtUsdc(pool.numbers.queuedShares)} Senior shares queued.
          </p>
        </section>
        <section aria-labelledby="exec2-h">
          <h3 id="exec2-h" className="text-[0.9rem] font-medium">
            Execute timelocked changes
          </h3>
          <div className="mt-3">
            <PendingChangesV2
              market={market}
              changes={market.changes ?? []}
              busy={busy || !publicKey}
              onExecute={(c) => void run({ label: "Execute change", build: () => executeChangeIxsV2(program, pool, c), success: `Executed: ${v2.changeKindLabelV2(c.kind)}`, explain: explainErrorV2 })}
              empty="Nothing is queued."
            />
          </div>
        </section>
      </div>
    </Panel>
  );
}

function Parameters({ pool }: { pool: PoolBundleV2 }) {
  const p = pool.numbers;
  return (
    <Panel title="Pool parameters">
      <Rows
        rows={[
          ["Loosen timelock", fmtDuration(p.loosenTimelock)],
          ["Cure window", fmtDuration(p.cureWindow)],
          ["Max attestation age", fmtDuration(p.maxAttestationAge)],
          ["Max Pyth price age", fmtDuration(p.maxPriceAge)],
          ["Max Pyth confidence", `${fmtBps(p.maxConfBps, 1)} of price`],
          ["Redemption epoch", fmtDuration(p.epochLength)],
          ["Fender lockup", p.fenderLockup ? fmtDuration(p.fenderLockup) : "None"],
          ["Fender window", p.windowPeriod ? `${fmtDuration(p.windowLength)} every ${fmtDuration(p.windowPeriod)}` : "Always open"],
          ["Senior target", `${fmtBps(p.seniorTargetBps, 2)} a year`],
          ["Protocol fee", `${fmtBps(p.protocolFeeBps, 0)} of interest paid`],
          ["Cash buffer", `${fmtBps(p.bufferBps, 0)} of pool value`],
          ["Fender minimum", `${fmtBps(p.minFenderBps, 0)} of pool value`],
          ["Fees held", `${fmtUsdc(p.feesOwed)} ${pool.symbols.stable}`],
          ["Credential issuer", <ExplorerLink key="cr" address={pool.account.credential} />],
          ["Fender token", pool.gated ? "Token-2022, gated by Token ACL" : "SPL Token, freely transferable"],
          ["Pool version", String(pool.account.version)],
        ]}
      />
    </Panel>
  );
}

