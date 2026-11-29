import type { ReactNode } from "react";

/** Page column: 16px gutters on phones, wider on desktop. */
export function Wrap({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1400px] px-4 sm:px-8 lg:px-12 ${className}`}>{children}</div>;
}

/**
 * Links out of the landing are plain anchors on purpose: the app may live on
 * another host, and /docs has its own stylesheet, so both load as full pages.
 */
export function LinkButton({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const look =
    variant === "primary"
      ? "ld-on-rope bg-rope hover:bg-rope-ink"
      : "border border-ink/70 text-ink hover:border-ink hover:bg-ink hover:text-concrete";
  return (
    <a
      href={href}
      className={`inline-flex h-12 items-center justify-center rounded-[2px] px-5 text-[0.95rem] font-medium tracking-[-0.005em] transition-colors duration-150 ${look} ${className}`}
    >
      {children}
    </a>
  );
}

/** A source note under a market figure. */
export function Source({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`font-mono text-[0.66rem] leading-[1.6] text-steel ${className}`}>Source: {children}</p>;
}

/** Section heading. One size across the page so the hero keeps the loudest voice. */
export function Heading({ id, children, className = "" }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <h2 id={id} className={`font-display text-[clamp(2.25rem,5.4vw,4.75rem)] font-semibold leading-[0.95] tracking-[-0.04em] text-balance ${className}`}>
      {children}
    </h2>
  );
}
