import type { ReactNode } from "react";
import { Heading, Source, Wrap } from "./primitives";

/** Drift facts from docs/research-facts.md; the guard from programs/bollard/src/guard.rs. */
export function AfterDrift() {
  return (
    <section aria-labelledby="drift-title" className="border-t border-seam py-20 sm:py-28 lg:py-36">
      <Wrap>
        <Heading id="drift-title">Built after Drift</Heading>

        <div className="mt-14 grid gap-14 lg:mt-20 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-5">
            <p className="font-display tabular-nums text-[clamp(4.5rem,11vw,9.5rem)] font-medium leading-[0.82] tracking-[-0.06em]">
              $285M
            </p>
            <p className="mt-6 max-w-[42ch] text-[1.05rem] leading-[1.55]">
              is about what Drift lost on 1 April 2026. Two of the five signers on its Security Council had been socially
              engineered into pre-signing durable-nonce transactions, on a 2-of-5 council with no timelock.
            </p>
            <Source className="mt-3">BlockSec, 3 Apr 2026; CoinDesk, 2 Apr 2026.</Source>

            <div className="mt-10 space-y-4 text-ink/85">
              <p className="max-w-[44ch]">
                A normal Solana transaction expires about a minute after it is signed. A durable-nonce transaction starts with{" "}
                <code className="font-mono text-[0.85em]">AdvanceNonceAccount</code> and stays valid until someone sends it.
              </p>
              <p className="max-w-[44ch]">
                Every council and Harbormaster instruction in Bollard reads the instructions sysvar and refuses any transaction
                whose first instruction is that call. A signer can&rsquo;t be talked into signing something today that an attacker
                sends next week.
              </p>
            </div>
          </div>

          <div className="space-y-5 lg:col-span-6 lg:col-start-7">
            <Slip
              tone="breach"
              title="Pre-signed with a durable nonce"
              rows={[
                ["ix 0", "System Program", "AdvanceNonceAccount"],
                ["ix 1", "bollard", "queue_change(RaiseLimit, …)"],
              ]}
              result={<>rejected: DurableNonceForbidden 6007</>}
            />
            <Slip
              tone="ok"
              title="Signed and sent now"
              rows={[
                ["", "recent blockhash", "expires in about a minute"],
                ["ix 0", "bollard", "queue_change(RaiseLimit, …)"],
              ]}
              result={<>ok: PendingChange created, eta = now + 72h</>}
            />
            <p className="text-[0.92rem] text-steel">
              And the change still waits. Opening a line and raising a limit wait 72 hours in public (120 seconds on the devnet
              demo pool), with a countdown on Lookthrough. The two council actions that loosen at once, lifting a freeze and
              unpausing, carry the same guard.
            </p>
          </div>
        </div>

        <div className="mt-16 lg:mt-24">
          <dl className="border-t border-ink">
            <div className="hidden border-b border-seam py-3 md:grid md:grid-cols-[28%_30%_minmax(0,1fr)] md:gap-6" aria-hidden>
              <span />
              <span className="label">Drift, 1 Apr 2026</span>
              <span className="label text-rope-ink">Bollard v0</span>
            </div>
            <Row k="Pre-signed admin transactions" a="Signers pre-signed durable-nonce transactions" b="Rejected on every council and Harbormaster instruction" />
            <Row k="Loosening changes" a="No timelock" b="72-hour public timelock (120 seconds on the devnet demo pool)" />
            <Row k="Who signs" a="2 of 5 Security Council signers" b="One deployer key on devnet. A Squads multisig is planned." />
          </dl>
          <p className="mt-6 max-w-[64ch] text-[0.92rem] text-steel">
            Kamino&rsquo;s lending program has rejected admin instructions in transactions containing AdvanceNonceAccount since
            v1.24.0 (July 2026). Bollard&rsquo;s guard is tested with LiteSVM in the repository. The program has not been audited.
          </p>
          <Source className="mt-2">github.com/Kamino-Finance/klend.</Source>
        </div>
      </Wrap>
    </section>
  );
}

function Slip({
  tone,
  title,
  rows,
  result,
}: {
  tone: "ok" | "breach";
  title: string;
  rows: [string, string, string][];
  result: ReactNode;
}) {
  const edge = tone === "ok" ? "border-ok/60" : "border-breach/60";
  const text = tone === "ok" ? "text-ok" : "text-breach";
  return (
    <figure className={`border bg-slab ${edge}`}>
      <figcaption className="flex items-center justify-between gap-3 border-b border-seam px-4 py-2.5">
        <span className="text-[0.9rem] font-medium">{title}</span>
        <span className="label">Transaction</span>
      </figcaption>
      <dl className="divide-y divide-seam font-mono text-[0.7rem] sm:text-[0.74rem]">
        {rows.map(([ix, prog, what]) => (
          <div key={ix + prog} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-4 py-2.5 sm:grid-cols-[2.5rem_minmax(0,0.9fr)_minmax(0,1.3fr)]">
            <dt className="text-steel">{ix}</dt>
            <dd className="text-steel">{prog}</dd>
            <dd className="col-start-2 text-ink sm:col-start-auto">{what}</dd>
          </div>
        ))}
      </dl>
      <p className={`border-t border-seam px-4 py-2.5 font-mono text-[0.7rem] sm:text-[0.74rem] ${text}`}>{result}</p>
    </figure>
  );
}

function Row({ k, a, b }: { k: string; a: string; b: string }) {
  return (
    <div className="grid gap-1.5 border-b border-seam py-4 md:grid-cols-[28%_30%_minmax(0,1fr)] md:gap-6">
      <dt className="text-[0.95rem] font-medium">{k}</dt>
      <dd className="text-[0.95rem] text-steel">
        <span className="label mr-2 md:hidden">Drift</span>
        {a}
      </dd>
      <dd className="text-[0.95rem]">
        <span className="label mr-2 text-rope-ink md:hidden">Bollard v0</span>
        {b}
      </dd>
    </div>
  );
}
