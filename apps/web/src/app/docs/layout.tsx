import type { Metadata } from "next";
import type { ReactNode } from "react";
import { RootProvider } from "fumadocs-ui/provider/next";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { source } from "@/lib/docs/source";
import { Wordmark } from "@/components/brand/mark";
import { appUrl, siteUrl } from "@/components/brand/links";
// Fumadocs CSS is imported here only, never from the root layout. See the header of docs.css.
import "./docs.css";

export const metadata: Metadata = {
  title: { default: "Docs", template: "%s · Bollard docs" },
  description: "How Bollard's pool, tranches, credit lines, Harbormaster and Lookthrough work, with the full program reference.",
};

function NavTitle() {
  return (
    <span className="inline-flex items-baseline gap-2.5">
      <Wordmark className="text-[1.05rem]" />
      <span className="label">Docs</span>
    </span>
  );
}

function DevnetNote() {
  return (
    <div className="border border-seam px-3 py-2 text-[0.78rem] leading-snug text-steel">
      <span className="mb-0.5 flex items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.08em] text-rope-ink">
        <span className="h-1.5 w-1.5 rounded-full bg-rope" aria-hidden />
        v0 · Solana devnet
      </span>
      Test USDC only. Borrowers are fictional demo desks.
    </div>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <RootProvider
      // `class` drives Fumadocs' dark styles, `data-theme` drives the Load tokens in globals.css.
      theme={{ attribute: ["class", "data-theme"], defaultTheme: "system", enableSystem: true, disableTransitionOnChange: true }}
      search={{ options: { api: "/docs/api/search" } }}
    >
      <DocsLayout
        tree={source.getPageTree()}
        nav={{ title: <NavTitle />, url: "/docs" }}
        sidebar={{ banner: <DevnetNote /> }}
        githubUrl="https://github.com/kunal-drall/bollard"
        links={[
          // External so they load as full pages: the app and landing never inherit docs.css.
          { text: "Open the app", url: appUrl("/"), external: true },
          { text: "About Bollard", url: siteUrl("/about"), external: true },
        ]}
      >
        {children}
      </DocsLayout>
    </RootProvider>
  );
}
