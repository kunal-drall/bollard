"use client";

import { useMemo } from "react";
import type { ActivityItem, EventTone } from "@/lib/app/activity";
import { describeEvent } from "@/lib/app/activity";
import type { LineView } from "@/lib/app/models";
import type { QueryState } from "@/lib/app/store";
import { explainReadError } from "@/lib/app/errors";
import { fmtTime, shortAddr } from "@/lib/app/format";
import { ExplorerLink, Skel, cx } from "./primitives";

const dot: Record<EventTone, string> = {
  neutral: "bg-steel",
  ok: "bg-ok",
  warn: "bg-warn",
  breach: "bg-breach",
  rope: "bg-rope",
};

/** Program events from recent transactions, newest first, each linked to Explorer. */
export function ActivityFeed({
  state,
  lines,
  empty = "No program activity on this account yet.",
  max = 12,
}: {
  state: QueryState<ActivityItem[]>;
  lines: LineView[] | undefined;
  empty?: string;
  max?: number;
}) {
  const names = useMemo(() => {
    const m = new Map<string, string>();
    lines?.forEach((l) => m.set(l.key, l.label));
    return (addr: string) => m.get(addr) ?? `line ${shortAddr(addr)}`;
  }, [lines]);

  if (state.status === "loading") {
    return (
      <ul className="divide-y divide-seam" aria-busy="true">
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="flex flex-col gap-2 py-3">
            <Skel w="40%" h={10} />
            <Skel w="85%" h={12} />
          </li>
        ))}
      </ul>
    );
  }
  if (state.status === "error") {
    return <p className="py-3 text-[0.85rem] text-steel">History unavailable: {explainReadError(state.error)}</p>;
  }
  const rows = (state.data ?? []).flatMap((item) =>
    item.events.map((ev, i) => ({ item, ev, i, d: describeEvent(ev, names) })),
  );
  if (!rows.length) return <p className="py-3 text-[0.86rem] text-steel">{empty}</p>;
  return (
    <ul className="divide-y divide-seam">
      {rows.slice(0, max).map(({ item, i, d }) => (
        <li key={`${item.signature}:${i}`} className="grid grid-cols-[0.5rem_minmax(0,1fr)] gap-x-3 py-3">
          <span aria-hidden className={cx("mt-[0.45rem] h-1.5 w-1.5 rounded-full", dot[d.tone])} />
          <div className="min-w-0">
            <p className="text-[0.86rem] leading-snug text-ink">{d.text}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-steel">
              <span>{d.kind}</span>
              <span className="normal-case tracking-normal">{fmtTime(item.blockTime)}</span>
              <ExplorerLink sig={item.signature} className="normal-case tracking-normal" />
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
