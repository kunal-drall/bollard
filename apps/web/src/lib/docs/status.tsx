import type { ReactNode } from "react";

const base =
  "not-prose ms-1 inline-flex -translate-y-px items-center rounded-full border px-2 py-px align-middle font-mono text-[0.6rem] font-normal uppercase leading-[1.4] tracking-[0.08em]";

/** Marks something that is designed but not built in v0. */
export function Planned({ children = "Planned" }: { children?: ReactNode }) {
  return <span className={`${base} border-dashed border-steel text-steel`}>{children}</span>;
}

/** Marks something that runs on Solana devnet today. */
export function Live({ children = "Devnet" }: { children?: ReactNode }) {
  return <span className={`${base} border-rope text-rope-ink`}>{children}</span>;
}
