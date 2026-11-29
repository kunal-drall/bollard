import type { ReactNode } from "react";
import { appUrl } from "@/components/brand/links";
import { StateChip } from "@/components/ui/state-chip";
import { Heading, LinkButton, Wrap } from "./primitives";

/**
 * A preview of one Lookthrough row. Values are illustrative and labelled so;
 * the live page reads every line from devnet.
 */
export function LookthroughTeaser() {
  return (
    <section aria-labelledby="lt-title" className="border-t border-seam py-20 sm:py-28 lg:py-36">
      <Wrap>
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-10">
          <Heading id="lt-title" className="lg:col-span-6">
            Every line, in the open
          </Heading>
          <div className="lg:col-span-5 lg:col-start-8 lg:self-end">
            <p className="max-w-[46ch] text-[1.05rem] leading-[1.55]">
              Lookthrough reads every line straight from the chain: its state, how much is drawn, collateral against its
              minimum and call marks, unsecured debt next to Fender&rsquo;s value, the age of the last attestation with its
              report, and every pending change with its countdown. No account needed.
            </p>
            <LinkButton href={appUrl("/lookthrough")} variant="secondary" className="mt-6">
              Open Lookthrough
            </LinkButton>
          </div>
        </div>

        <figure className="mt-14 border border-ink/80 bg-slab lg:mt-20">
          <figcaption className="flex flex-wrap items-baseline justify-between gap-2 border-b border-seam px-4 py-3 sm:px-6">
            <span className="label">Illustrative row, not live data</span>
            <span className="text-[0.78rem] text-steel">Live devnet lines are on Lookthrough.</span>
          </figcaption>
          <dl className="grid grid-cols-2 divide-seam sm:grid-cols-3 lg:grid-cols-[1.1fr_0.8fr_1.1fr_1.5fr_1.1fr_1fr_1.3fr] lg:divide-x">
            <Cell k="Line">
              <span className="text-[1rem] font-medium">Example desk</span>
            </Cell>
            <Cell k="State">
              <StateChip state="Active" />
            </Cell>
            <Cell k="Drawn of SWL">
              <span className="num text-[0.95rem]">1.20M / 2.00M</span>
              <span className="mt-2 block h-1.5 bg-seam">
                <span className="block h-full w-[60%] bg-ink" />
              </span>
            </Cell>
            <Cell k="Collateral ratio">
              <span className="num text-[0.95rem]">42%</span>
              {/* Scale 0..60%: fill at 42%, ticks at the 30% call and 35% minimum marks. */}
              <span className="relative mt-2 block h-1.5 bg-seam" aria-hidden>
                <span className="absolute inset-y-0 left-0 bg-ok" style={{ width: `${(0.42 / 0.6) * 100}%` }} />
                <span className="absolute -top-1 h-3.5 w-px bg-ink" style={{ left: `${(0.3 / 0.6) * 100}%` }} />
                <span className="absolute -top-1 h-3.5 w-px bg-ink" style={{ left: `${(0.35 / 0.6) * 100}%` }} />
              </span>
              <span className="num mt-1.5 block text-[0.66rem] text-steel">min 35%, call 30%</span>
            </Cell>
            <Cell k="Unsecured / Fender">
              <span className="num text-[0.95rem]">0.70M / 4.00M</span>
            </Cell>
            <Cell k="Attested">
              <span className="num text-[0.95rem]">6 min ago</span>
              <span className="mt-1 block font-mono text-[0.66rem] text-rope-ink">report hash</span>
            </Cell>
            <Cell k="Pending change">
              <span className="text-[0.88rem]">Raise limit to 2.50M</span>
              <span className="num mt-1 block text-[0.72rem] text-steel">71:42:10 left</span>
            </Cell>
          </dl>
        </figure>
      </Wrap>
    </section>
  );
}

function Cell({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="min-w-0 border-b border-seam px-4 py-4 sm:px-5 lg:border-b-0">
      <dt className="label">{k}</dt>
      <dd className="mt-2">{children}</dd>
    </div>
  );
}
