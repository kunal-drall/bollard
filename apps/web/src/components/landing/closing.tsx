import { Mark } from "@/components/brand/mark";
import { EXPLORER, appUrl } from "@/components/brand/links";
import { LinkButton, Wrap } from "./primitives";

/** Program ID from SPEC.md (devnet). Kept literal so the landing doesn't pull in the SDK. */
const PROGRAM_ID = "CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi";
const GITHUB = "https://github.com/kunal-drall/bollard";

export function Closing() {
  return (
    <section aria-labelledby="close-title" className="overflow-hidden border-t border-seam pt-20 sm:pt-28 lg:pt-36">
      <Wrap>
        <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
          <h2
            id="close-title"
            className="font-display text-[clamp(2.25rem,5.4vw,4.75rem)] font-semibold leading-[0.95] tracking-[-0.04em] text-balance lg:col-span-7"
          >
            Run a line end to end on devnet.
          </h2>
          <div className="lg:col-span-4 lg:col-start-9 lg:self-end">
            <p className="max-w-[42ch] text-[1.05rem] leading-[1.55]">
              Get test USDC from the faucet, deposit into Senior or Fender, and follow every demo line on Lookthrough. The
              borrowers are fictional demo desks. The program and its checks are real.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <LinkButton href={appUrl("/")}>Open the app</LinkButton>
              <LinkButton href="/docs" variant="secondary">
                Read the docs
              </LinkButton>
            </div>
          </div>
        </div>
      </Wrap>

      {/* The wordmark at quay scale. Decorative; the real name is in the header and title. */}
      <div aria-hidden className="mt-20 select-none sm:mt-28 lg:mt-36">
        <Wrap>
          <div className="flex items-end gap-[0.05em] pb-[0.035em] font-display text-[24.5vw] font-semibold leading-[0.74] tracking-[-0.065em] text-ink min-[1400px]:text-[22rem]">
            <Mark className="mb-[0.02em] h-[0.72em] w-[0.72em] shrink-0" title="" />
            <span>bollard</span>
          </div>
        </Wrap>
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-seam">
      <Wrap className="flex flex-col gap-5 py-8 md:flex-row md:items-center md:justify-between">
        <p className="flex items-center gap-2.5 text-[0.85rem] text-steel">
          <span className="h-1.5 w-1.5 rounded-full bg-rope" aria-hidden />
          Devnet prototype. Test USDC only, not audited.
        </p>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[0.88rem]">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose: /docs has its own stylesheet */}
            <li><a className="text-ink/80 hover:text-ink" href="/docs">Docs</a></li>
            <li><a className="text-ink/80 hover:text-ink" href={appUrl("/lookthrough")}>Lookthrough</a></li>
            <li><a className="text-ink/80 hover:text-ink" href={GITHUB} rel="noreferrer" target="_blank">GitHub</a></li>
            <li><a className="text-ink/80 hover:text-ink" href={EXPLORER(PROGRAM_ID, "address")} rel="noreferrer" target="_blank">Program on Solana Explorer</a></li>
          </ul>
        </nav>
      </Wrap>
    </footer>
  );
}
