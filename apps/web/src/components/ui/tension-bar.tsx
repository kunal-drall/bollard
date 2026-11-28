/**
 * A load gauge. `value` and marks are fractions on the same scale (0..max).
 * Example: collateral ratio 0.42 with min 0.35 and call 0.30, max 1.
 */
export function TensionBar({
  value, max = 1, marks = [], tone = "rope", label,
}: { value: number; max?: number; marks?: { at: number; label: string }[]; tone?: "rope" | "ok" | "warn" | "breach"; label?: string }) {
  const pct = Math.max(0, Math.min(1, value / max)) * 100;
  const fill = { rope: "bg-rope", ok: "bg-ok", warn: "bg-warn", breach: "bg-breach" }[tone];
  return (
    <div className="w-full" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
      <div className="relative h-2 w-full bg-seam">
        <div className={`absolute inset-y-0 left-0 ${fill} transition-[width] duration-700 ease-out`} style={{ width: `${pct}%` }} />
        {marks.map((m) => (
          <div key={m.label} className="absolute -top-1 h-4 w-px bg-ink" style={{ left: `${Math.min(100, (m.at / max) * 100)}%` }} title={m.label} />
        ))}
      </div>
      {marks.length > 0 && (
        <div className="relative mt-1 h-4">
          {marks.map((m) => (
            <span key={m.label} className="label absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${Math.min(100, (m.at / max) * 100)}%` }}>
              {m.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
