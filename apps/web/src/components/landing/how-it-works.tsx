"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { StateChip } from "@/components/ui/state-chip";
import { SwlStamp } from "@/components/ui/swl-stamp";
import { TensionBar } from "@/components/ui/tension-bar";
import { Heading, Wrap } from "./primitives";

type Step = { title: string; body: ReactNode };

const STEPS: Step[] = [
  {
    title: "Approve, in public",
    body: (
      <>
        The Risk Council opens a line with a limit (its safe working load, or SWL), a fixed rate, a collateral minimum and
        an equity covenant. The line starts as Approved, and nobody can draw on it until a public timelock passes: 72
        hours by default, 120 seconds on the devnet demo pool.
      </>
    ),
  },
  {
    title: "Draw, if every check passes",
    body: (
      <>
        The borrower draws USDC to the one wallet named on the line. Before any USDC moves, the program runs nine checks
        in order and stops at the first that fails, each with its own error.
      </>
    ),
  },
  {
    title: "Harbormaster watches",
    body: (
      <>
        Harbormaster is a keeper with its own key. It reads the borrower&rsquo;s declared Solana wallets and the
        line&rsquo;s collateral, posts the equity it computes on-chain, and puts the full report in a memo with its
        SHA-256 stored on the line. If attestations stop, draws stop after 24 hours by default.
      </>
    ),
  },
  {
    title: "Tighten, at once",
    body: (
      <>
        When a covenant slips, Harbormaster or the council acts immediately: freeze the line, cut its available limit
        (never below 20%), or margin-call it, which starts a cure window of 48 hours (300 seconds on the devnet demo).
      </>
    ),
  },
  {
    title: "Cure, or default",
    body: (
      <>
        Repaying or posting collateral cures the call. Miss the deadline and anyone can crank the line to Delinquent,
        which books the unsecured amount as a loss in NAV straight away. If the council then declares default, the
        collateral moves to the pool and the rest falls on Fender first.
      </>
    ),
  },
];

export function HowItWorks() {
  const [active, setActive] = useState(0);
  const steps = useRef<(HTMLLIElement | null)[]>([]);
  const list = useRef<HTMLOListElement>(null);
  const fill = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-42% 0px -52% 0px" },
    );
    steps.current.forEach((el) => el && io.observe(el));

    let frame = 0;
    const update = () => {
      frame = 0;
      const el = list.current;
      if (!el || !fill.current) return;
      const r = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (window.innerHeight * 0.5 - r.top) / r.height));
      fill.current.style.transform = `scaleY(${p.toFixed(4)})`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-16 border-t border-seam py-20 sm:py-28 lg:py-36">
      <Wrap>
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-10">
          <Heading id="how-title" className="lg:col-span-6">
            How a line works
          </Heading>
          <p className="max-w-[44ch] text-[1.05rem] text-steel lg:col-span-5 lg:col-start-8 lg:self-end">
            From approval to default in five stages. Each one is an instruction in the program, and each one leaves a
            public record on Solana.
          </p>
        </div>

        <div className="mt-14 grid gap-10 lg:mt-20 lg:grid-cols-12">
          <ol ref={list} className="relative lg:col-span-5">
            {/* The rail: a seam, with a length of rope paid out as you scroll. */}
            <div className="absolute bottom-0 left-[11px] top-0 w-[3px] bg-seam" aria-hidden>
              <div ref={fill} className="ld-rail absolute inset-0 origin-top" style={{ transform: "scaleY(0)" }} />
            </div>
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                ref={(el) => {
                  steps.current[i] = el;
                }}
                data-step={i}
                className="relative pb-16 pl-10 last:pb-0 sm:pl-12 lg:min-h-[72vh] lg:pb-0 lg:pt-[14vh] lg:first:pt-0"
              >
                <span
                  className={`num absolute left-0 flex h-[25px] w-[25px] items-center justify-center border text-[0.7rem] transition-colors duration-300 ${
                    i === 0 ? "lg:top-0" : "lg:top-[14vh]"
                  } ${active === i ? "ld-on-rope border-rope bg-rope" : "border-ink bg-concrete text-ink"}`}
                  aria-hidden
                >
                  {i + 1}
                </span>
                <h3 className="font-display text-[clamp(1.6rem,2.5vw,2.15rem)] font-semibold leading-[1.05] tracking-[-0.03em]">
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.title}
                </h3>
                <p className="mt-4 max-w-[44ch] text-[1.02rem] leading-[1.55] text-ink/85">{s.body}</p>
                <div className="mt-8 lg:hidden">
                  <StepPlate step={i} on={active === i} />
                </div>
              </li>
            ))}
          </ol>

          <div className="hidden lg:col-span-7 lg:col-start-6 lg:block">
            <div className="sticky top-24 grid pl-10 xl:pl-16">
              {STEPS.map((s, i) => (
                <div
                  key={s.title}
                  aria-hidden={active !== i}
                  className={`[grid-area:1/1] transition-opacity duration-300 ${active === i ? "opacity-100" : "pointer-events-none opacity-0"}`}
                >
                  <StepPlate step={i} on={active === i} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </Wrap>
    </section>
  );
}

// ------------------------------------------------------------------ plates

const CHECKS: [string, string, number][] = [
  ["Line is Active", "LineNotActive", 6012],
  ["Line has not matured", "LineMatured", 6013],
  ["Draws are not paused", "DrawsPaused", 6014],
  ["Principal stays within limit × available factor", "ExceedsAvailableLimit", 6015],
  ["Collateral stays at or above the minimum ratio", "InsufficientCollateral", 6016],
  ["Attestation is younger than the maximum age", "StaleAttestation", 6017],
  ["Attested equity meets the covenant", "EquityCovenantBreached", 6018],
  ["Unsecured debt stays within Fender's value", "ExceedsFenderCover", 6019],
  ["Pool cash stays above the buffer", "BelowCashBuffer", 6020],
];

function Plate({ state, children, note }: { state: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <figure className="border border-ink/80 bg-slab">
      <div className="flex items-center justify-between gap-3 border-b border-seam px-4 py-3 sm:px-5">
        <span className="label">Example line, illustrative values</span>
        <span className="flex flex-wrap justify-end gap-1.5">{state}</span>
      </div>
      <div className="px-4 py-5 sm:px-5 sm:py-6">{children}</div>
      {note ? <figcaption className="border-t border-seam px-4 py-3 text-[0.8rem] text-steel sm:px-5">{note}</figcaption> : null}
    </figure>
  );
}

function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <code className={`font-mono text-[0.72rem] tracking-[0.01em] ${className}`}>{children}</code>;
}

function StepPlate({ step, on }: { step: number; on: boolean }) {
  switch (step) {
    case 0:
      return (
        <Plate state={<StateChip state="Approved" />} note={<>Opening a line is a loosening change, so it waits like any other.</>}>
          <SwlStamp value="2,000,000" className="text-ink" />
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            <Field k="Rate" v="11.00% APR" />
            <Field k="Collateral min" v="35% of debt" />
            <Field k="Margin call at" v="30% of debt" />
          </dl>
          <div className="mt-7">
            <div className="flex items-baseline justify-between gap-3">
              <Mono className="text-steel">activates_at = now + loosen_timelock</Mono>
              <span className="label">72h</span>
            </div>
            <div className="mt-2 h-2 w-full bg-seam">
              <div
                className="h-full origin-left bg-ink transition-transform ease-linear"
                style={{ transform: `scaleX(${on ? 1 : 0})`, transitionDuration: on ? "2400ms" : "0ms" }}
              />
            </div>
          </div>
        </Plate>
      );
    case 1:
      return (
        <Plate state={<StateChip state="Active" />} note={<>Before the checks, the destination must be a USDC account owned by the line&rsquo;s draw wallet.</>}>
          <ol className="divide-y divide-seam border-y border-seam">
            {CHECKS.map(([text, err, code], i) => (
              <li key={err} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-3 py-2">
                <span className="num text-[0.7rem] text-steel">{i + 1}</span>
                <span className="min-w-0 text-[0.86rem] leading-snug">
                  {text}
                  <Mono className="mt-0.5 block text-steel">
                    {err} <span className="opacity-70">{code}</span>
                  </Mono>
                </span>
                <span
                  className={`flex h-4 w-4 items-center justify-center border transition-colors duration-200 ${
                    on ? "border-ok bg-ok" : "border-seam bg-transparent"
                  }`}
                  style={{ transitionDelay: on ? `${120 + i * 110}ms` : "0ms" }}
                  aria-hidden
                >
                  <svg viewBox="0 0 12 12" className={`h-2.5 w-2.5 ${on ? "opacity-100" : "opacity-0"}`} style={{ transition: "opacity 150ms", transitionDelay: on ? `${120 + i * 110}ms` : "0ms" }}>
                    <path d="M2 6.2 L4.8 9 L10 3" fill="none" stroke="var(--slab)" strokeWidth="1.8" />
                  </svg>
                </span>
              </li>
            ))}
          </ol>
        </Plate>
      );
    case 2:
      return (
        <Plate state={<StateChip state="Active" />} note={<>The hash proves the report wasn&rsquo;t changed after the fact. The inputs are public, so anyone can recompute it.</>}>
          <div className="border border-seam bg-concrete">
            <div className="border-b border-seam px-3 py-2">
              <span className="label">One transaction, signed by Harbormaster</span>
            </div>
            <ol className="divide-y divide-seam">
              <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-2 px-3 py-2.5">
                <span className="num text-[0.7rem] text-steel">1</span>
                <span className="text-[0.86rem]">
                  Memo <Mono className="text-steel">report.json</Mono>
                  <span className="mt-0.5 block text-[0.8rem] text-steel">wallets read, collateral, computed equity</span>
                </span>
              </li>
              <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-2 px-3 py-2.5">
                <span className="num text-[0.7rem] text-steel">2</span>
                <Mono className="text-[0.78rem]">post_attestation(equity, sha256(report.json))</Mono>
              </li>
            </ol>
          </div>
          <div className="mx-auto h-6 w-px bg-ink" aria-hidden />
          <dl className="divide-y divide-seam border border-ink/70">
            {[
              ["last_attestation", "time of this transaction"],
              ["last_equity", "the equity in the report"],
              ["last_report_hash", "SHA-256 of the memo"],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2.5">
                <dt><Mono>{k}</Mono></dt>
                <dd className="text-[0.82rem] text-steel">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-[0.82rem] text-steel">
            Older than <Mono>max_attestation_age</Mono> (24h by default): every draw fails, and anyone can <Mono>crank</Mono> the line into Frozen.
          </p>
        </Plate>
      );
    case 3:
      return (
        <Plate
          state={<><StateChip state="Frozen" /><StateChip state="Called" /></>}
          note={<>None of these loosens anything. Only the council can lift a Harbormaster freeze or restore the limit, and a call ends only when the borrower cures it.</>}
        >
          <span className="label">Available limit</span>
          <div className="mt-3">
            <TensionBar value={on ? 0.6 : 1} marks={[{ at: 0.2, label: "Floor 20%" }]} label="Available limit as a share of the SWL" />
          </div>
          <ul className="mt-6 divide-y divide-seam border-y border-seam">
            {[
              ["Freeze", "tighten(0)", "Active becomes Frozen. No draws."],
              ["Cut factor", "tighten(1, bps)", "Lowers the available limit, never below 20%."],
              ["Margin call", "tighten(2)", "Called, with a deadline of now + cure_window."],
            ].map(([name, sig, effect]) => (
              <li key={name} className="grid gap-1 py-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-4">
                <span className="text-[0.9rem] font-medium">
                  {name}
                  <Mono className="mt-0.5 block font-normal text-steel">{sig}</Mono>
                </span>
                <span className="text-[0.86rem] text-ink/80">{effect}</span>
              </li>
            ))}
          </ul>
        </Plate>
      );
    default:
      return (
        <Plate state={<StateChip state="Called" />} note={<>A cured line goes back to Frozen instead of Active if a freeze is still in force.</>}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="border border-ok/50 p-4">
              <span className="label text-ok">Cured</span>
              <p className="mt-2 text-[0.88rem]">
                <Mono>repay</Mono> or <Mono>post_collateral</Mono> brings collateral back above the minimum.
              </p>
              <div className="mt-4">
                <StateChip state="Active" />
              </div>
            </div>
            <div className="border border-breach/50 p-4">
              <span className="label text-breach">Deadline missed</span>
              <ol className="mt-2 space-y-3 text-[0.88rem]">
                <li>
                  <Mono>crank</Mono>: the unsecured amount is booked as expected loss.
                  <div className="mt-1.5">
                    <StateChip state="Delinquent" />
                  </div>
                </li>
                <li>
                  <Mono>declare_default</Mono>: collateral moves to the pool, the rest is written off, Fender first.
                  <div className="mt-1.5">
                    <StateChip state="Defaulted" />
                  </div>
                </li>
              </ol>
            </div>
          </div>
        </Plate>
      );
  }
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="label">{k}</dt>
      <dd className="num mt-1 text-[0.95rem]">{v}</dd>
    </div>
  );
}
