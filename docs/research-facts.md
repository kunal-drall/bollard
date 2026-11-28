# Research facts (approved for public copy)

Only these figures may appear on the landing page, docs or pitch. Each carries its source and date. Checked between 26 and 28 Nov 2026 unless noted.

## Market

| Fact | Source |
|---|---|
| About $850M is borrowed through protocols in DefiLlama's uncollateralized-lending category, and $0 on Solana | DefiLlama, Nov 2026 |
| Kamino has about $772M borrowed and Jupiter Lend about $859M, all against collateral | DefiLlama, Nov 2026 |
| About $85M of Huma's PST sits in Kamino and Jupiter Lend; $44.5M of Maple's syrupUSDC sits in Kamino | DefiLlama / Kamino API, Nov 2026 |
| Top market makers pay 8.5–11% for unsecured stablecoin lines on Wildcat (Wintermute 8.5–8.75%, Keyrock 8.5–8.75%, Hyperithm 10–11%) | DefiLlama yields, 28 Nov 2026 |
| Wildcat has $134.2M borrowed | DefiLlama, 28 Nov 2026 |
| Maple's syrupUSDC book: $586M of loans against $882M of collateral, a 150.4% ratio | maple.finance/transparency/products/syrupusdc, verified 24 Nov 2026 |
| Maple keeps about 1.3% of loans outstanding as revenue a year ($15.0M on $1.13B) | DefiLlama, Nov 2026 |
| CeFi crypto borrowing totals $22.98B | Galaxy, Crypto Leverage Report Q2 2026 (17 Aug 2026) |

## Failures Bollard is designed around

| Fact | Source |
|---|---|
| Orthogonal Trading defaulted on $36M through Maple after misrepresenting its position (Dec 2022); pool cover returned about $152K | M11 Credit update on Medium; Blockworks |
| Goldfinch lost about $18M across defaults and proposed a wind-down (GIP-87, June 2026) | The Defiant; CryptoSlate |
| TrueFi: Blockwater ($3.4M) and Invictus ($1M) defaulted in Oct 2022; staker slashing covered about $1.36M | CryptoSlate |
| Kinto's facility was Wildcat's first default; lenders recovered 76% | The Block, 8 Sep 2025 |
| Drift lost about $285M on 1 Apr 2026: two of five Security Council signers were socially engineered into pre-signing durable-nonce transactions on a 2-of-5 council with no timelock | BlockSec, 3 Apr 2026; CoinDesk, 2 Apr 2026 |
| Stream's xUSD lost $93M; MEV Capital fell from $1.5B to about $300M under management in 2026 | Earlier research, Nov 2026 |

## Solana building blocks

| Fact | Source |
|---|---|
| Token ACL program is live on mainnet (`TACLkU6CiCdkQN2MjoyDkVg2yAH9zkxiHDsiztQ52TP`) | solana.com/docs/tokenization/token-acl; on-chain read 28 Nov 2026 |
| Kamino's lending program rejects admin instructions in transactions containing AdvanceNonceAccount (since v1.24.0, Jul 2026) | github.com/Kamino-Finance/klend |
| Anyone can deploy an isolated Kamino market with the kamino-manager CLI and hand it to a Squads multisig | docs.kamino.com/curators/markets |
| Solana Attestation Service has been live on mainnet since May 2025 | solana.com/news/solana-attestation-service |
