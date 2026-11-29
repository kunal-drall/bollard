import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/brand/mark";
import { appPath, siteUrl } from "@/components/brand/links";
import { AppProviders } from "@/lib/app/providers";
import { AppNav } from "@/components/app/app-nav";
import { WalletButton } from "@/components/app/wallet-button";
import { PoolSwitcher } from "@/components/app/v2/pool-switcher";
import { FooterProgram } from "@/components/app/v2/pool-route";

export const metadata: Metadata = {
  title: { default: "App", template: "%s · Bollard" },
  description: "Bollard on Solana devnet: lend into Senior or Fender, run a credit line, and read every line's live risk.",
};

function DevnetChip() {
  return (
    <Link
      href={appPath("/faucet")}
      className="hidden items-center gap-1.5 rounded-full border border-rope/60 px-2.5 py-1 font-mono text-[0.62rem] uppercase tracking-[0.08em] text-rope-ink hover:border-rope sm:inline-flex"
      title="Bollard runs on Solana devnet. Get test USDC."
    >
      <span className="h-1.5 w-1.5 rounded-full bg-rope" aria-hidden />
      Devnet
    </Link>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      <div className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-slab focus:px-3 focus:py-2">
          Skip to content
        </a>
        <header className="sticky top-0 z-30 border-b border-seam bg-concrete">
          <div className="mx-auto flex h-14 max-w-[84rem] items-center gap-4 px-4 sm:px-6">
            <Link href={appPath("/")} className="shrink-0 text-[1.05rem] text-ink" aria-label="Bollard app home">
              <Wordmark />
            </Link>
            <nav aria-label="App" className="hidden h-full flex-1 md:block">
              <Suspense fallback={<AppNav fallback />}>
                <AppNav />
              </Suspense>
            </nav>
            <div className="ml-auto flex items-center gap-3">
              <Suspense fallback={<PoolSwitcher fallback />}>
                <PoolSwitcher />
              </Suspense>
              <DevnetChip />
              <WalletButton />
            </div>
          </div>
          <nav aria-label="App" className="h-11 overflow-x-auto border-t border-seam px-2 md:hidden">
            <Suspense fallback={<AppNav fallback />}>
              <AppNav />
            </Suspense>
          </nav>
        </header>

        <main id="main" className="flex-1">
          {children}
        </main>

        <footer className="border-t border-seam">
          <div className="mx-auto flex max-w-[84rem] flex-col gap-4 px-4 py-6 text-[0.82rem] text-steel sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="max-w-[60ch] leading-relaxed">
              Solana devnet only. Test stablecoins have no value, and every borrower shown is a fictional demo desk. Program{" "}
              <Suspense fallback={<FooterProgram fallback />}>
                <FooterProgram />
              </Suspense>
              .
            </p>
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              <li>
                <a href={siteUrl("/about")} className="hover:text-ink">
                  About
                </a>
              </li>
              <li>
                <a href={siteUrl("/docs")} className="hover:text-ink">
                  Docs
                </a>
              </li>
              <li>
                <Link href={appPath("/faucet")} className="hover:text-ink">
                  Test USDC
                </Link>
              </li>
            </ul>
          </div>
        </footer>
      </div>
    </AppProviders>
  );
}
