/**
 * The loss order, drawn from the same formulas the program uses:
 *   pool_value   = assets - losses
 *   senior_value = min(senior_claim, pool_value)
 *   fender_value = pool_value - senior_value
 * Numbers are illustrative inputs passed from the MDX page, not pool data.
 */
type Scenario = { label: string; loss: number };

const usd = (n: number) => `$${(n / 1_000_000).toFixed(2)}M`;
const nav = (n: number) => n.toFixed(4);

export function LossWaterfall({
  senior,
  fender,
  scenarios,
}: {
  /** Senior claim, in dollars of USDC. */
  senior: number;
  /** Fender value before any loss. */
  fender: number;
  scenarios: Scenario[];
}) {
  const total = senior + fender;
  const rows = [{ label: "Before any loss", loss: 0 }, ...scenarios].map((s) => {
    const pool = Math.max(0, total - s.loss);
    const seniorValue = Math.min(senior, pool);
    const fenderValue = pool - seniorValue;
    return { ...s, pool, seniorValue, fenderValue };
  });
  const pct = (n: number) => `${(n / total) * 100}%`;

  return (
    <figure className="not-prose my-8 border border-seam bg-slab">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-seam px-4 py-3">
        <span className="label">Loss order · illustrative numbers</span>
        <span className="flex flex-wrap gap-4 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-steel">
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 bg-ink" aria-hidden />Senior</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 bg-rope" aria-hidden />Fender</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 border border-breach bg-breach/25" aria-hidden />Lost</span>
        </span>
      </div>
      <ol className="divide-y divide-seam">
        {rows.map((r) => {
          const seniorLost = senior - r.seniorValue;
          const fenderLost = fender - r.fenderValue;
          return (
            <li key={r.label} className="grid gap-3 px-4 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] md:items-center md:gap-6">
              <div className="min-w-0">
                <p className="text-[0.95rem] font-medium text-ink">{r.label}</p>
                <p className="num mt-1 text-[0.72rem] text-steel">
                  Pool value {usd(r.pool)}
                </p>
              </div>
              <div className="min-w-0">
                <div
                  className="flex h-5 w-full overflow-hidden border border-seam"
                  role="img"
                  aria-label={`Senior ${usd(r.seniorValue)}, Fender ${usd(r.fenderValue)}, lost ${usd(r.loss)}`}
                >
                  <span className="h-full bg-ink" style={{ width: pct(r.seniorValue) }} />
                  {seniorLost > 0 && <span className="h-full border-x border-breach bg-breach/25" style={{ width: pct(seniorLost) }} />}
                  <span className="h-full bg-rope" style={{ width: pct(r.fenderValue) }} />
                  {fenderLost > 0 && <span className="h-full bg-breach/25" style={{ width: pct(fenderLost) }} />}
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[0.7rem] tabular-nums sm:grid-cols-4">
                  <div><dt className="text-steel">Senior</dt><dd className="text-ink">{usd(r.seniorValue)}</dd></div>
                  <div><dt className="text-steel">Senior NAV</dt><dd className={seniorLost > 0 ? "text-breach" : "text-ink"}>{nav(r.seniorValue / senior)}</dd></div>
                  <div><dt className="text-steel">Fender</dt><dd className="text-ink">{usd(r.fenderValue)}</dd></div>
                  <div><dt className="text-steel">Fender NAV</dt><dd className={fenderLost > 0 ? "text-breach" : "text-ink"}>{nav(r.fenderValue / fender)}</dd></div>
                </dl>
              </div>
            </li>
          );
        })}
      </ol>
      <figcaption className="border-t border-seam px-4 py-3 text-[0.8rem] text-steel">
        NAV assumes {usd(senior)} of Senior and {usd(fender)} of Fender were deposited at 1.0000 and ignores interest and
        Senior accrual, so only the loss moves the numbers.
      </figcaption>
    </figure>
  );
}
