"use client";

import Link from "next/link";
import { changeKindLabel } from "@bollard/sdk";
import type { ChangeView, LineView } from "@/lib/app/models";
import { fmtBps, fmtTime, fmtUsdc, shortAddr } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { useNow } from "@/lib/app/store";
import { Countdown } from "./timers";
import { Btn, ExplorerLink, cx } from "./primitives";

export function changeValue(c: ChangeView): string {
  return c.kind === "restoreFactor" ? `factor to ${fmtBps(Number(c.value), 0)}` : `SWL to ${fmtUsdc(c.value, 0)} USDC`;
}

/**
 * Every loosening change waits on the public timelock. Each row counts down to
 * its `eta`; once it passes, anyone can execute it.
 */
export function PendingChanges({
  changes,
  lines,
  showExecuted = false,
  onExecute,
  busy,
  empty = "No changes are queued. Raising a limit or restoring a factor would appear here first, with its countdown.",
}: {
  changes: ChangeView[];
  lines: LineView[] | undefined;
  showExecuted?: boolean;
  onExecute?: (c: ChangeView) => void;
  busy?: boolean;
  empty?: string;
}) {
  const now = useNow();
  const byKey = new Map(lines?.map((l) => [l.key, l]) ?? []);
  const list = changes.filter((c) => showExecuted || !c.executed);
  if (!list.length) return <p className="text-[0.86rem] leading-relaxed text-steel">{empty}</p>;
  return (
    <ul className="divide-y divide-seam border-y border-seam">
      {list.map((c) => {
        const line = byKey.get(c.line.toBase58());
        const ready = !c.executed && now > 0 && now >= c.eta;
        return (
          <li key={c.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <p className="text-[0.88rem] text-ink">
                {changeKindLabel(c.kind)}{" "}
                <span className="text-steel">for</span>{" "}
                {line ? (
                  <Link href={appPath(`/lines/${line.id}`)} className="underline decoration-seam underline-offset-[3px] hover:decoration-ink">
                    {line.label}
                  </Link>
                ) : (
                  <ExplorerLink address={c.line} />
                )}
                : <span className="num">{changeValue(c)}</span>
              </p>
              <p className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[0.68rem] text-steel">
                <span>eta {fmtTime(c.eta)}</span>
                <span>proposed by {shortAddr(c.proposer)}</span>
                <ExplorerLink address={c.address}>account</ExplorerLink>
              </p>
            </div>
            <div className="flex items-center gap-3">
              {c.executed ? (
                <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-ok">Executed</span>
              ) : (
                <span className={cx("text-[0.84rem]", ready ? "text-ok" : "text-ink")}>
                  {ready ? "Timelock passed" : <>Executable in <Countdown to={c.eta} /></>}
                </span>
              )}
              {onExecute && !c.executed ? (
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
