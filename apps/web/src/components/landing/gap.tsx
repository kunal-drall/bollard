import { Heading, Source, Wrap } from "./primitives";

/** Every figure here is from docs/research-facts.md, with its source beside it. */
export function Gap() {
  return (
    <section aria-labelledby="gap-title" className="border-t border-seam py-20 sm:py-28 lg:py-36">
      <Wrap>
        <Heading id="gap-title" className="max-w-[16ch]">
          Credit without full collateral is a real market. Not on Solana.
        </Heading>

        {/* The comparison: two numbers set at the same size so the gap is the picture. */}
        <div className="mt-14 grid border-y border-ink sm:mt-20 md:grid-cols-2">
          <div className="py-8 md:border-r md:border-seam md:py-10 md:pr-10">
            <p className="font-display tabular-nums text-[clamp(5.5rem,24vw,8rem)] md:text-[clamp(5rem,13vw,12.5rem)] font-medium leading-[0.8] tracking-[-0.06em] text-ink">
              $0
            </p>
            <p className="mt-6 max-w-[30ch] text-[1.05rem] leading-snug">
              borrowed through uncollateralized lending protocols on Solana.
            </p>
          </div>
          <div className="border-t border-seam py-8 md:border-t-0 md:py-10 md:pl-10">
            <p className="font-display tabular-nums text-[clamp(5.5rem,24vw,8rem)] md:text-[clamp(5rem,13vw,12.5rem)] font-medium leading-[0.8] tracking-[-0.06em] text-rope-ink">
              $850M
            </p>
            <p className="mt-6 max-w-[34ch] text-[1.05rem] leading-snug">
              is roughly what is borrowed through the same category of protocols on other chains.
            </p>
          </div>
        </div>
        <Source className="mt-3">DefiLlama, uncollateralized-lending category, Nov 2026.</Source>

        <div className="mt-20 grid gap-12 lg:mt-28 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-4">
            <h3 className="font-display text-[clamp(1.6rem,2.6vw,2.25rem)] font-semibold leading-[1.05] tracking-[-0.03em]">
              So trading firms lock up more than they borrow.
            </h3>
            <p className="mt-4 max-w-[38ch] text-steel">
              On Solana, a trading firm can borrow on-chain today, but only against assets worth more than the loan.
            </p>
          </div>

          <div className="lg:col-span-8">
            <CollateralBars />
            <div className="mt-12 grid gap-10 border-t border-seam pt-8 sm:grid-cols-2 sm:gap-8">
              <div>
                <p className="num text-[clamp(2rem,3.4vw,2.75rem)] font-medium leading-none tracking-[-0.03em]">
                  $772M <span className="text-steel">/</span> $859M
                </p>
                <p className="mt-3 max-w-[34ch]">
                  borrowed on Kamino and on Jupiter Lend, all of it against collateral.
                </p>
                <Source className="mt-2">DefiLlama, Nov 2026.</Source>
              </div>
              <div>
                <p className="num text-[clamp(2rem,3.4vw,2.75rem)] font-medium leading-none tracking-[-0.03em]">8.5–11%</p>
                <p className="mt-3 max-w-[36ch]">
                  is what top market makers pay for unsecured stablecoin lines on Wildcat.
                </p>
                <Source className="mt-2">DefiLlama yields, 28 Nov 2026 (Wintermute and Keyrock 8.5–8.75%, Hyperithm 10–11%).</Source>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-20 max-w-[46ch] font-display text-[clamp(1.5rem,2.6vw,2.25rem)] font-medium leading-[1.15] tracking-[-0.025em] lg:mt-28 lg:ml-[33.33%]">
          Bollard sits in between. A firm posts part of its line as collateral, and the unsecured rest of each line can never be
          drawn past what the first-loss tranche can absorb.
        </p>
      </Wrap>
    </section>
  );
}

/** Maple's syrupUSDC book: loans against the collateral behind them, to scale. */
function CollateralBars() {
  const loans = 586;
  const collateral = 882;
  return (
    <figure>
      <div className="space-y-5">
        <div>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[0.95rem]">Collateral posted</span>
            <span className="num text-[1.05rem]">$882M</span>
          </div>
          <div className="mt-2 h-7 w-full bg-ink" />
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-4" style={{ width: `${(loans / collateral) * 100}%` }}>
            <span className="text-[0.95rem]">Loans out</span>
            <span className="num text-[1.05rem]">$586M</span>
          </div>
          <div className="mt-2 h-7 bg-rope" style={{ width: `${(loans / collateral) * 100}%` }} />
        </div>
      </div>
      <figcaption className="mt-4 max-w-[52ch] text-steel">
        Maple&rsquo;s syrupUSDC book: $586M of loans against $882M of collateral, a 150.4% ratio.
      </figcaption>
      <Source className="mt-2">maple.finance/transparency/products/syrupusdc, verified 24 Nov 2026.</Source>
    </figure>
  );
}
