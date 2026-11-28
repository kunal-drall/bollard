/** A big number with a mono label above it. */
export function Figure({ label, value, sub, className = "" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <span className="label">{label}</span>
      <span className="num text-[1.6rem] font-medium leading-none tracking-[-0.02em]">{value}</span>
      {sub ? <span className="text-sm text-steel">{sub}</span> : null}
    </div>
  );
}
