import Link from "next/link";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import type { PublicKey } from "@solana/web3.js";
import { addressUrl, txUrl } from "@/lib/app/config";
import { shortAddr, shortHash } from "@/lib/app/format";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
export { cx };

/** A bordered surface. Hierarchy comes from the header rule, not from shadows. */
export function Panel({
  title,
  meta,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cx("min-w-0 border border-seam bg-slab", className)} aria-labelledby={id && title ? `${id}-title` : undefined}>
      {title || meta ? (
        <header className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-seam px-4 py-2.5">
          {title ? (
            <h2 id={id ? `${id}-title` : undefined} className="text-[0.95rem] font-medium tracking-[-0.005em] text-ink">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {meta ? <div className="flex items-center gap-3 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-steel">{meta}</div> : null}
        </header>
      ) : null}
      <div className={cx("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** A hairline grid: children sit on slab, separated by 1px seams. */
export function Grid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("grid gap-px border border-seam bg-seam", className)}>{children}</div>;
}

export function Cell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("min-w-0 bg-slab p-4", className)}>{children}</div>;
}

/** A figure: mono label, then the number. `size` picks the scale. */
export function Stat({
  label,
  value,
  unit,
  sub,
  size = "md",
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "ok" | "warn" | "breach" | "rope";
  className?: string;
}) {
  const scale = {
    sm: "text-[1rem]",
    md: "text-[1.2rem] sm:text-[1.45rem]",
    lg: "text-[clamp(1.5rem,3.2vw,2.15rem)]",
    xl: "text-[clamp(1.75rem,6.2vw,3.6rem)]",
  }[size];
  const color = tone ? { ok: "text-ok", warn: "text-warn", breach: "text-breach", rope: "text-rope-ink" }[tone] : "text-ink";
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="label">{label}</span>
      <span className={cx("num flex flex-wrap items-baseline gap-x-[0.35em] font-medium leading-none tracking-[-0.03em]", scale, color)}>
        <span>{value}</span>
        {unit ? <span className="text-[0.42em] font-normal tracking-[0.06em] text-steel">{unit}</span> : null}
      </span>
      {sub ? <span className="text-[0.8rem] leading-snug text-steel">{sub}</span> : null}
    </div>
  );
}

/** Key/value rows for parameter tables. */
export function Rows({ rows, className }: { rows: Array<[ReactNode, ReactNode]>; className?: string }) {
  return (
    <dl className={cx("divide-y divide-seam", className)}>
      {rows.map(([k, v], i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-[0.84rem] text-steel">{k}</dt>
          <dd className="num min-w-0 truncate text-right text-[0.8rem] text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const hatch: CSSProperties = {
  backgroundImage: "repeating-linear-gradient(135deg, var(--seam) 0 1px, transparent 1px 7px)",
};

/** Loading placeholder: a hatched plate in the seam color. */
export function Skel({ w = "100%", h = 14, className }: { w?: number | string; h?: number | string; className?: string }) {
  return <span aria-hidden className={cx("block animate-pulse border border-seam", className)} style={{ ...hatch, width: w, height: h }} />;
}

type BtnVariant = "primary" | "secondary" | "quiet" | "danger";

const btnBase =
  "inline-flex h-10 touch-manipulation items-center justify-center gap-2 rounded-[2px] px-4 text-[0.875rem] font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed focus-visible:outline-2";
const btnTone: Record<BtnVariant, string> = {
  primary: "bg-rope text-white hover:bg-rope-ink disabled:bg-seam disabled:text-steel",
  secondary: "border border-ink text-ink hover:bg-ink hover:text-concrete disabled:border-seam disabled:text-steel disabled:hover:bg-transparent",
  quiet: "border border-seam text-ink hover:border-ink disabled:text-steel disabled:hover:border-seam",
  danger: "border border-breach text-breach hover:bg-breach hover:text-white disabled:border-seam disabled:text-steel disabled:hover:bg-transparent",
};

export function Btn({
  variant = "primary",
  size = "md",
  busy,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md"; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      aria-busy={busy || undefined}
      className={cx(btnBase, btnTone[variant], size === "sm" && "h-8 px-3 text-[0.8rem]", className)}
    >
      {busy ? <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" /> : null}
      {children}
    </button>
  );
}

export function TextLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cx("text-rope-ink underline decoration-rope/40 underline-offset-[3px] hover:decoration-rope", className)}>
      {children}
    </Link>
  );
}

/** A transaction or address on Solana Explorer (devnet), opened in a new tab. */
export function ExplorerLink({
  sig,
  address,
  children,
  className,
}: {
  sig?: string;
  address?: string | PublicKey;
  children?: ReactNode;
  className?: string;
}) {
  const href = sig ? txUrl(sig) : address ? addressUrl(address) : "#";
  const text = children ?? (sig ? shortHash(sig, 6) : shortAddr(address ?? null));
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cx("num text-rope-ink underline decoration-rope/30 underline-offset-[3px] hover:decoration-rope", className)}
    >
      {text}
      <span className="sr-only"> (opens Solana Explorer)</span>
    </a>
  );
}

/** Every devnet borrower is a fictional demo desk; say so wherever a line is named. */
export function DemoDeskBadge({ className }: { className?: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border border-dashed border-steel/70 px-2 py-px font-mono text-[0.6rem] uppercase tracking-[0.08em] text-steel",
        className,
      )}
      title="A fictional borrower seeded on Solana devnet with test USDC. Not a real firm."
    >
      Devnet demo desk
    </span>
  );
}

export function Notice({ tone = "neutral", title, children, action }: { tone?: "neutral" | "warn" | "breach" | "rope"; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const bar = { neutral: "border-l-steel", warn: "border-l-warn", breach: "border-l-breach", rope: "border-l-rope" }[tone];
  return (
    <div role={tone === "breach" ? "alert" : undefined} className={cx("flex flex-wrap items-center justify-between gap-3 border border-l-[3px] border-seam bg-slab px-4 py-3", bar)}>
      <div className="min-w-0">
        <p className="text-[0.9rem] font-medium text-ink">{title}</p>
        {children ? <div className="mt-0.5 text-[0.84rem] leading-relaxed text-steel">{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

/** Pass/fail mark for checklists. */
export function CheckMark({ pass }: { pass: boolean }) {
  return pass ? (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-ok" aria-label="Pass" role="img">
      <rect x="0.75" y="0.75" width="14.5" height="14.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4.2 8.3 L6.9 10.9 L11.9 5.3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-breach" aria-label="Fail" role="img">
      <rect x="0.75" y="0.75" width="14.5" height="14.5" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5 5 L11 11 M11 5 L5 11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
    </svg>
  );
}

