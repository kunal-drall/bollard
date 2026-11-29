# Bollard v0 build spec

This is the contract every workstream builds against. If something here is wrong or impossible, say so in your final report instead of silently diverging.

## Product in one paragraph

Bollard gives vetted trading firms USDC credit lines on Solana. Lenders deposit USDC into one pool and receive one of two tokens: **Senior** (`blUSDC`, protected, designed to be usable as collateral elsewhere) or **Fender** (`bfUSDC`, takes losses first, earns the residual). Every line is part-secured by collateral held in a program-owned vault. A risk engine called **Harbormaster** posts signed attestations and can only *tighten* a line (freeze, cut the available limit, margin-call). The **Risk Council** (the pool authority) approves lines, and every loosening change waits on a public timelock. **Lookthrough** is the public page that shows every line's live risk.

Audience: crypto trading firms (borrowers; desktop, Phantom/Backpack/Solflare/Squads), DeFi and institutional lenders, and hackathon judges who will click through the live devnet app in under three minutes.

## Non-negotiables

- **No invented facts and no fake data.** UI reads real devnet state. Where the demo needs borrowers, they are clearly fictional devnet demo desks seeded by `scripts/seed.ts` and labelled "Devnet demo desk" in the UI. Never present demo values as real firms or real money. Market numbers on the landing page must come from `docs/research-facts.md` with their source.
- **No AI-slop design.** No purple/blue gradients, no glassmorphism, no emoji icons, no generic rounded-lg cards everywhere, no centered-everything layouts, no cream-and-serif "editorial" default, no acid-green-on-black. Follow the design system below.
- **Do not commit, push or touch git.** The lead handles git, issues and PRs.
- **Do not add npm or cargo dependencies** unless it is impossible without one. If you must, use `pnpm --filter web add <pkg>` (or the right filter) once, and list it in your final report.
- Read `apps/web/AGENTS.md`: this is Next.js 16.4 (Proxy instead of Middleware, `cacheComponents`, React 19.3). Check `apps/web/node_modules/next/dist/docs/` before using an API you are unsure of.
- Source `tools/env.sh` before any `anchor`, `solana` or `cargo` command.

## Repository layout and ownership

| Path | Owner workstream |
|---|---|
| `programs/bollard/**`, `Anchor.toml`, `Cargo.toml` | program |
| `packages/sdk/**` | program writes `src/idl/*`; scripts workstream writes the rest |
| `packages/scripts/**`, `.github/workflows/harbormaster.yml`, `apps/web/src/app/api/**` | scripts |
| `apps/web/src/app/app/**`, `apps/web/src/components/app/**`, `apps/web/src/lib/app/**` | app |
| `apps/web/src/app/about/**`, `apps/web/src/components/landing/**` | landing |
| `apps/web/src/app/docs/**`, `apps/web/content/docs/**`, `apps/web/source.config.ts`, `apps/web/src/lib/docs/**` | docs |
| `docs/submission/**` | research |
| `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`, `apps/web/src/proxy.ts`, `apps/web/src/components/brand/**`, `apps/web/src/components/ui/**` | lead (shared; read, don't restructure; small additive edits are OK if you note them) |

## Domains and routing

- `bollard.credit/` redirects to `https://app.bollard.credit`.
- `app.bollard.credit/<path>` is served by `apps/web/src/app/app/<path>` (Proxy rewrite).
- `bollard.credit/about` is the landing page; `/landing` redirects to `/about`.
- `bollard.credit/docs` is the docs (Fumadocs).
- On any other host (localhost, `*.vercel.app`), `/` redirects to `/app`, and `/app/*`, `/about`, `/docs` work directly.
- In app code, build links with `appHref(path)` and `siteHref(path)` from `@/components/brand/links` so they work on both setups.

## Program: `bollard` (Anchor 1.0.2, single program, devnet)

Program ID: `CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi` (keypair in `target/deploy/`, never commit it).

### Accounts

**Pool** — PDA `["pool", usdc_mint]`

| Field | Type | Notes |
|---|---|---|
| authority | Pubkey | Risk Council (devnet: deployer; later a Squads vault) |
| guardian | Pubkey | can pause deposits/draws only |
| harbormaster | Pubkey | keeper key: attest + tighten only |
| usdc_mint, cash_vault | Pubkey | cash vault = PDA token account `["cash", pool]`, authority = pool |
| senior_mint, fender_mint | Pubkey | PDAs `["senior", pool]`, `["fender", pool]`, 6 decimals, mint authority = pool, no freeze authority |
| senior_claim | u64 | Senior's accrued claim in USDC base units |
| senior_last_accrual | i64 | unix seconds |
| total_principal_out | u64 | sum of line principal |
| interest_receivable | u64 | accrued, unpaid line interest |
| fees_owed | u64 | protocol fees held inside cash vault, excluded from pool value |
| expected_loss | u64 | impairments booked on delinquent lines |
| senior_target_bps | u16 | default 700 |
| protocol_fee_bps | u16 | share of interest paid, default 1100 (≈1.25% of drawn at 11%) |
| buffer_bps | u16 | cash buffer as share of pool value, default 1500 |
| min_fender_bps | u16 | Fender minimum share of pool value, default 2000 |
| max_attestation_age | i64 | seconds, default 86400 (devnet demo may use less) |
| loosen_timelock | i64 | seconds, default 259200 (72h); devnet demo pool uses 120 |
| cure_window | i64 | seconds, default 172800 (48h); devnet demo uses 600 |
| line_count, change_count | u32 | counters for PDA indexes |
| paused_deposits, paused_draws | bool | |
| bump, cash_bump, senior_bump, fender_bump | u8 | |

Derived values (compute on-chain in a helper and mirror in the SDK):

- `pool_value = cash_vault.amount − fees_owed + total_principal_out + interest_receivable − expected_loss` (saturating).
- `senior_value = min(senior_claim, pool_value)`; `fender_value = pool_value − senior_value`.
- Senior accrual on every pool touch: `senior_claim += senior_claim × senior_target_bps × dt / (10_000 × 31_536_000)`.
- NAV per share = value / supply (1.0 when supply is 0). Deposits mint `amount × supply / value`; redemptions pay `shares × value / supply`.

**Line** — PDA `["line", pool, line_id u32 LE]`

| Field | Type | Notes |
|---|---|---|
| pool, borrower | Pubkey | borrower signs draws and collateral withdrawals |
| draw_wallet | Pubkey | the only owner allowed to receive drawn USDC |
| id | u32 | |
| label | [u8; 32] | display name, UTF-8, zero padded ("Desk Alder") |
| limit | u64 | the line's "SWL" (safe working load) |
| avail_factor_bps | u16 | 10_000 = full limit available; Harbormaster may only lower it, floor 2_000 |
| rate_bps | u16 | borrower APR, fixed |
| min_collateral_bps, call_collateral_bps | u16 | e.g. 3500 / 3000 of debt |
| min_equity | u64 | covenant: attested equity must stay above this |
| principal, interest_owed | u64 | |
| last_accrual | i64 | |
| collateral | u64 | USDC held in collateral vault PDA token account `["collateral", line]` (v0 accepts USDC collateral only; SOL/LST via Pyth is v1) |
| state | enum LineState | Approved, Active, Frozen, Called, Delinquent, Defaulted, Closed |
| frozen_by | enum FreezeReason | None, StaleData, Harbormaster, Council |
| activates_at, maturity, call_deadline, delinquent_since | i64 | 0 when unset |
| last_attestation, last_equity | i64, u64 | |
| last_report_hash | [u8; 32] | sha256 of the report JSON carried in the same tx's Memo |
| booked_loss | u64 | expected loss currently booked for this line |
| bump, vault_bump | u8 | |

`debt = principal + interest_owed`; `unsecured = debt.saturating_sub(collateral)`.

**PendingChange** — PDA `["change", pool, change_id u32 LE]`: `pool, line, kind (RaiseLimit | RestoreFactor), value u64, proposer, eta i64, executed bool, bump`.

### Instructions

All interest accrual happens at the start of any instruction that touches a line (`accrue_line`) or the pool (`accrue_pool`). Emit an Anchor event for every state change.

| Instruction | Signer | Effect and checks |
|---|---|---|
| `initialize_pool(params)` | authority | creates Pool, cash vault, both mints. Params: guardian, harbormaster, senior_target_bps, protocol_fee_bps, buffer_bps, min_fender_bps, max_attestation_age, loosen_timelock, cure_window |
| `deposit(tranche: u8, amount: u64)` | lender | 0 = Senior, 1 = Fender. USDC → cash vault, mint shares at NAV to lender ATA (`init_if_needed`). Senior deposit fails unless Fender stays ≥ `min_fender_bps` of pool value afterwards. Fails when `paused_deposits` |
| `redeem(tranche: u8, shares: u64)` | lender | burn shares, pay at NAV from cash. Fails if cash after < buffer (unless `total_principal_out == 0`). Fender redemption also fails if it breaks the Fender minimum while Senior supply > 0 |
| `open_line(params)` | authority | creates Line + collateral vault in state Approved, `activates_at = now + loosen_timelock`. Params: borrower, draw_wallet, label, limit, rate_bps, min_collateral_bps, call_collateral_bps, min_equity, maturity |
| `activate_line()` | anyone | Approved → Active once `now ≥ activates_at` |
| `post_collateral(amount)` | anyone | USDC → line collateral vault |
| `withdraw_collateral(amount)` | borrower | only when Active; ratio and unsecured checks must still pass afterwards |
| `draw(amount)` | borrower | destination token account must be owned by `draw_wallet` and be the USDC mint. Checks in order: state Active; `now < maturity`; `!paused_draws`; `principal + amount ≤ limit × avail_factor_bps / 10_000`; `collateral × 10_000 ≥ (debt + amount) × min_collateral_bps`; `now − last_attestation ≤ max_attestation_age`; `last_equity ≥ min_equity`; `unsecured_after ≤ fender_value`; `cash_after − fees_owed ≥ buffer`. Each failure has its own error code |
| `repay(amount)` | anyone | pays interest first, then principal. `fees_owed += interest_paid × protocol_fee_bps / 10_000`. If state is Called and the line is back above `min_collateral_bps` (or debt is 0), return to Active and clear `call_deadline`. If Delinquent and debt is 0, release `booked_loss` and return to Active |
| `post_attestation(equity: u64, report_hash: [u8;32])` | harbormaster | updates `last_attestation`, `last_equity`, `last_report_hash`. If frozen_by StaleData, unfreeze to Active |
| `tighten(action: u8, value: u16)` | harbormaster or authority | 0 Freeze (Active → Frozen, frozen_by Harbormaster/Council), 1 CutFactor (new bps must be < current and ≥ 2_000), 2 MarginCall (Active/Frozen → Called, `call_deadline = now + cure_window`). Never loosens anything |
| `council_restore()` | authority | Frozen → Active (any reason), and `avail_factor_bps` back to 10_000. Nonce-guarded |
| `crank()` | anyone | Active with stale attestation → Frozen(StaleData). Active/Frozen with `collateral × 10_000 < debt × call_collateral_bps` → Called with deadline. Called past `call_deadline` → Delinquent, book `booked_loss = unsecured`, add to `pool.expected_loss` |
| `declare_default()` | authority | Delinquent → Defaulted. Collateral moves to the cash vault; principal and interest are written off; `expected_loss −= booked_loss`. Losses fall on Fender first automatically through the value formulas. Nonce-guarded |
| `queue_change(kind, value)` | authority | creates PendingChange with `eta = now + loosen_timelock`. Nonce-guarded |
| `execute_change()` | anyone | after `eta`: RaiseLimit sets `limit = value`; RestoreFactor sets `avail_factor_bps = value` (≤ 10_000) |
| `set_paused(deposits: bool, draws: bool)` | guardian may only set true; authority may set either | Nonce-guarded |
| `withdraw_fees(amount)` | authority | `fees_owed −= amount`, transfer to authority's USDC ATA. Nonce-guarded |

**Durable-nonce guard**: every authority instruction takes the instructions sysvar and fails with `DurableNonceForbidden` if instruction 0 of the transaction is System Program `AdvanceNonceAccount` (u32 LE discriminator 4). This is the Drift lesson; test it.

### Tests (LiteSVM, Rust, `programs/bollard/tests/`)

Cover at least: pool init; Fender then Senior deposits with the subordination check; full line lifecycle (open → timelock → activate → collateral → attest → draw → repay); each draw check failing with its own error; Harbormaster cannot loosen; stale attestation → crank freezes → fresh attestation unfreezes; margin call → cure; margin call → delinquent → default with the loss landing on Fender before Senior; timelocked RaiseLimit; nonce guard rejection.

## SDK: `packages/sdk` (`@bollard/sdk`)

TypeScript, consumed by the web app and scripts. Exports: `PROGRAM_ID`, `IDL` (from `src/idl/bollard.json`), `Bollard` type (from `src/idl/bollard.ts`), PDA helpers (`poolPda(usdcMint)`, `linePda(pool, id)`, `cashVaultPda`, `seniorMintPda`, `fenderMintPda`, `collateralVaultPda(line)`, `changePda(pool, id)`), `poolMath` (pool value, senior/fender value, NAV, unsecured, collateral ratio — mirrors the program exactly), `lineStateLabel`, and `DEVNET` constants (`usdcMint`, `rpcUrl`) loaded from `src/config/devnet.json` (written by the seed script).

## Web app: `app.bollard.credit`

Pages (all under `apps/web/src/app/app/`):

| Route | Purpose | Shows |
|---|---|---|
| `/` | Pool overview | pool value, Senior NAV and target APR, Fender NAV, utilization, cash vs buffer, subordination (Fender share vs 20% minimum), lines summary, recent on-chain activity |
| `/lend` | Deposit and redeem | tranche choice with plain-language risk, NAV, your balances, deposit/redeem forms, the loss order |
| `/borrow` | Borrower console for the connected wallet | each of your lines: SWL (limit), drawn, available, collateral ratio gauge with min and call marks, attestation freshness countdown, live covenant checklist (each draw check pass/fail), draw / repay / post collateral |
| `/lookthrough` | Public risk page | every line: state chip, utilization, collateral ratio, unsecured vs Fender, attestation age, last report hash (explorer link), pending changes with countdown, pool waterfall (who loses first) |
| `/lines/[id]` | Line detail | parameters, covenant status, event history from transactions |
| `/council` | Risk Council console | open line, queue/execute changes, restore, declare default, run crank; Harbormaster actions for demo (only usable by the right keys; others see read-only) |
| `/faucet` | Devnet test USDC | mint test USDC via `/api/faucet`, link to the Solana devnet faucet for SOL |

Wallets: `@solana/wallet-adapter-react` with Wallet Standard auto-detection (no wallet-specific adapters needed). Program client: `@anchor-lang/core` + `@solana/web3.js` v1. RPC from `NEXT_PUBLIC_RPC_URL`, default `https://api.devnet.solana.com`. Every state must handle loading, empty, error and wallet-not-connected. Show explorer links for every transaction.

## Design system: "Load"

The brand idea: a bollard is the post that mooring lines tie to; quays stamp each one with its **SWL** (safe working load). Bollard's UI treats every credit line the same way: a rated load, a measured tension, a clear limit. Blue polypropylene mooring rope is the color.

Tokens live in `apps/web/src/app/globals.css` (Tailwind v4 `@theme`). Use the tokens, not literals.

- **Color.** `--concrete` page ground (light), `--slab` raised surface, `--ink` text, `--steel` secondary text, `--seam` hairlines, `--rope` (ultramarine poly-rope blue) the single brand accent, `--rope-ink` accent text on light. Semantic only for risk: `--ok`, `--warn`, `--breach`. Dark theme supported via tokens.
- **Type.** Display: Funnel Display (tight tracking, big sizes, used with restraint). Text: Funnel Sans. Data and labels: Martian Mono (uppercase, small, letter-spaced for labels; tabular for numbers).
- **Shape.** Square or 2px corners on surfaces. Chips may be fully rounded. No drop shadows except a 1px seam. Borders carry structure.
- **Signature components** (in `src/components/ui` and `src/components/brand`): `SwlStamp` (an outlined, stamped rating plate showing a limit, e.g. "SWL 2,500,000 USDC"), `StateChip`, `TensionBar` (a horizontal gauge with min/call marks), `Figure` (big number + mono label), `Mark` (the logo), `Rope` divider.
- **Motion.** Purposeful only: numbers tick on change, gauges ease, a page has at most one orchestrated moment. Respect `prefers-reduced-motion`.
- **Copy.** Plain, exact, unhurried. Numbers before adjectives. Say what the product cannot do.

## Logo

The mark is a top-down view of a double bollard (two filled circles, "bitts") with one line made fast around them in a figure-eight, the way sailors secure a line. Wordmark: lowercase "bollard" in Funnel Display. Component: `src/components/brand/mark.tsx`.
