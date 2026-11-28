/** A stamped rating plate, like the SWL (safe working load) cast into a real bollard. */
export function SwlStamp({ value, unit = "USDC", label = "SWL", className = "" }: { value: string; unit?: string; label?: string; className?: string }) {
  return (
    <span
      className={`inline-flex items-baseline gap-2 rounded-[3px] border-[1.5px] border-current px-2.5 py-1 font-mono text-[0.72rem] uppercase tracking-[0.1em] ${className}`}
      aria-label={`${label} ${value} ${unit}`}
    >
      <span className="opacity-70">{label}</span>
      <span className="num font-semibold tracking-[0.02em]">{value}</span>
      <span className="opacity-70">{unit}</span>
    </span>
  );
}
