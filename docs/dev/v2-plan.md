# Bollard v2: the full devnet product

Goal: everything in the design brief working end to end on devnet, with nothing simulated except test money and the fictional demo desks.

The v1 program (`CSTyG7…1vvi`) and demo pool stay untouched while Dev3pack judging runs. v2 ships as a **new program ID** with its own pools; the app switches to it once v2 is verified, and v1 stays readable.

## Verified on devnet (28–29 Nov 2026)

| Dependency | Program | Status |
|---|---|---|
| Squads v4 | `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` | executable |
| Token ACL | `TACLkU6CiCdkQN2MjoyDkVg2yAH9zkxiHDsiztQ52TP` | executable |
| Solana Attestation Service | `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG` | executable |
| Pyth receiver / push oracle | `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` / `pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT` | executable |
| Metaplex Token Metadata | `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s` | executable |
| Kamino Lend | `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD` | executable |
| Hyperliquid testnet info API | `https://api.hyperliquid-testnet.xyz/info` | public |

## Workstreams

### A. Program v2 (core protocol)
1. **Any stablecoin, either token program.** `token_interface` throughout, so a pool can run on classic SPL (USDC) or Token-2022 (USDG). Seed a test-USDC pool and a test-USDG (Token-2022) pool.
2. **Multi-asset collateral.** Per-pool collateral registry (mint, Pyth feed id, haircut, max share). SOL (wrapped) priced by the Pyth SOL/USD feed with staleness and confidence checks; USDC at par. Collateral ratio uses haircut values. Adding an asset or changing a haircut upward is a timelocked change.
3. **Seizure on default.** Collateral moves to a pool-owned recovery vault and is booked at haircut value until sold; recovery proceeds flow back through the waterfall.
4. **Epoch redemptions.** Senior: requests join the current epoch; at close, free cash above the buffer fills pro rata at the epoch NAV, the rest rolls. Fender: lockup after deposit plus redemption windows. Demo pools use minutes, not weeks.
5. **Fender holders gated.** Fender mint is Token-2022 with DefaultAccountState = Frozen; thawing goes through Token ACL with a gate that checks a Solana Attestation Service credential. Senior stays freely transferable; deposits and redemptions check the credential.
6. **Share metadata** (from v1.1) and **memo-verified attestations** (from v1.1) carried over.
7. **Line lifecycle complete.** `close_line` (Closed state), borrower `request_line` (on-chain application record the council approves or rejects), covenant edits as timelocked changes.
8. LiteSVM tests for every path, plus Surfpool runs against the real devnet Pyth, Squads and Token ACL accounts.

### B. Governance and identity
1. **Risk Council on Squads.** Pool authority is a Squads v4 vault (2-of-3 on devnet). The app builds council actions as Squads proposals; members approve and execute in the app.
2. **Credentials.** A devnet credential issuer (clearly labelled demo issuer) on the Solana Attestation Service: "verified lender" and "professional investor" schemas. The app's onboarding issues them after a demo verification step.

### C. Harbormaster v2
1. **Real data source:** each desk declares a Hyperliquid testnet address; Harbormaster reads its account value and margin usage from the public testnet API, alongside on-chain wallets and collateral.
2. **Rules** per desk: minimum equity, maximum leverage, stale-data freeze, collateral ratio near call.
3. **Alerts:** a public feed per line plus optional webhook (Telegram) when a line is tightened.
4. Runs on the existing GitHub Action.

### D. App v2
1. Onboarding: lender credential flow, borrower line application, council review queue.
2. Collateral console: post SOL or USDC, live Pyth price, haircut and ratio.
3. Redemption queue UI with epoch countdowns and fill history.
4. Multi-pool switcher (USDC / USDG).
5. History: NAV, utilization and attestation charts from indexed events.
6. Council on Squads: proposals, approvals, execution.

### E. Composability
1. An isolated Kamino market on devnet with Senior as collateral (if the devnet Kamino deployment supports market creation via the manager CLI).
2. Docs: v2 reference, migration notes from v1.

## Order
1. A1–A4 with tests (the protocol core). 2. B1 and A5 (governance and gating). 3. C (Harbormaster v2). 4. D in step with each program feature. 5. E last.
