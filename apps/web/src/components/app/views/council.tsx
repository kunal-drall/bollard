"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { MIN_AVAIL_FACTOR_BPS, TIGHTEN, type CrankAction } from "@bollard/sdk";
import { StateChip } from "@/components/ui/state-chip";
import { useMarket, useProgram, useRoles, type Market } from "@/lib/app/hooks";
import { useLineRows, type LineRowData } from "@/lib/app/derived";
import {
  activateIxs,
  attestIxs,
  crankIxs,
  declareDefaultIxs,
  executeChangeIxs,
  openLineIxs,
  queueChangeIxs,
  restoreIxs,
  setPausedIxs,
  tightenIxs,
  type ChangeKindInput,
} from "@/lib/app/actions";
import { ROLE_LABEL, type ChangeView, type PoolBundle, type Role } from "@/lib/app/models";
import { clusterNow, useNow } from "@/lib/app/store";
import { useTx } from "@/lib/app/tx";
import { fmtBps, fmtDuration, fmtUsdc, parsePctToBps, parseUsdc, shortAddr } from "@/lib/app/format";
import { Page, PageHeader, ReadStamp } from "../page-frame";
import { MarketGate } from "../states";
import { ConsoleSkeleton } from "../skeletons";
import { PendingChanges, changeValue } from "../pending-changes";
import { AmountField, TextField } from "../amount-field";
import { stateName } from "../lines-table";
import { Countdown } from "../timers";
import { Btn, ExplorerLink, Notice, Panel, Rows, cx } from "../primitives";
import { ConfirmBtn } from "../confirm-button";

const CRANK_TEXT: Record<CrankAction, string> = {
  freezeStale: "freeze it for stale data",
  marginCall: "margin-call it (collateral under the call ratio)",
  delinquent: "mark it delinquent and book the loss",
};

export function CouncilView() {
  const market = useMarket();
  return (
    <Page>
      <PageHeader
        title="Council"
        aside={<ReadStamp updatedAt={market.poolState.updatedAt} stale={!!market.poolState.error} fetching={market.poolState.fetching} />}
      >
        Risk Council and Harbormaster actions. They only succeed for the keys stored in the pool; every other wallet sees
        them read-only. Anything that loosens a line waits on the public timelock.
      </PageHeader>
      <MarketGate market={market} skeleton={<ConsoleSkeleton />}>
        {() => <CouncilBody market={market} />}
      </MarketGate>
    </Page>
  );
}

function RoleGate({ need, roles, pool, children }: { need: Role[]; roles: Role[]; pool: PoolBundle; children: ReactNode }) {
  const ok = need.some((r) => roles.includes(r));
  const keyOf = (r: Role) => (r === "council" ? pool.account.authority : r === "guardian" ? pool.account.guardian : pool.account.harbormaster);
  return (
    <div className="flex flex-col gap-4">
      {!ok ? (
        <p className="border-l-2 border-seam pl-3 text-[0.82rem] leading-relaxed text-steel">
          Read-only: needs the {need.map((r) => `${ROLE_LABEL[r]} key (${shortAddr(keyOf(r))})`).join(" or ")}.
        </p>
      ) : null}
      <fieldset disabled={!ok} className="flex min-w-0 flex-col gap-4 disabled:opacity-70">
        {children}
      </fieldset>
    </div>
  );
}

function CouncilBody({ market }: { market: Market }) {
  const pool = market.pool!;
  const roles = useRoles(pool);
  const rows = useLineRows(market.lines, pool) ?? [];
  const { publicKey } = useWallet();
  const p = pool.numbers;

  return (
    <div className="flex flex-col gap-6">
      <Panel title="Keys on this pool" meta={publicKey ? (roles.length ? `You hold: ${roles.map((r) => ROLE_LABEL[r]).join(", ")}` : "You hold no pool role") : "Not connected"}>
        <div className="grid gap-px border border-seam bg-seam sm:grid-cols-3">
          {(
            [
              ["Risk Council", pool.account.authority, "Approves lines, queues loosening changes, restores, declares default."],
              ["Harbormaster", pool.account.harbormaster, "Posts attestations. Can only tighten: freeze, cut the factor, margin-call."],
              ["Guardian", pool.account.guardian, "Can pause deposits and draws. Cannot unpause."],
            ] as const
          ).map(([name, key, what]) => (
            <div key={name} className={cx("bg-slab p-4", publicKey?.equals(key) && "shadow-[inset_0_0_0_2px_var(--rope)]")}>
              <p className="text-[0.92rem] font-medium">{name}</p>
              <ExplorerLink address={key} className="mt-1 block text-[0.74rem]" />
              <p className="mt-2 text-[0.8rem] leading-relaxed text-steel">{what}</p>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Permissionless market={market} rows={rows} />
        <Panel title="Pool parameters">
          <Rows
            rows={[
              ["Loosen timelock", fmtDuration(p.loosenTimelock)],
              ["Cure window", fmtDuration(p.cureWindow)],
              ["Max attestation age", fmtDuration(p.maxAttestationAge)],
              ["Senior target", `${fmtBps(p.seniorTargetBps, 2)} a year`],
              ["Protocol fee", `${fmtBps(p.protocolFeeBps, 0)} of interest paid`],
              ["Cash buffer", `${fmtBps(p.bufferBps, 0)} of pool value`],
              ["Fender minimum", `${fmtBps(p.minFenderBps, 0)} of pool value`],
              ["Fees held", `${fmtUsdc(p.feesOwed)} USDC`],
              ["Deposits", p.pausedDeposits ? <span key="d" className="text-warn">Paused</span> : "Open"],
              ["Draws", p.pausedDraws ? <span key="w" className="text-warn">Paused</span> : "Open"],
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Open a line" meta="Risk Council">
          <RoleGate need={["council"]} roles={roles} pool={pool}>
            <OpenLineForm pool={pool} />
          </RoleGate>
        </Panel>
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Queue a loosening change" meta="Risk Council">
            <RoleGate need={["council"]} roles={roles} pool={pool}>
              <QueueChangeForm pool={pool} rows={rows} />
            </RoleGate>
          </Panel>
          <Panel title="Pause" meta="Guardian or Risk Council">
            <RoleGate need={["council", "guardian"]} roles={roles} pool={pool}>
              <PauseControls pool={pool} roles={roles} />
            </RoleGate>
          </Panel>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Restore and default" meta="Risk Council">
          <RoleGate need={["council"]} roles={roles} pool={pool}>
            <RestoreAndDefault pool={pool} rows={rows} />
          </RoleGate>
        </Panel>
        <Panel title="Harbormaster" meta="Attest and tighten">
          <RoleGate need={["harbormaster", "council"]} roles={roles} pool={pool}>
            <HarbormasterTools pool={pool} rows={rows} roles={roles} />
          </RoleGate>
        </Panel>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Permissionless({ market, rows }: { market: Market; rows: LineRowData[] }) {
  const pool = market.pool!;
  const program = useProgram();
  const { run, busy } = useTx();
  const now = useNow();
  const needCrank = rows.filter((r) => r.fig.crank.length > 0);
  const approved = rows.filter((r) => r.view.numbers.state === "approved");

  const crank = (targets: LineRowData[]) =>
    run({
      label: "Crank",
      build: () => crankIxs(program, pool, targets.map((t) => t.view.address)),
      success: `Cranked ${targets.map((t) => t.view.label).join(", ")}`,
    });

  const execute = (c: ChangeView) =>
    run({
      label: "Execute change",
      build: () => executeChangeIxs(program, pool, c.address, c.line),
      success: `Executed: ${changeValue(c)}`,
    });

  return (
    <Panel title="Anyone can run these" meta="Permissionless">
      <div className="flex flex-col gap-6">
        <section aria-labelledby="crank-h">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 id="crank-h" className="text-[0.9rem] font-medium">
              Crank
            </h3>
            <Btn size="sm" variant="quiet" disabled={busy || !needCrank.length} onClick={() => crank(needCrank)}>
              {needCrank.length ? `Crank ${needCrank.length} ${needCrank.length === 1 ? "line" : "lines"}` : "Nothing to crank"}
            </Btn>
          </div>
          <p className="mt-1 text-[0.8rem] leading-relaxed text-steel">
            Applies the rules nobody has to be trusted with: freeze stale lines, margin-call lines under their call ratio, mark expired calls delinquent.
          </p>
          <ul className="mt-3 divide-y divide-seam border-y border-seam">
            {rows.length === 0 ? <li className="py-2.5 text-[0.82rem] text-steel">No lines yet.</li> : null}
            {rows.map((r) => (
              <li key={r.view.key} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="text-[0.86rem]">{r.view.label}</span>{" "}
                  <span className="text-[0.78rem] text-steel">
                    {r.fig.crank.length ? `would ${r.fig.crank.map((a) => CRANK_TEXT[a]).join(", then ")}` : "nothing to do"}
                  </span>
                </span>
                <StateChip state={stateName(r.view)} />
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="activate-h">
          <h3 id="activate-h" className="text-[0.9rem] font-medium">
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
                      {r.view.label}{" "}
                      <span className="text-[0.78rem] text-steel">
                        {ready ? "timelock passed" : <>activatable in <Countdown to={r.view.numbers.activatesAt} /></>}
                      </span>
                    </span>
                    <Btn
                      size="sm"
                      variant={ready ? "primary" : "quiet"}
                      disabled={!ready || busy}
                      onClick={() => run({ label: "Activate", build: () => activateIxs(program, r.view.address), success: `${r.view.label} is Active` })}
                    >
                      Activate
                    </Btn>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="exec-h">
          <h3 id="exec-h" className="text-[0.9rem] font-medium">
            Execute timelocked changes
          </h3>
          <div className="mt-3">
            <PendingChanges changes={market.changes ?? []} lines={market.lines} onExecute={execute} busy={busy} empty="Nothing is queued." />
          </div>
        </section>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------

function parseKey(s: string): PublicKey | null {
  try {
    return s.trim() ? new PublicKey(s.trim()) : null;
  } catch {
    return null;
  }
}

function OpenLineForm({ pool }: { pool: PoolBundle }) {
  const program = useProgram();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const [f, setF] = useState({ label: "", borrower: "", drawWallet: "", limit: "", rate: "11", min: "35", call: "30", equity: "", days: "180" });
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  const borrower = parseKey(f.borrower);
  const drawWallet = f.drawWallet.trim() ? parseKey(f.drawWallet) : borrower;
  const limit = parseUsdc(f.limit);
  const equity = parseUsdc(f.equity || "0");
  const rate = parsePctToBps(f.rate);
  const min = parsePctToBps(f.min);
  const call = parsePctToBps(f.call);
  const days = Number(f.days);
  const labelBytes = new TextEncoder().encode(f.label).length;

  const problems: string[] = [];
  if (!f.label.trim()) problems.push("Give the line a label.");
  if (labelBytes > 32) problems.push("Labels are at most 32 bytes.");
  if (!borrower) problems.push("Enter the borrower's address.");
  if (f.drawWallet.trim() && !drawWallet) problems.push("The draw wallet is not a valid address.");
  if (!limit || limit <= BigInt(0)) problems.push("Set a limit above zero.");
  if (rate === null || rate > 10_000) problems.push("Rate must be between 0% and 100%.");
  if (min === null || call === null || call > min) problems.push("The call ratio must be at or below the minimum ratio.");
  if (!Number.isFinite(days) || days <= 0) problems.push("Maturity must be in the future.");

  const submit = () => {
    if (!publicKey || problems.length || !borrower || !drawWallet || !limit || rate === null || min === null || call === null || equity === null) return;
    void run({
      label: "Open line",
      build: () =>
        openLineIxs(program, pool, publicKey, {
          borrower,
          drawWallet,
          label: f.label.trim(),
          limit,
          rateBps: rate,
          minCollateralBps: min,
          callCollateralBps: call,
          minEquity: equity,
          maturity: clusterNow() + Math.round(days * 86_400),
        }),
      success: `Opened ${f.label.trim()} with SWL ${fmtUsdc(limit, 0)} USDC; activatable in ${fmtDuration(pool.numbers.loosenTimelock)}`,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Label" value={f.label} onChange={set("label")} placeholder="Desk Dogwood" mono={false} hint={`${labelBytes}/32 bytes. Fictional devnet desks only.`} invalid={labelBytes > 32} />
        <AmountField label="Limit (SWL)" value={f.limit} onChange={set("limit")} />
        <TextField label="Borrower" value={f.borrower} onChange={set("borrower")} placeholder="Base58 address…" invalid={!!f.borrower && !borrower} />
        <TextField label="Draw wallet" value={f.drawWallet} onChange={set("drawWallet")} placeholder="Same as borrower" invalid={!!f.drawWallet && !drawWallet} />
        <TextField label="Rate" value={f.rate} onChange={set("rate")} suffix="% APR" inputMode="decimal" invalid={rate === null} />
        <AmountField label="Equity covenant" value={f.equity} onChange={set("equity")} />
        <TextField label="Minimum collateral" value={f.min} onChange={set("min")} suffix="% of debt" inputMode="decimal" invalid={min === null} />
        <TextField label="Margin-call ratio" value={f.call} onChange={set("call")} suffix="% of debt" inputMode="decimal" invalid={call === null || (min !== null && call > min)} />
        <TextField label="Maturity" value={f.days} onChange={set("days")} suffix="days" inputMode="numeric" />
      </div>
      <p className="text-[0.8rem] leading-relaxed text-steel">
        The line opens as Approved and can be activated after the {fmtDuration(pool.numbers.loosenTimelock)} timelock. Its id will be #{pool.account.lineCount}.
      </p>
      {problems.length && (f.label || f.borrower || f.limit) ? <p className="text-[0.82rem] text-breach">{problems[0]}</p> : null}
      <div>
        <Btn onClick={submit} disabled={!!problems.length || busy} busy={busy}>
          Open line
        </Btn>
      </div>
    </div>
  );
}

function LineSelect({ rows, value, onChange, filter, label = "Line" }: { rows: LineRowData[]; value: string; onChange: (v: string) => void; filter?: (r: LineRowData) => boolean; label?: string }) {
  const list = filter ? rows.filter(filter) : rows;
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="label">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 border border-seam bg-concrete px-2 text-[0.88rem] text-ink focus:border-rope focus:outline-none"
      >
        <option value="">{list.length ? "Choose a line" : "No eligible lines"}</option>
        {list.map((r) => (
          <option key={r.view.key} value={r.view.key}>
            #{r.view.id} {r.view.label} ({stateName(r.view)})
          </option>
        ))}
      </select>
    </label>
  );
}

function QueueChangeForm({ pool, rows }: { pool: PoolBundle; rows: LineRowData[] }) {
  const program = useProgram();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const [lineKey, setLineKey] = useState("");
  const [kind, setKind] = useState<ChangeKindInput>("raiseLimit");
  const [value, setValue] = useState("");
  const row = rows.find((r) => r.view.key === lineKey);
  const open = (r: LineRowData) => r.view.numbers.state !== "defaulted" && r.view.numbers.state !== "closed";

  const limitV = parseUsdc(value);
  const factorV = parsePctToBps(value);
  let problem: string | null = null;
  if (row && value) {
    if (kind === "raiseLimit" && (!limitV || limitV <= row.view.numbers.limit)) problem = `The new limit must be above the current ${fmtUsdc(row.view.numbers.limit, 0)} USDC.`;
    if (kind === "restoreFactor" && (factorV === null || factorV > 10_000 || factorV < MIN_AVAIL_FACTOR_BPS)) problem = "The factor must be between 20% and 100%.";
  }
  const raw = kind === "raiseLimit" ? limitV : factorV === null ? null : BigInt(factorV);
  const ready = !!publicKey && !!row && !!value && !problem && raw !== null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <LineSelect rows={rows} value={lineKey} onChange={setLineKey} filter={open} />
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="label">Change</span>
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as ChangeKindInput);
              setValue("");
            }}
            className="h-10 border border-seam bg-concrete px-2 text-[0.88rem] text-ink focus:border-rope focus:outline-none"
          >
            <option value="raiseLimit">Raise limit</option>
            <option value="restoreFactor">Restore available factor</option>
          </select>
        </label>
      </div>
      {kind === "raiseLimit" ? (
        <AmountField label="New limit" value={value} onChange={setValue} invalid={!!problem} hint={problem ?? (row ? `Current SWL ${fmtUsdc(row.view.numbers.limit, 0)} USDC.` : undefined)} />
      ) : (
        <TextField label="New factor" value={value} onChange={setValue} suffix="% of SWL" inputMode="decimal" invalid={!!problem} hint={problem ?? (row ? `Current factor ${fmtBps(row.view.numbers.availFactorBps, 0)}.` : undefined)} />
      )}
      <p className="text-[0.8rem] text-steel">Executable by anyone {fmtDuration(pool.numbers.loosenTimelock)} after it is queued; it shows in Lookthrough the whole time.</p>
      <div>
        <Btn
          disabled={!ready || busy}
          busy={busy}
          onClick={() =>
            row &&
            raw !== null &&
            publicKey &&
            void run({
              label: "Queue change",
              build: () => queueChangeIxs(program, pool, publicKey, row.view.address, kind, raw),
              success: `Queued for ${row.view.label}; executable in ${fmtDuration(pool.numbers.loosenTimelock)}`,
            })
          }
        >
          Queue change
        </Btn>
      </div>
    </div>
  );
}

function PauseControls({ pool, roles }: { pool: PoolBundle; roles: Role[] }) {
  const program = useProgram();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const p = pool.numbers;
  const isCouncil = roles.includes("council");
  const send = (deposits: boolean, draws: boolean, success: string) =>
    publicKey && void run({ label: "Set pause", build: () => setPausedIxs(program, pool, publicKey, deposits, draws), success });

  return (
    <div className="flex flex-col gap-3">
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
            <Btn size="sm" variant="quiet" disabled={busy || !isCouncil} onClick={() => toggle(false)} title={isCouncil ? undefined : "Only the Risk Council can unpause"}>
              Reopen
            </Btn>
          ) : (
            <ConfirmBtn disabled={busy} onConfirm={() => toggle(true)} confirmLabel={`Confirm: pause ${name.toLowerCase()}`}>
              Pause {name.toLowerCase()}
            </ConfirmBtn>
          )}
        </div>
      ))}
      <p className="text-[0.78rem] text-steel">The Guardian can only pause. Reopening needs the Risk Council.</p>
    </div>
  );
}

function RestoreAndDefault({ pool, rows }: { pool: PoolBundle; rows: LineRowData[] }) {
  const program = useProgram();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const [confirm, setConfirm] = useState<string | null>(null);
  const frozen = rows.filter((r) => r.view.numbers.state === "frozen");
  const delinquent = rows.filter((r) => r.view.numbers.state === "delinquent");

  return (
    <div className="flex flex-col gap-5">
      <section>
        <h3 className="text-[0.9rem] font-medium">Restore a frozen line</h3>
        <p className="mt-1 text-[0.8rem] text-steel">Unfreezes for any reason and resets the available factor to 100%.</p>
        {frozen.length === 0 ? (
          <p className="mt-2 text-[0.82rem] text-steel">No line is frozen.</p>
        ) : (
          <ul className="mt-3 divide-y divide-seam border-y border-seam">
            {frozen.map((r) => (
              <li key={r.view.key} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-[0.86rem]">{r.view.label}</span>
                <Btn
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => publicKey && void run({ label: "Restore", build: () => restoreIxs(program, pool, publicKey, r.view.address), success: `${r.view.label} restored to Active` })}
                >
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
          Delinquent lines only. Collateral up to the debt moves to the pool; principal and interest are written off. Losses already sit in NAV from delinquency.
        </p>
        {delinquent.length === 0 ? (
          <p className="mt-2 text-[0.82rem] text-steel">No line is delinquent.</p>
        ) : (
          <ul className="mt-3 divide-y divide-seam border-y border-seam">
            {delinquent.map((r) => (
              <li key={r.view.key} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="text-[0.86rem]">
                  {r.view.label} <span className="num text-[0.76rem] text-steel">booked loss {fmtUsdc(r.view.numbers.bookedLoss, 0)}</span>
                </span>
                {confirm === r.view.key ? (
                  <span className="flex gap-2">
                    <Btn size="sm" variant="quiet" onClick={() => setConfirm(null)}>
                      Cancel
                    </Btn>
                    <Btn
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() => {
                        setConfirm(null);
                        if (publicKey) void run({ label: "Declare default", build: () => declareDefaultIxs(program, pool, publicKey, r.view.address), success: `${r.view.label} defaulted` });
                      }}
                    >
                      Confirm default
                    </Btn>
                  </span>
                ) : (
                  <Btn size="sm" variant="danger" disabled={busy} onClick={() => setConfirm(r.view.key)}>
                    Declare default
                  </Btn>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function HarbormasterTools({ pool, rows, roles }: { pool: PoolBundle; rows: LineRowData[]; roles: Role[] }) {
  const program = useProgram();
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const { run, busy } = useTx();
  const [lineKey, setLineKey] = useState("");
  const [factor, setFactor] = useState("75");
  const row = rows.find((r) => r.view.key === lineKey);
  const live = (r: LineRowData) => r.view.numbers.state !== "defaulted" && r.view.numbers.state !== "closed";
  const isHarbormaster = roles.includes("harbormaster");
  const factorBps = parsePctToBps(factor);
  const factorProblem =
    row && factorBps !== null
      ? factorBps >= row.view.numbers.availFactorBps
        ? `Must be below the current ${fmtBps(row.view.numbers.availFactorBps, 0)}: Harbormaster cannot loosen.`
        : factorBps < MIN_AVAIL_FACTOR_BPS
          ? "The floor is 20%."
          : null
      : factorBps === null && factor
        ? "Enter a percentage."
        : null;
  const st = row?.view.numbers.state;

  const tighten = (action: (typeof TIGHTEN)[keyof typeof TIGHTEN], value: number, label: string, success: string) =>
    row && publicKey && void run({ label, build: () => tightenIxs(program, pool, publicKey, row.view.address, action, value), success });

  const options = useMemo(() => rows.filter(live), [rows]);

  return (
    <div className="flex flex-col gap-4">
      <LineSelect rows={options} value={lineKey} onChange={setLineKey} />
      <div className="flex flex-col gap-3 border-t border-seam pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-w-0 text-[0.86rem]">
            Post attestation
            <span className="block text-[0.76rem] text-steel">Measures equity (draw-wallet USDC + collateral) and commits the report as a memo.</span>
          </span>
          <Btn
            size="sm"
            variant="secondary"
            disabled={!row || busy || !isHarbormaster}
            title={isHarbormaster ? undefined : "Only the Harbormaster key can attest"}
            onClick={() =>
              row &&
              publicKey &&
              void run({
                label: "Attest",
                build: async () => (await attestIxs(connection, program, pool, publicKey, row.view, clusterNow())).ixs,
                success: `Attested ${row.view.label}`,
              })
            }
          >
            Attest
          </Btn>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[0.86rem]">Freeze <span className="text-[0.76rem] text-steel">(Active lines)</span></span>
          <ConfirmBtn disabled={!row || busy || st !== "active"} onConfirm={() => tighten(TIGHTEN.FREEZE, 0, "Freeze", `${row?.view.label} frozen`)} confirmLabel="Confirm freeze">
            Freeze
          </ConfirmBtn>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[0.86rem]">Margin call <span className="text-[0.76rem] text-steel">(Active or Frozen; cure window {fmtDuration(pool.numbers.cureWindow)})</span></span>
          <ConfirmBtn
            disabled={!row || busy || (st !== "active" && st !== "frozen")}
            onConfirm={() => tighten(TIGHTEN.MARGIN_CALL, 0, "Margin call", `${row?.view.label} margin-called`)}
            confirmLabel="Confirm margin call"
          >
            Margin call
          </ConfirmBtn>
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <TextField label="Cut available factor to" value={factor} onChange={setFactor} suffix="% of SWL" inputMode="decimal" invalid={!!factorProblem} hint={factorProblem ?? undefined} />
          <ConfirmBtn
            className="h-10"
            disabled={!row || busy || !!factorProblem || factorBps === null}
            onConfirm={() => factorBps !== null && tighten(TIGHTEN.CUT_FACTOR, factorBps, "Cut factor", `${row?.view.label} factor cut to ${fmtBps(factorBps, 0)}`)}
            confirmLabel="Confirm cut"
          >
            Cut factor
          </ConfirmBtn>
        </div>
      </div>
      {!isHarbormaster && roles.includes("council") ? (
        <Notice tone="neutral" title="Connected as the Risk Council">
          The council can tighten too. Attesting needs the Harbormaster key.
        </Notice>
      ) : null}
    </div>
  );
}
