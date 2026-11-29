"use client";

import { useId, useState } from "react";
import { Heading, Wrap } from "./primitives";

/**
 * The loss order on an illustrative $20M pool, computed with the program's formulas:
 *   pool_value   = assets - losses
 *   senior_value = min(senior_claim, pool_value)
 *   fender_value = pool_value - senior_value
 * Fender is shared pro rata, so the manager's stake loses at the same NAV as everyone else's.
 */
const SENIOR = 16_000_000;
const FENDER = 4_000_000;
const STAKE = 500_000;
const TOTAL = SENIOR + FENDER;
const MAX_LOSS = 8_000_000;

const PRESETS = [
  { label: "Line A fails", loss: 1_950_000 },
  { label: "Lines A and B fail", loss: 5_000_000 },
];

const usd = (n: number) => `$${(n / 1_000_000).toFixed(2)}M`;
const nav = (n: number) => n.toFixed(4);

export function Waterfall() {
  const [loss, setLoss] = useState(0);
  const sliderId = useId();

  const pool = Math.max(0, TOTAL - loss);
  const senior = Math.min(SENIOR, pool);
  const fender = pool - senior;
  const seniorNav = senior / SENIOR;
  const fenderNav = fender / FENDER;
  const stake = STAKE * fenderNav;
  const seniorHit = senior < SENIOR;

  const pct = (n: number) => `${(n / TOTAL) * 100}%`;
  const fenderH = (FENDER / TOTAL) * 100;
  const stakeW = (STAKE / FENDER) * 100;

  let summary: string;
  if (loss === 0) summary = "No loss booked. Both tranches are at 1.0000.";
  else if (!seniorHit) summary = `Fender absorbs all ${usd(loss)}. Senior is untouched.`;
  else summary = `Fender is gone. Senior absorbs the remaining ${usd(SENIOR - senior)}.`;

  return (
    <section aria-labelledby="loss-title" className="border-t border-seam py-20 sm:py-28 lg:py-36">
      <Wrap>
        <div className="grid gap-14 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-5">
            <Heading id="loss-title">Two lenders, one order of loss</Heading>
            <p className="mt-6 max-w-[42ch] text-[1.05rem] leading-[1.55]">
              Lenders put USDC into one pool and choose which side of it they hold.
            </p>
            <dl className="mt-10 divide-y divide-seam border-y border-seam">
              <div className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-4 py-6">
                <span className="mt-1.5 h-3.5 w-3.5 bg-ink" aria-hidden />
                <div>
                  <dt className="font-display text-[1.45rem] font-semibold tracking-[-0.025em]">
                    Senior <span className="font-mono text-[0.8rem] font-normal tracking-normal text-steel">blUSDC</span>
                  </dt>
                  <dd className="mt-2 max-w-[44ch] text-ink/85">
                    Paid first. Its claim grows at a target rate, and it loses money only once Fender is used up. Designed to be
                    usable as collateral elsewhere.
                  </dd>
                </div>
              </div>
              <div className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-4 py-6">
                <span className="mt-1.5 h-3.5 w-3.5 bg-rope" aria-hidden />
                <div>
                  <dt className="font-display text-[1.45rem] font-semibold tracking-[-0.025em]">
                    Fender <span className="font-mono text-[0.8rem] font-normal tracking-normal text-steel">bfUSDC</span>
                  </dt>
                  <dd className="mt-2 max-w-[44ch] text-ink/85">
                    Takes losses first and earns what the pool makes beyond Senior&rsquo;s target. Senior deposits only go in while
                    Fender is at least 20% of the pool.
                  </dd>
                </div>
              </div>
            </dl>
            <p className="mt-6 max-w-[44ch] text-[0.92rem] text-steel">
              Nobody runs this waterfall by hand. Senior is worth the lesser of its claim and the pool&rsquo;s value, so any loss
              comes out of Fender first.
            </p>
          </div>

          <figure className="border border-ink/80 bg-slab lg:col-span-7 lg:col-start-6 lg:self-start">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-seam px-4 py-3 sm:px-6">
              <span className="label">Illustrative $20M pool, not live data</span>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose: /docs has its own stylesheet */}
              <a href="/docs/concepts/loss-order" className="text-[0.8rem] text-rope-ink underline decoration-rope/40 underline-offset-4 hover:decoration-rope">
                Worked example in the docs
              </a>
            </div>

            <div className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-5 px-4 py-6 sm:gap-8 sm:px-6 sm:py-8">
              {/* The pool as a column: Senior above, Fender below, booked loss rising from the bottom. */}
              <div className="relative h-[340px] border border-ink sm:h-[400px]" role="img" aria-label={`Senior ${usd(senior)}, Fender ${usd(fender)}, loss ${usd(loss)}`}>
                <div className="absolute inset-x-0 top-0 bg-ink" style={{ height: `${100 - fenderH}%` }}>
                  <span className="absolute left-2.5 top-2.5 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-concrete/80">Senior</span>
                </div>
                <div className="absolute inset-x-0 bottom-0 flex bg-rope" style={{ height: `${fenderH}%` }}>
                  <div className="ld-hatch-stake h-full border-r border-concrete/60" style={{ width: `${stakeW}%` }} title="Manager's stake" />
                  <span className="ld-on-rope absolute right-2.5 top-2 font-mono text-[0.66rem] uppercase tracking-[0.08em]">Fender</span>
                </div>
                <div
                  className="ld-hatch-loss absolute inset-x-0 bottom-0 border-t-2 border-breach transition-[height] duration-150 ease-out"
                  style={{ height: pct(Math.min(loss, TOTAL)), borderTopWidth: loss > 0 ? 2 : 0 }}
                  aria-hidden
                />
              </div>

              <div className="flex min-w-0 flex-col">
                <dl className="divide-y divide-seam border-y border-seam">
                  <Readout k="Pool value" v={usd(pool)} />
                  <Readout k="Senior" v={usd(senior)} sub={`NAV ${nav(seniorNav)}`} alarm={seniorHit} />
                  <Readout k="Fender" v={usd(fender)} sub={`NAV ${nav(fenderNav)}`} alarm={loss > 0} />
                  <Readout k="Manager's stake, in Fender" v={usd(stake)} sub="of $0.50M" alarm={loss > 0} />
                </dl>
                <p className="mt-4 text-[0.88rem] leading-snug" aria-live="polite">
                  {summary}
                </p>
              </div>
            </div>

            <div className="border-t border-seam px-4 py-5 sm:px-6">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={sliderId} className="text-[0.92rem] font-medium">
                  Loss booked
                </label>
                <span className={`num text-[1.05rem] ${loss > 0 ? "text-breach" : "text-steel"}`}>{usd(loss)}</span>
              </div>
              <input
                id={sliderId}
                type="range"
                className="ld-range mt-2"
                min={0}
                max={MAX_LOSS}
                step={50_000}
                value={loss}
                aria-valuetext={`${usd(loss)} loss. ${summary}`}
                onChange={(e) => setLoss(Number(e.target.value))}
              />
              <div className="mt-1 flex justify-between font-mono text-[0.62rem] text-steel" aria-hidden>
                <span>$0</span>
                <span>Fender used up at $4.00M</span>
                <span>$8.00M</span>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setLoss(p.loss)}
                    aria-pressed={loss === p.loss}
                    className={`inline-flex h-9 items-center gap-2 rounded-[2px] border px-3 text-[0.82rem] transition-colors ${
                      loss === p.loss ? "border-ink bg-ink text-concrete" : "border-seam text-ink hover:border-ink"
                    }`}
                  >
                    {p.label}
                    <span className="num text-[0.72rem] opacity-70">{usd(p.loss)}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setLoss(0)}
                  className="inline-flex h-9 items-center rounded-[2px] px-3 text-[0.82rem] text-steel hover:text-ink"
                >
                  Reset
                </button>
              </div>
            </div>
            <figcaption className="border-t border-seam px-4 py-3 text-[0.78rem] leading-snug text-steel sm:px-6">
              Senior $16M, Fender $4M, of which $0.5M is the manager&rsquo;s own stake. Deposits at NAV 1.0000; interest and
              Senior accrual ignored so only the loss moves the numbers.
            </figcaption>
          </figure>
        </div>
      </Wrap>
    </section>
  );
}

function Readout({ k, v, sub, alarm = false }: { k: string; v: string; sub?: string; alarm?: boolean }) {
  return (
    <div className="py-3">
      <dt className="label">{k}</dt>
      <dd className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="num text-[clamp(1.05rem,2vw,1.45rem)] leading-tight tracking-[-0.02em]">{v}</span>
        {sub ? <span className={`num text-[0.72rem] ${alarm ? "text-breach" : "text-steel"}`}>{sub}</span> : null}
      </dd>
    </div>
  );
}
