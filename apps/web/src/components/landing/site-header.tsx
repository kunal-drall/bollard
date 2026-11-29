"use client";

import { useEffect, useId, useState } from "react";
import { Wordmark } from "@/components/brand/mark";
import { appUrl } from "@/components/brand/links";

const LINKS = [
  { label: "How it works", href: "#how" },
  { label: "Security", href: "#security" },
  { label: "Docs", href: "/docs" },
  { label: "Lookthrough", href: appUrl("/lookthrough") },
];

export function SiteHeader() {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const menuId = useId();

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const filled = solid || open;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-40 border-b transition-colors duration-200 ${
        filled ? "border-seam bg-concrete" : "border-transparent bg-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center justify-between gap-6 px-4 sm:px-8 lg:px-12">
        <a href="#top" className="text-[1.05rem] text-ink" aria-label="Bollard, back to top">
          <Wordmark />
        </a>

        <nav aria-label="Main" className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <a key={l.label} href={l.href} className="text-[0.9rem] text-ink/75 transition-colors hover:text-ink">
              {l.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={appUrl("/")}
            className="ld-on-rope inline-flex h-10 items-center rounded-[2px] bg-rope px-4 text-[0.88rem] font-medium transition-colors hover:bg-rope-ink"
          >
            Open the app
          </a>
          <button
            type="button"
            className="inline-flex h-10 items-center rounded-[2px] border border-seam px-3 text-[0.88rem] text-ink md:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </div>
      </div>

      <nav
        id={menuId}
        aria-label="Main menu"
        hidden={!open}
        className="border-t border-seam bg-concrete px-4 pb-4 sm:px-8 md:hidden"
      >
        <ul className="divide-y divide-seam">
          {LINKS.map((l) => (
            <li key={l.label}>
              <a href={l.href} className="block py-3.5 text-[1.05rem] text-ink" onClick={() => setOpen(false)}>
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
