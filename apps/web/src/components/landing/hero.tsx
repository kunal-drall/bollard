import { appUrl } from "@/components/brand/links";
import { HeroScene } from "./hero-scene";
import { LinkButton } from "./primitives";

export function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="relative h-[100svh] min-h-[640px] overflow-hidden">
      <HeroScene />
      <div className="pointer-events-none relative z-10 mx-auto flex h-full w-full max-w-[1400px] flex-col justify-end px-4 pb-8 sm:px-8 sm:pb-12 lg:px-12 lg:pb-14">
        <div className="grid items-end gap-6 md:grid-cols-[minmax(0,1fr)_17rem] md:gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
          <h1
            id="hero-title"
            className="font-display text-[clamp(3.4rem,16.5vw,6.25rem)] font-semibold leading-[0.86] tracking-[-0.055em] md:text-[8.6vw] lg:text-[clamp(6rem,10vw,10.5rem)]"
          >
            <span className="block">Credit</span>
            <span className="block">that holds.</span>
          </h1>
          <div className="pointer-events-auto md:pb-2">
            {/* Follows the rope tension set by HeroScene; scrolling takes up the slack. */}
            <div className="mb-6 hidden w-48 sm:block motion-reduce:hidden" aria-hidden>
              <div className="flex justify-between font-mono text-[0.625rem] uppercase tracking-[0.08em] text-steel">
                <span>Slack</span>
                <span>Taut</span>
              </div>
              <div className="relative mt-2 h-[3px] bg-seam">
                <span className="absolute inset-0 origin-left bg-rope" style={{ transform: "scaleX(var(--hero-tension, 0))" }} />
              </div>
            </div>
            <p className="text-[1.05rem] leading-[1.5] text-ink lg:text-[1.1rem]">
              Bollard lends USDC to vetted trading firms on Solana. Every line is part-secured, checked by the program at
              every draw, and open for anyone to inspect.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <LinkButton href={appUrl("/")}>Open the app</LinkButton>
              <LinkButton href="/docs" variant="secondary">
                Read the docs
              </LinkButton>
            </div>
            <p className="mt-5 text-[0.8rem] leading-snug text-steel">
              Devnet prototype: test USDC, fictional demo borrowers, not audited.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
