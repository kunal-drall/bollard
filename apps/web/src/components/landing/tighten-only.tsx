"use client";

import { useState } from "react";
import { TensionBar } from "@/components/ui/tension-bar";
import { Heading, Wrap } from "./primitives";

const CAN = [
  "Post a signed attestation: equity on-chain, the full report hashed with SHA-256.",
  "Freeze an Active line.",
  "Cut the available limit, down to a floor of 20%.",
  "Margin-call an Active or Frozen line, which starts the cure window.",
  "Lift a freeze caused by stale data, by posting fresh data.",
];

const CANNOT = [
  "Raise a limit, or restore an available limit it cut.",
  "Lift a freeze it imposed.",
  "Clear a margin call.",
  "Open a line, move collateral or touch the pool’s cash.",
  "Pause or unpause the pool.",
];

type Entry = { id?: number; call: string; ok: boolean; result: string };

/** Mirrors `tighten(CutFactor, value)` in programs/bollard/src/instructions/tighten.rs. */
function cutFactor(current: number, value: number): Entry {
  const call = `tighten(CutFactor, ${value})`;
  if (value >= current) return { call, ok: false, result: "CannotLoosen 6023: Harbormaster actions can only tighten a line" };
  if (value < 2000) return { call, ok: false, result: "FactorBelowFloor 6024: available factor cannot go below 2,000 bps" };
  return { call, ok: true, result: `available limit now ${value / 100}% of the SWL` };
}

export function TightenOnly() {
  const [factor, setFactor] = useState(10_000);
  const [log, setLog] = useState<Entry[]>([]);

  const attempt = (value: number) => {
    const e = cutFactor(factor, value);
    if (e.ok) setFactor(value);
    setLog((l) => [{ ...e, id: (l[0]?.id ?? 0) + 1 }, ...l].slice(0, 4));
  };

  return (
    <section id="security" aria-labelledby="hm-title" className="scroll-mt-16 border-t border-seam py-20 sm:py-28 lg:py-36">
      <Wrap>
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-10">
          <Heading id="hm-title" className="lg:col-span-7">
            Harbormaster can only tighten
          </Heading>
          <p className="max-w-[46ch] text-[1.05rem] leading-[1.55] lg:col-span-5 lg:self-end">
            A harbormaster can order a ship to double up its lines. It can&rsquo;t cast one off. Bollard&rsquo;s risk keeper has
            the same powers: the program lets its key tighten a line, and never loosen one.
          </p>
        </div>

        <div className="mt-14 grid border-y border-ink md:grid-cols-2 lg:mt-20">
          <div className="py-8 md:border-r md:border-seam md:pr-10">
            <h3 className="font-display text-[1.6rem] font-semibold tracking-[-0.025em]">Can</h3>
            <ul className="mt-5 divide-y divide-seam border-t border-seam">
              {CAN.map((t) => (
                <li key={t} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3 py-3.5">
                  <TightenGlyph />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="border-t border-seam py-8 md:border-t-0 md:pl-10">
            <h3 className="font-display text-[1.6rem] font-semibold tracking-[-0.025em]">Cannot</h3>
            <ul className="mt-5 divide-y divide-seam border-t border-seam">
              {CANNOT.map((t) => (
                <li key={t} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3 py-3.5 text-ink/80">
                  <NoGlyph />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-14 grid gap-10 lg:mt-20 lg:grid-cols-12">
          <div className="border border-ink/80 bg-slab lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-seam px-4 py-3 sm:px-6">
              <span className="label">The rule, as the program applies it</span>
              <span className="text-[0.75rem] text-steel">Runs in your browser. No transaction is sent.</span>
            </div>
            <div className="px-4 py-6 sm:px-6">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[0.92rem] font-medium">Available limit</span>
                <span className="num text-[1.4rem] tracking-[-0.02em]">{factor / 100}%</span>
              </div>
              <div className="mt-3">
                <TensionBar
                  value={factor / 10_000}
                  tone={factor <= 4000 ? "warn" : "rope"}
                  marks={[{ at: 0.2, label: "Floor 20%" }]}
                  label="Available limit as a share of the SWL"
                />
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => attempt(factor - 2000)}
                  className="ld-on-rope inline-flex h-10 items-center rounded-[2px] bg-rope px-4 text-[0.88rem] font-medium hover:bg-rope-ink"
                >
                  Cut by 20 points
                </button>
                <button
                  type="button"
                  onClick={() => attempt(10_000)}
                  className="inline-flex h-10 items-center rounded-[2px] border border-ink/70 px-4 text-[0.88rem] text-ink hover:border-ink"
                >
                  Raise it back to 100%
                </button>
                {factor !== 10_000 || log.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFactor(10_000);
                      setLog([]);
                    }}
                    className="inline-flex h-10 items-center px-3 text-[0.82rem] text-steel hover:text-ink"
                  >
                    Reset
                  </button>
                ) : null}
              </div>
              <ol className="mt-6 min-h-[9.5rem] border-t border-seam font-mono text-[0.7rem] leading-[1.5]" aria-live="polite">
                {log.length === 0 ? (
                  <li className="py-3 text-steel">Signed by the Harbormaster key. Try both buttons.</li>
                ) : (
                  log.map((e, i) => (
                    <li key={e.id} className={`border-b border-seam py-2 ${i > 0 ? "opacity-55" : ""}`}>
                      <span className="text-ink">{e.call}</span>
                      <span className={`block ${e.ok ? "text-ok" : "text-breach"}`}>
                        {e.ok ? "ok: " : "rejected: "}
                        {e.result}
                      </span>
                    </li>
                  ))
                )}
              </ol>
            </div>
          </div>

          <div className="space-y-8 lg:col-span-4 lg:col-start-9">
            <div>
              <h3 className="font-display text-[1.35rem] font-semibold tracking-[-0.02em]">If it stops posting</h3>
              <p className="mt-2 text-ink/85">
                After 24 hours without an attestation (the default) every draw fails, and anyone can crank the line into Frozen. Bollard
                fails closed.
              </p>
            </div>
            <div>
              <h3 className="font-display text-[1.35rem] font-semibold tracking-[-0.02em]">If its key is stolen</h3>
              <p className="mt-2 text-ink/85">
                The thief can freeze lines, cut limits to 20% and margin-call lines. It can&rsquo;t move funds or loosen anything.
              </p>
            </div>
            <div>
              <h3 className="font-display text-[1.35rem] font-semibold tracking-[-0.02em]">What it can&rsquo;t see</h3>
              <p className="mt-2 text-ink/85">
                In v0 it reads Solana only: the borrower&rsquo;s declared wallets and the line&rsquo;s collateral. Exchange
                connectors are planned for v1.
              </p>
            </div>
          </div>
        </div>
      </Wrap>
    </section>
  );
}

/** Two arrows closing on a bar: a line being taken up. */
function TightenGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="mt-[3px] h-[18px] w-[18px] text-rope" aria-hidden>
      <path d="M2 10 H7 M5 7.5 L7.5 10 L5 12.5 M18 10 H13 M15 7.5 L12.5 10 L15 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 4 V16" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function NoGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="mt-[3px] h-[18px] w-[18px] text-steel" aria-hidden>
      <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5 15 L15 5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
