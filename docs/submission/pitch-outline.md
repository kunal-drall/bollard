# Pitch outline

Ten slides. Each slide has one claim and the proof for it. Every market number comes from [research-facts.md](../research-facts.md) with its source, and every product number from the program (SPEC.md, `docs/dev/program-notes.md`, `/docs`). Demo values (test USDC, fictional devnet demo desks) never appear as market or traction numbers.

**What the deck is for.** Dev3pack's video must be a demo, not a deck ([FAQ](https://hack.dev3pack.xyz/faq)), so the deck is used for three things:
1. Two or three slides exported as gallery images ([assets-checklist.md](assets-checklist.md) §1).
2. A PDF linked from the README and the form description.
3. A live demo day, Stage 2 calls, or the Bridge Accelerator if Bollard is shortlisted.

## Design rules

Sources: Kevin Hale's "legible, simple, obvious" ([YC](https://www.ycombinator.com/blog/how-to-design-a-better-pitch-deck)), Ralston's seven-word rule ([YC](https://www.ycombinator.com/blog/guide-to-demo-day-pitches/)), and the Load design system in SPEC.md.

- 1920×1080. `--concrete` ground, `--ink` text, `--rope` as the only accent. `--ok`, `--warn` and `--breach` appear only on risk states.
- Headline in Funnel Display, seven words or fewer, at the top. Labels and sources in Martian Mono, uppercase, small, `--steel`.
- One idea per slide. Every chart or screenshot carries a caption stating its conclusion. Screenshots are cropped to the one component that proves the point (an `SwlStamp`, a `TensionBar`, the checklist), never a full page.
- A source line at the bottom of every slide that has a number.
- Square or 2px corners, borders instead of shadows, no gradients, no stock imagery, no emoji.

---

## 1. Title

- **Headline:** the `bollard` wordmark, then: "Credit lines for Solana trading firms, with every line's risk public." This is the README tagline. Founders may reword it.
- **Visual:** the Mark, and an `SwlStamp` reading `SWL 250,000 USDC · DEVNET DEMO DESK`.
- **Claim:** Bollard is a working credit-line protocol on Solana devnet.
- **Proof:** `app.bollard.credit`, the program ID `CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi` (devnet), and the GitHub repo.
- **Say:** the one sentence, then "everything I'll show is live on devnet."

## 2. The gap

- **Headline:** "Unsecured credit exists. Not on Solana."
- **Visual:** two big `Figure`s, `≈$850M` and `$0`, with mono labels `BORROWED, UNCOLLATERALIZED-LENDING PROTOCOLS` and `OF IT ON SOLANA`. A smaller row underneath: `8.5–11%`, labelled `WHAT TOP MARKET MAKERS PAY ON WILDCAT`.
- **Claim:** trading firms already borrow without full collateral and pay for it. Solana has no venue for it.
- **Proof:**
  - About $850M borrowed in DefiLlama's uncollateralized-lending category, $0 on Solana (DefiLlama, Nov 2026).
  - Wildcat has $134.2M borrowed (DefiLlama, 28 Nov 2026).
  - Wintermute and Keyrock pay 8.5–8.75%, Hyperithm 10–11% (DefiLlama yields, 28 Nov 2026).
- **Say:** keep the $22.98B CeFi crypto borrowing figure (Galaxy, Crypto Leverage Report Q2 2026, 17 Aug 2026) as a spoken aside at most. Graham and Ralston both warn that broad market figures carry little weight next to specific ones.

## 3. Where Bollard sits

- **Headline:** "Between full collateral and none."
- **Visual:** a single horizontal `TensionBar`-style spectrum, left to right:
  - `KAMINO · JUPITER LEND: FULLY COLLATERALIZED`
  - `MAPLE syrupUSDC BOOK: 150.4%`
  - `BOLLARD: PART-SECURED, PUBLIC RISK` (in `--rope`)
  - `WILDCAT: UNSECURED`
- **Claim:** the market offers over-collateralized loans or unsecured ones. A part-secured line, with the unsecured part capped by first-loss capital and shown in public, is missing. This is the insight slide (Seibel: "A unique insight is specific").
- **Proof:**
  - Kamino about $772M borrowed and Jupiter Lend about $859M, all against collateral (DefiLlama, Nov 2026).
  - Maple's syrupUSDC book: $586M of loans against $882M of collateral, 150.4% (maple.finance transparency page, verified 24 Nov 2026).
  - Wildcat lines are unsecured (slide 2).
- **Say:** credit tokens already work as collateral on Solana: about $85M of Huma's PST sits in Kamino and Jupiter Lend, and $44.5M of Maple's syrupUSDC in Kamino (DefiLlama / Kamino API, Nov 2026). Senior (`blUSDC`) is designed for that use.

## 4. Why credit protocols lost money

- **Headline:** "The losses came from three failure modes."
- **Visual:** three columns: `POSITION MISSTATED`, `COVER TOO THIN`, `ADMIN TOO FAST`. One loss under each in mono, with the source line underneath.
- **Claim:** past credit losses had specific mechanical causes, and each can be designed against.
- **Proof:**
  - **Misstated position:** Orthogonal Trading defaulted on $36M through Maple after misrepresenting its position (Dec 2022); pool cover returned about $152K (M11 Credit; Blockworks).
  - **Thin cover:** TrueFi's Blockwater ($3.4M) and Invictus ($1M) defaults were met by about $1.36M of staker slashing (CryptoSlate). Kinto, Wildcat's first default, returned 76% to lenders (The Block, 8 Sep 2025). Goldfinch lost about $18M across defaults and proposed a wind-down (GIP-87, June 2026; The Defiant, CryptoSlate).
  - **Admin too fast:** Drift lost about $285M on 1 Apr 2026. Two of five Security Council signers were socially engineered into pre-signing durable-nonce transactions, on a 2-of-5 council with no timelock (BlockSec, 3 Apr 2026; CoinDesk, 2 Apr 2026).
- **Don't use:** the Stream xUSD / MEV Capital line. Its source is "Earlier research, Nov 2026" with no publication named. Keep it off slides until it has a citable source.

## 5. The product

- **Headline:** "One pool. Two tokens. Rated lines."
- **Visual:** a cropped screenshot of `/app` (pool value, Senior and Fender NAV, the Fender share against its 20% mark), captioned "Live devnet pool. Desks are fictional demo desks."
- **Claim:**
  - Lenders choose **Senior** (`blUSDC`), which is paid first and accrues toward a target, or **Fender** (`bfUSDC`), which takes losses first and earns the residual.
  - Firms draw from lines rated with an **SWL** (safe working load) and part-secured by USDC in a vault the program owns.
- **Proof:** these are the program's parameters, not market data.
  - Senior target 7%, Fender minimum 20% of pool value, cash buffer 15% (`docs/concepts/pool`).
  - The demo lines use a 35% minimum and 30% call collateral ratio. These are values set per line.
- **Say:** "Lenders pick how much risk they take, and that's all they have to understand."

## 6. Inside a line

- **Headline:** "Nine checks before any USDC moves."
- **Visual:** the borrower console's nine-item checklist, all `--ok`:
  1. state Active
  2. before maturity
  3. draws not paused
  4. within limit × factor
  5. collateral ratio
  6. fresh attestation
  7. equity covenant
  8. unsecured debt ≤ Fender's value
  9. cash buffer

  Beside it, a small panel: `HARBORMASTER: FREEZE · CUT · CALL. NEVER LOOSEN.`
- **Claim:** each slide-4 failure mode has a check enforced in the program, not by a person.
  - Misstated position → collateral plus signed attestations.
  - Thin cover → unsecured ≤ Fender at every draw, and Fender ≥ 20% for Senior to grow.
  - Slow reaction → Harbormaster tightens immediately, and stale data freezes a line.
- **Proof:** the LiteSVM tests in `programs/bollard/tests/bollard.rs`, 15 in total, run with `pnpm program:test`:
  - `each_draw_check_fails_with_its_own_error`
  - `harbormaster_cannot_loosen`
  - `stale_attestation_crank_freezes_and_fresh_attestation_unfreezes`
  - `margin_call_delinquent_default_loss_hits_fender_before_senior`
- **Say:** the honest edge. The unsecured check is per line at draw time, so several lines failing together can still reach Senior (`docs/concepts/loss-order`).

## 7. Lookthrough

- **Headline:** "Every line's risk, public, read from chain."
- **Visual:** a cropped Lookthrough row for each of the three demo desks (Active, Frozen, Called or Delinquent), then the waterfall: `COLLATERAL → FENDER → SENIOR`.
- **Claim:** a lender doesn't have to trust a dashboard. Every figure comes from program accounts, and every attestation can be checked.
- **Proof:**
  - Each attestation is one transaction: a Memo carrying the report JSON plus `post_attestation` storing its SHA-256 on the line.
  - `printf '%s' '<memo>' | shasum -a 256` reproduces the hash (`docs/lookthrough`).
- **Say:** what it can't tell you. The hash proves integrity, not accuracy, and Harbormaster v0 sees only the borrower's declared Solana wallets and the line's collateral.

## 8. The Drift lesson

- **Headline:** "No pre-signed admin. Loosening waits in public."
- **Visual:** a two-row table. `TIGHTEN: IMMEDIATE` (freeze, cut, margin call). `LOOSEN: 72-HOUR PUBLIC TIMELOCK` (open line, raise limit, restore factor). Underneath: `EVERY AUTHORITY AND KEEPER INSTRUCTION REJECTS AdvanceNonceAccount AT INDEX 0`.
- **Claim:** the mechanism behind the Drift loss is closed at the program level, and lenders see every loosening change before it can take effect.
- **Proof:**
  - The guard runs on every authority and keeper instruction (program notes, item 1). Test: `durable_nonce_guard_rejects_authority_instructions`.
  - Kamino's lending program has rejected admin instructions in transactions containing AdvanceNonceAccount since v1.24.0, Jul 2026 (github.com/Kamino-Finance/klend).
  - The devnet demo pool uses a 120-second timelock so judges can watch one complete. The default is 72 hours.
- **Say:** what it doesn't buy. A signer who signs something harmful in real time; that's what the timelock, a multisig and Lookthrough are for (`docs/security`). Two council actions loosen immediately: restoring a frozen line and unpausing. Both are guarded and disclosed.

## 9. Business model, limits, roadmap

- **Headline:** "A share of interest. Honest about v0."
- **Visual:**
  - Left: `11% OF INTEREST PAID ≈ 1.2% OF DRAWN A YEAR AT AN 11% RATE`, then `MAPLE: ≈1.3% OF LOANS OUTSTANDING A YEAR`.
  - Right, two lists. `V0 CANNOT`: Solana-only view, USDC-only collateral, one council key, no audit. `V1 PLANNED`: Pyth SOL/LST collateral, Token ACL Fender, Squads council, exchange API connectors, Kamino isolated market for blUSDC.
- **Claim:** revenue scales with drawn credit, at a take rate comparable to the largest on-chain credit book. The v0 limits are known and each has a planned fix.
- **Proof:**
  - `protocol_fee_bps` = 1,100, so 11% × 11% = 1.21%, which is arithmetic on the program's default, not a forecast.
  - Maple keeps about 1.3% of loans outstanding a year as revenue, $15.0M on $1.13B (DefiLlama, Nov 2026).
  - Token ACL is live on mainnet (`TACLkU6CiCdkQN2MjoyDkVg2yAH9zkxiHDsiztQ52TP`; solana.com/docs/tokenization/token-acl).
  - Anyone can deploy an isolated Kamino market with the kamino-manager CLI and hand it to a Squads multisig (docs.kamino.com/curators/markets).
  - Roadmap: `docs/roadmap`, with no dates attached.
- **Don't:** project revenue, TVL or borrower counts. There are no real borrowers yet, so leave volume to slide 10.

## 10. Team and ask

- **Headline:** the team writes it.
- **Visual:** names, roles, and one line each on relevant experience. Then the ask.
- **Claim:** this team is suited to building trading-firm credit (founder-market fit is a Stage 2 signal, [FAQ](https://hack.dev3pack.xyz/faq)).
- **Proof:** the team's own facts. For each founder, answer:
  - What have you done in trading, credit, risk or Solana programs?
  - How long have the founders worked together? Who is technical?
  - Are you full time after the hackathon?
- **Ask:** the team's own. Options grounded in the product:
  - Trading desks willing to pilot a line.
  - Lenders willing to seed Fender.
  - A Squads council and an audit as the next milestones.
  - For judges: "open Lookthrough; it needs no wallet."
- **Say:** progress in the time available (Seibel). The program, docs and app were built during the event, per the README's before/during section.

---

## Facts deliberately left out

| Item | Why |
|---|---|
| Stream xUSD ($93M) and MEV Capital (from $1.5B to about $300M) | No publication named in research-facts.md ("Earlier research"). |
| Solana Attestation Service (live since May 2025) | Approved fact, but SAS isn't in v0 or the v1 roadmap. Mention it only if asked how attestations could standardize. |
| Any demo-pool amount (200,000 Fender, 800,000 Senior, desk limits) | Test USDC on fictional desks. Show it on screen with its label, never as traction. |
