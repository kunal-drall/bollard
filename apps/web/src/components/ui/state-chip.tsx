export type LineStateName = "Approved" | "Active" | "Frozen" | "Called" | "Delinquent" | "Defaulted" | "Closed";

const tone: Record<LineStateName, string> = {
  Approved: "text-steel border-seam",
  Active: "text-ok border-ok/40",
  Frozen: "text-warn border-warn/50",
  Called: "text-warn border-warn",
  Delinquent: "text-breach border-breach/60",
  Defaulted: "text-breach border-breach bg-breach/10",
  Closed: "text-steel border-seam",
};

export function StateChip({ state }: { state: LineStateName }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] ${tone[state]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {state}
    </span>
  );
}
