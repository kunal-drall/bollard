"use client";

import type { ReactNode } from "react";
import { clusterFromWall, useNow } from "@/lib/app/store";
import { cx } from "./primitives";

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("mx-auto w-full max-w-[84rem] px-4 pt-8 pb-16 sm:px-6 sm:pt-10", className)}>{children}</div>;
}

/** Page title block: a plain title and one sentence on what the page is for. */
export function PageHeader({ title, children, aside }: { title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 border-b border-seam pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 max-w-[68ch]">
        <h1 className="display text-[clamp(2rem,4.6vw,3rem)] font-semibold text-balance text-ink">{title}</h1>
        {children ? <p className="mt-3 text-[0.98rem] leading-relaxed text-steel">{children}</p> : null}
      </div>
      {aside ? <div className="shrink-0">{aside}</div> : null}
    </div>
  );
}

/** "Read from devnet 12s ago", ticking. Stale reads (last fetch failed) say so. */
export function ReadStamp({ updatedAt, stale, fetching }: { updatedAt: number; stale?: boolean; fetching?: boolean }) {
  const now = useNow();
  if (!updatedAt || !now) return null;
  const secs = Math.max(0, now - clusterFromWall(updatedAt));
  return (
    <p className="flex items-center gap-2 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-steel">
      <span
        aria-hidden
        className={cx("h-1.5 w-1.5 rounded-full", stale ? "bg-warn" : "bg-ok", fetching && "animate-pulse")}
      />
      {stale ? "Showing last read, " : "Read from devnet "}
      {secs < 2 ? "just now" : `${secs}s ago`}
    </p>
  );
}
