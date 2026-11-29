"use client";

import { drawChecklist } from "@/lib/app/covenants";
import type { LineView, PoolBundle } from "@/lib/app/models";
import { useNow, clusterNow } from "@/lib/app/store";
import { CheckMark, cx } from "./primitives";

/**
 * The live covenant checklist: every `draw` check in the program's order, with
 * pass or fail and the numbers behind it. Re-evaluated every second, so an
 * attestation going stale flips its row the moment it happens.
 */
export function CovenantChecklist({
  view,
  pool,
  amount,
  dense,
}: {
  view: LineView;
  pool: PoolBundle;
  amount: bigint;
  dense?: boolean;
}) {
  const tick = useNow();
  const now = tick || clusterNow();
  const { rows, firstFailure } = drawChecklist(view, pool, amount, now);
  const passed = rows.filter((r) => r.pass).length;
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <p className={cx("text-[0.9rem] font-medium", firstFailure ? "text-breach" : "text-ok")}>
          {firstFailure ? `Draw blocked at check ${firstFailure.n}` : amount > BigInt(0) ? "This draw passes every check" : "Every draw check passes now"}
        </p>
        <span className="num text-[0.74rem] text-steel">
          {passed}/{rows.length} pass
        </span>
      </div>
      <ol className="divide-y divide-seam border-y border-seam">
        {rows.map((r) => (
          <li key={r.key} className={cx("grid grid-cols-[1.4rem_1rem_minmax(0,1fr)] items-start gap-x-2.5", dense ? "py-2" : "py-2.5")}>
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
