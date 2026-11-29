"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { appPath } from "@/components/brand/links";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { cx } from "./primitives";

export const NAV = [
  { label: "Overview", href: "/", segments: [null] as Array<string | null> },
  { label: "Lend", href: "/lend", segments: ["lend"] },
  { label: "Borrow", href: "/borrow", segments: ["borrow"] },
  { label: "Lookthrough", href: "/lookthrough", segments: ["lookthrough", "lines"] },
  { label: "Council", href: "/council", segments: ["council"] },
];

function NavLinks({ active, href = (p) => p }: { active: string | null | undefined; href?: (path: string) => string }) {
  return (
    <ul className="flex h-full items-stretch gap-1 sm:gap-2">
      {NAV.map((item) => {
        const on = active !== undefined && item.segments.includes(active);
        return (
          <li key={item.href} className="flex">
            <Link
              href={href(appPath(item.href))}
              aria-current={on ? "page" : undefined}
              className={cx(
                "relative flex items-center px-2 text-[0.88rem] whitespace-nowrap transition-colors",
                on ? "text-ink" : "text-steel hover:text-ink",
              )}
            >
              {item.label}
              <span
                aria-hidden
                className={cx("absolute inset-x-2 bottom-0 h-[2px] bg-rope transition-transform duration-200", on ? "scale-x-100" : "scale-x-0")}
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ActiveNav() {
  const segment = useSelectedLayoutSegment();
  // Keep the chosen pool (?pool=) on every link.
  const { href } = usePoolChoice();
  return <NavLinks active={segment} href={href} />;
}

/** Primary navigation. The active segment is read client-side; the fallback has no highlight. */
export function AppNav({ fallback }: { fallback?: boolean }) {
  return fallback ? <NavLinks active={undefined} /> : <ActiveNav />;
}
