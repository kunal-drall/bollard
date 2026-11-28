import { Fragment } from "react";
import { StateChip, type LineStateName } from "@/components/ui/state-chip";

type Step = LineStateName | { via: string };
type Path = { name: string; steps: Step[] };

/** How a credit line moves between states. Each arrow names what moves it. */
const PATHS: Path[] = [
  { name: "Opening", steps: ["Approved", { via: "activate_line, after the timelock" }, "Active"] },
  { name: "Freeze", steps: ["Active", { via: "tighten Freeze, or crank on stale data" }, "Frozen", { via: "council_restore, or a fresh attestation if stale" }, "Active"] },
  { name: "Margin call", steps: ["Active", { via: "tighten MarginCall, or crank below the call ratio" }, "Called", { via: "repay back above the minimum ratio" }, "Active"] },
  { name: "Default", steps: ["Called", { via: "crank after call_deadline" }, "Delinquent", { via: "declare_default" }, "Defaulted"] },
  { name: "Late cure", steps: ["Delinquent", { via: "repay to zero debt" }, "Active"] },
];

export function LineStateFlow() {
  return (
    <figure className="not-prose my-8 border border-seam bg-slab">
      <div className="border-b border-seam px-4 py-3">
        <span className="label">Line states</span>
      </div>
      <ol className="divide-y divide-seam">
        {PATHS.map((p) => (
          <li key={p.name} className="grid gap-2 px-4 py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:items-center sm:gap-4">
            <span className="font-mono text-[0.66rem] uppercase tracking-[0.08em] text-steel">{p.name}</span>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
              {p.steps.map((s, i) =>
                typeof s === "string" ? (
                  <StateChip key={i} state={s} />
                ) : (
                  <Fragment key={i}>
                    <span className="inline-flex items-center gap-1.5 text-steel">
                      <span aria-hidden className="h-px w-3 bg-steel" />
                      <span className="font-mono text-[0.68rem]">{s.via}</span>
                      <span aria-hidden className="text-ink">&rarr;</span>
                    </span>
                  </Fragment>
                ),
              )}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
