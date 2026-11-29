# Bollard v2 program notes

Program `bollard_v2`, Anchor 1.0.2, source in `programs/bollard_v2`. These notes are for client code (SDK, app, keeper, seed scripts). Where v2 differs from `SPEC.md` and `docs/dev/program-notes.md`, these notes take precedence for v2 pools. v1 (`CSTyG7…1vvi`) is untouched.

- **Program ID:** `ARYXsv8s5kXTSdjxUYBaB1RPHDNwhmbR6AAiUbrVcmv1`. The keypair is `target/deploy/bollard_v2-keypair.json` and is never committed. Both `[programs.localnet]` and `[programs.devnet]` in `Anchor.toml` list it. It has not been deployed yet.
- **IDL:** `packages/sdk/src/idl/bollard_v2.json` and the `BollardV2` type in `packages/sdk/src/idl/bollard_v2.ts`, copied from `target/`.
- **Build:** run `source tools/env.sh && NO_DNA=1 anchor build -p bollard_v2 --ignore-keys` from the repo root. Without `--ignore-keys`, `-p` looks for the keypair under `programs/bollard_v2/target/deploy/`, writes a new stray keypair there, and then fails with a mismatch. Delete `programs/bollard_v2/target` if that happens. The build writes `target/deploy/bollard_v2.so`, `target/idl/bollard_v2.json` and `target/types/bollard_v2.ts`. A full `anchor build` would also rebuild v1.
- **Tests:** `cargo test -p bollard_v2` (LiteSVM, loads `target/deploy/bollard_v2.so`). Four targets: `tests/bollard_v2.rs` (protocol paths), `tests/security_regressions.rs` (one test per finding of the 29 Nov review, each replaying the proof of concept and asserting that it now fails), `tests/governance_identity.rs` (role changes, SAS credentials, gated Fender) and the `math` unit tests. Fixtures:
  - `programs/bollard/tests/fixtures/mpl_token_metadata.so`, shared with v1.
  - `tests/fixtures/solana_attestation_service.so` (135,680 bytes), `token_acl.so` (155,992 bytes) and `token_acl_gate.so` (72,160 bytes), 363,832 bytes in all. They are devnet dumps from 29 Nov 2026; refresh with `solana program dump <id> <file> --url devnet`.
- **Binary:** 624,640 bytes with `opt-level = "z"` and fat LTO (v1 is 358,024). On devnet the program-data account (`45 + 624,640` bytes) needs 3.174 SOL of rent (`solana rent 624685 --url devnet`, 29 Nov 2026), and a deploy needs about the same again for the buffer until it is closed. Deploy with `--max-len` equal to the file size unless headroom for upgrades is wanted.

## What changed from v1

1. **Any stablecoin, either token program.** A pool is keyed by its stable mint (`["pool", stable_mint]`), which may be classic SPL Token or Token-2022. Every stable and collateral transfer is `transfer_checked` through `anchor_spl::token_interface`. The pool stores `stable_token_program` and `stable_decimals` (always 6). Senior is a classic SPL Token mint. Fender is classic SPL Token too, unless the pool is created gated (see "Gated Fender" below), in which case Fender is Token-2022. Both share mints have 6 decimals.
2. **Token-2022 mints are screened** at `initialize_pool` and `add_collateral_asset` (`UnsupportedMint`). The program rejects TransferFeeConfig, ConfidentialTransferFeeConfig, NonTransferable, a TransferHook with a program set, and DefaultAccountState = Frozen. It accepts everything else, including PermanentDelegate, Pausable, MetadataPointer, TokenMetadata, MintCloseAuthority and a TransferHook with no program. Vaults are sized with the token program's `GetAccountDataSize`, so Token-2022 mints that need account extensions work. The issuer's powers (freeze, pause, permanent delegate) are a trust assumption, the same as USDC's freeze authority.
3. **Multi-asset collateral.** Each pool has a registry of `CollateralAsset`s. A line holds up to 4 positions, one vault per asset. Every check that used "collateral" in v1 (draw check 5 and check 8, withdraw, crank, cure, booked loss) now uses the line's **collateral value**: the sum over assets of `oracle value × (10_000 − haircut_bps) / 10_000`, with each asset capped at `max_share_bps` of the uncapped total. The pool's stable is a par-priced asset. Register it with `add_collateral_asset(feed_id = 0…0, haircut 0, max share 10_000)` right after `initialize_pool`, because nothing registers it automatically. It is the only asset that is usable at once; every other asset is listed through the timelock (see `add_collateral_asset`).
4. **Pyth prices.** Oracle-priced assets are priced from a `PriceUpdateV2` account owned by the Pyth receiver (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), parsed by hand. The program checks that the discriminator is `[34,241,35,99,157,126,244,205]` and that verification is `Full`. The feed id must equal the asset's `feed_id`, the price must be > 0, `now − publish_time ≤ pool.max_price_age`, and `conf × 10_000 ≤ price × pool.max_conf_bps`. Any write authority is accepted, whether the sponsored push feed or an update anyone posted.
5. **Default and recovery.** `declare_default` seizes collateral into a per-asset recovery vault and books it at haircut value in `pool.recovery_value`. `mark_recovery` marks it down when the price falls, and `record_recovery` turns it back into cash. See the instruction notes below.
6. **Senior redeems by epoch.** `redeem(0, …)` fails with `UseRedemptionQueue`. Senior uses `request_redeem` → `process_epoch` → `claim_redeem`. Fender still uses instant `redeem(1, …)`, now with a lockup, windows and a Senior-queue check.
7. **Line lifecycle.** Borrower applications (`request_line`, `approve_line`, `reject_line`), `close_line`, and covenant edits as timelocked changes.
8. **Pool value** is `cash − fees_owed − pending_payouts + total_principal_out + interest_receivable + recovery_value − expected_loss` (saturating at 0), where `cash` is **`pool.cash`, the stable the program has booked into the cash vault, not the vault's token balance**. `pending_payouts` is cash already set aside for filled Senior redemptions. Free cash is `cash − fees_owed − pending_payouts`. Every buffer and liquidity check uses free cash. The SDK's `poolMath` must read `pool.cash` and add the two v2 terms. Tokens sent straight to the cash vault are ignored for good.
9. **Pool creation** is restricted to the program's upgrade authority, and the Risk Council is a parameter, so a pool can be created with a Squads vault as its authority (see `initialize_pool`).
10. **Governance and identity.** Authority, guardian and Harbormaster rotate through the timelock; deposits can require a Solana Attestation Service credential; Fender can be an allowlisted Token-2022 share gated by Token ACL.
11. **Errors 6000–6028 keep their v1 codes and meanings.** v2 appends 6029–6056. `WrongMint`'s message now reads "Wrong mint or token account".

## Security review fixes (29 Nov 2026)

The review of this program found eight issues. Each is fixed, and `tests/security_regressions.rs` replays each proof of concept and asserts that the attack fails.

| # | Finding | Fix |
|---|---|---|
| 1 | An immediate tightening (disable, or a 100% haircut) valued an asset at 0, so a line could be pushed into default, all its collateral seized at a book of 0 and sold for 0. | Haircuts are capped at `MAX_HAIRCUT_BPS` = 9,000 (registration and `tighten_asset`). A disabled asset keeps its value: disabling only stops new posts. The seizure is booked at the oracle value and the haircut in force, and only what covers the debt is seized. The haircut in force at seizure is stored on the asset (`recovery_haircut_bps`), and the sale floor is `max(book released, value at the current price and that haircut)`. |
| 2 | `add_collateral_asset` was immediate, and `feed_id = 0` priced any mint at par. | New assets are created disabled and listed by a timelocked `EnableAsset`. Par pricing for any mint other than the pool's stable also needs a timelocked `AllowPar`, executed before `EnableAsset` can be queued. |
| 3 | Seized collateral was never re-marked. | New permissionless `mark_recovery`: `recovery_value = min(book, value now at the seizure haircut)`. `record_recovery` runs the same mark first. |
| 4 | An unvalued repay could leave a delinquent line's booked loss above its debt. | With no valuation, the booked loss is cut to `min(booked_loss, debt)`. |
| 5 | Fender first-deposit inflation by donation; no slippage bounds. | Internal cash accounting (`pool.cash`). `deposit` takes `min_shares`, and `redeem` and `claim_redeem` take `min_payout` (`SlippageExceeded`). A tranche with no shares outstanding restarts at NAV 1.0: any value left in it is minted to the depositor as extra shares. |
| 6 | A stale queued loosening reversed a later emergency tightening. | `PendingChange` stores the target field's value at queue time (`from`, or `from_key` for role kinds); `execute_change` fails with `ChangeStale` if it moved. |
| 7 | Anyone could fill a line's collateral slots with dust. | Only the borrower can post a mint the line does not hold yet. A slot whose amount returns to 0 through `withdraw_collateral` is freed. |
| 8 | Anyone could create the only pool for a stable mint and own it. | `initialize_pool` must be signed by the program's upgrade authority, read from the ProgramData account. |

Choice for finding 8: an upgrade-authority gate was chosen over adding the authority to the pool seeds. It keeps one canonical pool per stable mint, so clients find it from the mint alone. The upgrade authority (the deployer, `4BCx…7EuU` on devnet) signs and pays, and names the Risk Council in `params.authority`. A program made immutable (no upgrade authority) can no longer create pools.

## PDAs

| Account | Seeds (program `bollard_v2` unless noted) | Owner |
|---|---|---|
| Pool | `["pool", stable_mint]` | program |
| Cash vault | `["cash", pool]` | stable token program, authority = pool |
| Senior mint | `["senior", pool]` | SPL Token, mint authority = pool, no freeze authority |
| Fender mint | `["fender", pool]` | SPL Token with no freeze authority, or, in a gated pool, Token-2022 with DefaultAccountState = Frozen and freeze authority = pool until `gate_fender` hands it to the Token ACL MintConfig |
| Senior escrow (queued Senior) | `["senior_escrow", pool]` | SPL Token, authority = pool |
| Fender escrow (locked Fender) | `["fender_escrow", pool]` | the Fender token program, authority = pool (thawed at creation in a gated pool) |
| CollateralAsset | `["collateral_asset", pool, mint]` | program |
| Recovery vault | `["recovery", pool, mint]` (not created for the stable mint) | the asset's token program, authority = pool |
| Line | `["line", pool, line_id u32 LE]` | program |
| Line collateral vault | `["collateral", line, mint]` (created by the first `post_collateral` of that mint, reused if the slot is freed and the mint comes back) | the asset's token program, authority = pool |
| LineApplication | `["application", pool, application_id u32 LE]` | program |
| PendingChange | `["change", pool, change_id u32 LE]` | program |
| RedeemRequest | `["redeem", pool, owner]` | program |
| Epoch | `["epoch", pool, epoch_id u32 LE]` (only for epochs that had shares queued) | program |
| FenderLock | `["fender_lock", pool, owner]` | program |
| Share metadata | `["metadata", metaqbxx…, share_mint]` under Token Metadata | Token Metadata |
| ProgramData (read by `initialize_pool`) | `[program_id]` under `BPFLoaderUpgradeab1e11111111111111111111111` | upgradeable loader |
| SAS attestation | `["attestation", credential, schema, subject]` under SAS `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG` | SAS |
| Token ACL MintConfig | `["MINT_CONFIG", fender_mint]` under Token ACL `TACLkU6CiCdkQN2MjoyDkVg2yAH9zkxiHDsiztQ52TP` | Token ACL |
| Token ACL flag account (transient, during a thaw) | `["FLAG_ACCOUNT", token_account]` under Token ACL | Token ACL |
| Gate thaw extra metas | `["thaw_extra_account_metas", fender_mint]` under the gate `GATEzzqxhJnsWF6vHRsgtixxSB8PaQdcqGEVTEHWiULz` | gate |
| Gate list | `["list_config", list_authority, seed (32 bytes)]` under the gate | gate |
| Gate wallet entry | `["wallet_entry", list, wallet]` under the gate | gate |

The ids come from `pool.line_count`, `pool.application_count`, `pool.change_count` and `pool.epoch_id` before the instruction that creates the account.

## Accounts

**Pool**: v1 fields (with `usdc_mint` renamed to `stable_mint`), plus:
`stable_token_program`, `senior_escrow`, `fender_escrow`, `fender_token_program` (SPL Token, or Token-2022 when gated), `credential`, `lender_schema`, `professional_schema` (SAS keys; a default schema disables that check), `cash` (booked stable in the cash vault), `recovery_value`, `pending_payouts`, `queued_shares` (Senior shares in escrow, always equal to the escrow balance), `max_conf_bps`, `stable_decimals` (6), `max_price_age`, `epoch_length`, `epoch_ends_at`, `epoch_id` (the open epoch), `fender_lockup`, `window_anchor` (init time), `window_period`, `window_length`, `application_count`, `asset_count`, `senior_escrow_bump`, `fender_escrow_bump`, `reserved [u8; 64]`.

**CollateralAsset**: `pool`, `mint`, `token_program`, `feed_id [u8;32]` (all zeros = par: 1 token = 1 stable token, adjusted for decimals, no oracle), `decimals`, `haircut_bps` (≤ 9,000), `max_share_bps`, `enabled` (a disabled asset cannot be posted but keeps its value), `recovery_vault` (the cash vault for the pool's own stable, otherwise the recovery PDA), `recovery_amount` (seized tokens not yet sold), `recovery_value` (their book, marked down but never up), `recovery_haircut_bps` (the haircut in force at seizure; when several seizures share the vault, the lowest of them, which gives the highest floor), `par_allowed` (true for the stable; set by `AllowPar` for any other par mint), `bump`, `recovery_bump`.

**Line**: v1 fields, except that `collateral` and `vault_bump` are replaced by `positions: [Position; 4]` (`mint`, `amount` in the asset's base units, `vault_bump`). Two fields are added: `collateral_value` and `valued_at`, the value and time of the last valuation, which are informational only because every check recomputes the value. A third new field, `application`, holds the LineApplication the line came from (default if opened directly). Slots are allocated in order by the borrower's first `post_collateral` of a mint, and a slot is freed (reset to default) when `withdraw_collateral` takes its amount to 0.

**LineApplication**: `pool`, `borrower`, `id`, `terms: LineTerms`, `status` (Pending, Approved, Rejected), `line`, `created_at`, `decided_at`, `bump`.

**LineTerms** (argument to `open_line` and `request_line`): `draw_wallet`, `label [u8;32]`, `limit`, `rate_bps`, `min_collateral_bps`, `call_collateral_bps`, `min_equity`, `maturity`. Valid when `limit > 0`, `rate_bps ≤ 10_000`, `call ≤ min` and `maturity > now`.

**PendingChange**: `pool`, `target` (the Line or CollateralAsset, or for the role and credential kinds the new key), `kind`, `value`, `from` (the target field's value at queue time), `from_key` (for the role and credential kinds, the key being replaced), `proposer`, `eta`, `executed`, `cancelled`, `bump`.

**Epoch**: `pool`, `id`, `requested_shares` (everything queued at processing: new requests plus rolled remainders), `filled_shares`, `payout`, `senior_value`, `senior_supply` (the epoch NAV is value / supply), `processed_at`, `bump`.

**RedeemRequest**: `pool`, `owner`, `epoch` (the first epoch not yet settled against), `shares` (still queued), `claimable` (settled but unpaid), `bump`.

**FenderLock**: `pool`, `owner`, `locked_shares`, `unlock_at`, `bump`.

**InitPoolParams**: `authority` (the Risk Council: a keypair or a Squads v4 vault, not default), `guardian`, `harbormaster`, `senior_target_bps`, `protocol_fee_bps`, `buffer_bps`, `min_fender_bps`, `max_attestation_age`, `loosen_timelock`, `cure_window`, `max_price_age`, `max_conf_bps`, `epoch_length`, `fender_lockup`, `window_period`, `window_length`, `credential`, `lender_schema`, `professional_schema` (default = no credential gating), `fender_gated` (true = Token-2022 Fender gated by Token ACL).

## Valuation accounts (remaining accounts)

`draw`, `withdraw_collateral` (while the line has debt), `crank`, and optionally `post_collateral` and `repay`, take the line's **valuation accounts** as remaining accounts. For each slot of the line, the client passes the slot's `CollateralAsset`, followed by a `PriceUpdateV2` account when that asset has a non-zero `feed_id`, **whether or not it is enabled** (a disabled asset is still valued). Slots may come in any order, and each slot must appear at most once. Every slot holding collateral must appear (`ValuationIncomplete` otherwise). Empty slots may be included or left out.

- The list describes the line **after** the instruction's own change. For a `post_collateral` of a mint the line does not hold yet, include that mint's asset (and price), because it takes the first free slot.
- With no remaining accounts and no collateral, the value is 0. With no remaining accounts and collateral held:
  - `draw` and `withdraw_collateral` fail with `ValuationIncomplete`.
  - `crank` runs only the stale-attestation freeze, so a dead oracle never blocks it.
  - `post_collateral` and `repay` skip the cure and loss rebooking, except that a delinquent line's booked loss is still cut to its remaining debt.
- Devnet SOL/USD: feed id `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`, sponsored feed account `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`. On 29 Nov 2026 it was owned by the receiver, Full verification, and published about 15 s before it was read. If the sponsored feed is older than `max_price_age`, post a fresh update through the Pyth receiver in the same transaction and pass that account instead.
- Known limit: any fresh, fully verified update for the feed is accepted. Within the `max_price_age` window, a cranker can choose which update to pass, and that includes the price used by `mark_recovery`. Keep the window short (devnet 120 s).
- Known limit: an oracle-priced asset needs a live Pyth feed for as long as any line or recovery vault holds it, even after it is disabled. If Pyth stops publishing the feed, those lines cannot be valued and the seized tokens cannot be marked or sold.

## Instructions

Signer and checks, in addition to the v1 behaviour that is unchanged. "Guarded" means the durable-nonce guard applies (`DurableNonceForbidden` if instruction 0 is `AdvanceNonceAccount`). Guarded instructions take `instructions` = `Sysvar1nstructions1111111111111111111111111`, which is fixed in the IDL.

### Pool and lenders

| Instruction | Signer | Notes |
|---|---|---|
| `initialize_pool(params)` | deployer (the program's upgrade authority, pays all rent), guarded | `program_data` is the program's ProgramData PDA. Its address, owner (upgradeable loader), layout and upgrade authority must match the signer (`Unauthorized`), so a forged ProgramData, a different signer or an immutable program all fail. The pool's `authority` is `params.authority`, not the signer. Creates the Pool, cash vault, both share mints and both escrows. The stable mint must have 6 decimals and be owned by `stable_token_program` (`WrongMint`), and it is screened (`UnsupportedMint`). `fender_token_program` must be Token-2022 when `fender_gated` and SPL Token otherwise (`InvalidParams`). A gated Fender mint is 171 bytes (DefaultAccountState = Frozen), and the Fender escrow is thawed right after it is created. Params: the v1 ones plus `max_price_age > 0`, `max_conf_bps ≤ 10_000`, `epoch_length > 0`, `fender_lockup ≥ 0`, and `window_period ≥ 0` with `0 < window_length ≤ window_period` when the period is non-zero. `buffer_bps < 10_000`. The first epoch ends at `now + epoch_length`. |
| `deposit(tranche, amount, min_shares)` | lender | Same as v1, plus: (1) credentials: when the pool sets a schema for the tranche (`lender_schema` for Senior, `professional_schema` for Fender), `attestation` must be the lender's SAS attestation (see "Credentials"); otherwise pass `null`. (2) Shares are priced from `pool.cash`, never the vault balance. (3) `shares ≥ min_shares` (`SlippageExceeded`; pass 0 to skip). (4) `share_token_program` is SPL Token for Senior and `pool.fender_token_program` for Fender (`WrongMint`). (5) In a gated pool a Fender deposit outside a lockup fails with `ShareAccountFrozen` until the lender's Fender ATA is thawed through Token ACL. If the pool has a lockup, Fender shares are minted into `fender_escrow`, and `fender_lock` is created or updated: `locked_shares += shares` and `unlock_at = now + fender_lockup` for **all** locked shares. Otherwise shares go to the lender's ATA (created idempotently under the share token program). Pass `fender_escrow` and the `fender_lock` PDA on every deposit, Senior included. When the tranche has no shares outstanding, `shares = amount + tranche value` (NAV restarts at 1.0). |
| `unlock_fender()` | owner | After `unlock_at`: moves the locked shares to the owner's Fender ATA (created if needed, under `pool.fender_token_program`) and closes the lock to the owner. Before then: `FenderLocked`. In a gated pool the ATA must be thawed first (`ShareAccountFrozen`). |
| `redeem(tranche, shares, min_payout)` | lender | Fender only (tranche 0 → `UseRedemptionQueue`). `fender_token_program` = `pool.fender_token_program`. Fails with `RedemptionWindowClosed` unless `window_period == 0` or `(now − window_anchor) mod window_period < window_length`. `payout ≥ min_payout` (`SlippageExceeded`). The v1 checks follow: `InsufficientLiquidity` and `BelowCashBuffer` on free cash, then `SubordinationBreached` while Senior supply > 0. Then `SeniorQueueFirst`: the payout plus the queued Senior shares at today's NAV must fit in the liquidity above the buffer. No credential is checked. |
| `request_redeem(shares)` | owner | Escrows Senior shares into the open epoch and creates the `RedeemRequest` on first use. If the request still holds shares from an earlier epoch, it fails with `SettleRequestFirst`; call `claim_redeem` first (it can go in the same transaction). |
| `cancel_redeem(shares)` | owner | Takes queued shares back out. Only allowed when the request is settled up to the open epoch (`SettleRequestFirst`). |
| `process_epoch()` | anyone (pays the Epoch rent) | After `epoch_ends_at` (else `EpochNotEnded`), fills from liquidity above the buffer at this epoch's NAV. Liquidity is `(free × 10_000 − buffer_bps × pool_value) / (10_000 − buffer_bps)`, or all free cash when nothing is lent out. `filled = min(queued, liquidity × senior_supply / senior_value)` and `payout = filled × senior_value / senior_supply`. Filled shares are burned, `senior_claim` is cut pro rata, and the payout is added to `pending_payouts` (it stays in the cash vault). The Epoch account is written only if shares were queued. Then `epoch_id += 1` and `epoch_ends_at = now + epoch_length`. When the epoch is empty, the epoch PDA is passed but left untouched. The cash vault is no longer an account of this instruction. |
| `claim_redeem(min_payout)` | owner | Settles the request against processed epochs and pays `claimable` from the cash vault; `claimable ≥ min_payout` (`SlippageExceeded`). `epoch` (optional) is the Epoch for `request.epoch`, and remaining accounts continue with the following ids, in order (`InvalidEpoch` otherwise). Per epoch, `filled = shares × filled_shares / requested_shares` (floored) is paid `filled × payout / filled_shares`, and `shares × (requested − filled) / requested` rolls on. A long backlog can be settled over several calls. The request account closes to the owner when nothing is left. Nothing settled, nothing to pay and shares still queued → `NothingToClaim`. Rounding leaves at most a few base units of shares (in escrow) and of stable (in `pending_payouts`) per epoch. |
| `gate_fender()` | authority (pays Token ACL and gate rent), guarded | Gated pools only (`InvalidState` for a classic Fender). Remaining accounts: 1 to 5 gate `ListConfig` accounts (`InvalidParams` otherwise). See "Gated Fender". |

### Line lifecycle

| Instruction | Signer | Notes |
|---|---|---|
| `request_line(terms)` | borrower (pays rent) | Creates a Pending `LineApplication` with validated terms (`InvalidParams`). |
| `approve_line()` | authority (pays rent), guarded | Pending only (`ApplicationNotPending`). Opens the line on the application's exact terms, re-validated (an application whose maturity has passed fails `InvalidParams`). State Approved and `activates_at = now + loosen_timelock`, the same as `open_line`. Records `application.line`. |
| `reject_line()` | authority, guarded | Pending → Rejected. The account is kept as a record. |
| `open_line(borrower, terms)` | authority (pays rent), guarded | As v1, except that the arguments are now `(borrower, LineTerms)` and no vault is created. |
| `activate_line()` | anyone | Same as v1. |
| `close_line()` | borrower or authority | Any state other than Closed → Closed, once debt, booked loss and every position are zero (`LineNotEmpty`). This covers an Approved line that was never used, a repaid line, and a Defaulted line whose leftovers were withdrawn. |

### Collateral

| Instruction | Signer | Notes |
|---|---|---|
| `add_collateral_asset(feed_id, haircut_bps, max_share_bps)` | authority (pays rent), guarded | `haircut_bps ≤ 9,000` and `0 < max_share_bps ≤ 10_000`. The pool's stable must use `feed_id = 0` (par); it is created enabled with `par_allowed`, so it is usable at once. **Every other asset is created disabled** and becomes postable only through a timelocked `EnableAsset`. A par mint other than the stable also needs a timelocked `AllowPar` first (`ParNotAllowed` when `EnableAsset` is queued or executed without it). `token_program` must own the mint, and the mint is screened. Creates the recovery vault, except for the stable mint, whose seizures go to cash. Listing an oracle asset therefore takes one timelock, and a second par stable two. |
| `tighten_asset(action, value)` | authority or Harbormaster, guarded | Immediate and tighten-only: action 0 raises the haircut to `value` (> current, ≤ 9,000, `InvalidParams` above), 1 lowers the max share to `value` (< current), 2 disables the asset (no new posts; positions keep their value). Loosening returns `CannotLoosen` and goes through `queue_change`. |
| `post_collateral(amount)` | payer (anyone for a mint the line holds; **only the borrower** for a new mint, `Unauthorized` otherwise; pays the vault rent the first time) | The asset must be enabled (`AssetDisabled`) and the line not Defaulted or Closed. A new mint takes the first free slot (`TooManyPositions` when all 4 are used). The vault is created if it does not exist yet. With valuation accounts, the post cures a Called line at or above the minimum ratio and shrinks a delinquent line's booked loss. |
| `withdraw_collateral(amount)` | borrower | Active lines, or Defaulted lines for leftovers. While the line has debt, valuation accounts are required, and the value **after** the withdrawal must meet the minimum ratio and the Fender cover. With no debt, no valuation is needed (or read). A slot emptied by the withdrawal is freed. The cash vault is no longer an account of this instruction. |

### Credit and risk

| Instruction | Signer | Notes |
|---|---|---|
| `draw(amount)` | borrower | The v1 checks in the same order. Check 5 (collateral) and check 8 (Fender cover) use the valuation. Check 9 uses free cash, which excludes pending payouts. `destination` must be a stable-mint account owned by `draw_wallet` (`InvalidDrawDestination`). |
| `repay(amount)` | anyone | Same as v1. Valuation is optional (see above). |
| `post_attestation`, `tighten`, `council_restore`, `set_paused`, `withdraw_fees` | as v1 | Unchanged apart from token-interface accounts: `withdraw_fees` takes `stable_mint` and `stable_token_program`. The memo check and nonce guard are as in v1.1. |
| `set_share_metadata(tranche, name, symbol, uri)` | authority (pays rent), guarded | Creates the share mint's metadata with Token Metadata `Create` (V1, token standard Fungible), which works for both token programs; the legacy `CreateMetadataAccountV3` refuses Token-2022 mints. An existing metadata account is updated with `UpdateMetadataAccountV2` (name, symbol and URI). The pool PDA signs as mint authority and the pool authority is the update authority. |
| `crank()` | anyone | (1) stale-attestation freeze; (2) Called and back at or above the **minimum** ratio → cured, which means a price recovery cures a call without any action by the borrower; (3) Active or Frozen below the call ratio → Called; (4) Called past the deadline → Delinquent; (5) Delinquent → booked loss set to `debt − value`, up or down, on every valued crank. Steps 2–5 need valuation accounts. |
| `declare_default()` | authority, guarded | Delinquent → Defaulted. Collateral is seized in **slot order** until the booked value covers the debt. Stable (the pool's own mint) moves to the cash vault at face value. Any other asset, enabled or disabled, is valued from its oracle (or par) at its current haircut and moves to its recovery vault at that value; if the value exceeds what is still owed, only `ceil(amount × owed / value)` is seized. The asset's `recovery_haircut_bps` records the haircut used (the lowest one if the vault already holds seized tokens). Anything left over stays in the line's vaults for the borrower. Principal and interest are written off and the booked loss is released, as in v1. Remaining accounts: one group per slot holding collateral, in slot order: `asset (w), price (if feed_id ≠ 0, enabled or not), mint, line vault (w), asset.recovery_vault (w), token program`. |
| `mark_recovery()` | anyone | Marks an asset's seized tokens down: `recovery_value = min(recovery_value, value of recovery_amount at the current price and recovery_haircut_bps)`, and `pool.recovery_value` drops by the same amount (`RecoveryMarked`). Never marks up. Remaining accounts: the asset's `PriceUpdateV2` when `feed_id ≠ 0`. Keepers should run it after a price fall, before deposits or redemptions price off a stale book. |
| `record_recovery(amount, proceeds)` | authority, guarded | Sale of `amount` seized tokens (`InsufficientRecovery` if more than held). It first marks the asset down as `mark_recovery` does. `proceeds` stable moves from `source`, an authority-signed account, into the cash vault, and the tokens move to `destination`. The booked value released is pro rata, or all of it on the last sale. Proceeds must be at least `max(released, value of the sold tokens at the current price and recovery_haircut_bps)` (`ProceedsBelowFloor`), so a tightening after seizure cannot lower the floor and the floor is never 0. Pass the price account as the first remaining account when `feed_id ≠ 0`. Pool value moves by `proceeds − released`. The pool's own stable never needs this (its recovery amount is always 0). |

### Governance

| Instruction | Signer | Notes |
|---|---|---|
| `queue_change(kind, value)` | authority (pays rent), guarded | `target` is a Line for kinds 0–6, a CollateralAsset for kinds 7–10, and the new key for kinds 11–16 (`WrongChangeTarget` when a Line or asset kind gets the wrong account). `eta = now + loosen_timelock`. The current value of the field is stored in `from` (or `from_key`). The validation table is below. |
| `execute_change()` | anyone | After `eta` (`TimelockNotElapsed`). Fails if the change was executed (`ChangeAlreadyExecuted`) or cancelled (`ChangeCancelled`). `target` must be writable: `change.target` for kinds 0–10, and the **Pool itself** for kinds 11–16 (`WrongChangeTarget` otherwise). Fails with `ChangeStale` if the field no longer equals `from`/`from_key`. The queue-time checks run again for asset kinds, and SetMinCollateral and SetCallCollateral re-check `call ≤ min` against the line's current values. |
| `cancel_change()` | authority, guarded | Marks the change cancelled and emits `ChangeExecuted { executed: false }`. |

`ChangeKind` encoding (Borsh enum index):

| # | Kind | Target (queue / execute) | Queue-time check | Effect |
|---|---|---|---|---|
| 0 | RaiseLimit | Line | `value > limit` | `limit = value` |
| 1 | RestoreFactor | Line | `2_000 ≤ value ≤ 10_000` | `avail_factor_bps = value` |
| 2 | SetMinCollateral | Line | `call ≤ value ≤ u16::MAX` | covenant |
| 3 | SetCallCollateral | Line | `value ≤ min` | covenant |
| 4 | SetMinEquity | Line | any | covenant |
| 5 | SetMaturity | Line | `value > now` (unix seconds) | covenant |
| 6 | SetRate | Line | `value ≤ 10_000` | borrower APR |
| 7 | LowerHaircut | Asset | `value < haircut` | loosening |
| 8 | RaiseMaxShare | Asset | `max_share < value ≤ 10_000` | loosening |
| 9 | EnableAsset | Asset | asset disabled, and `par_allowed` if par-priced | lists or re-enables the asset (`value` ignored) |
| 10 | AllowPar | Asset | par-priced (`feed_id = 0`) and not yet allowed | `par_allowed = true` (`value` ignored) |
| 11 | TransferAuthority | new key / Pool | new key ≠ current, ≠ default, ≠ pool | `pool.authority = target` |
| 12 | SetGuardian | new key / Pool | new key ≠ current, ≠ pool (default = no guardian) | `pool.guardian = target` |
| 13 | SetHarbormaster | new key / Pool | as SetGuardian | `pool.harbormaster = target` |
| 14 | SetCredential | new key / Pool | as SetGuardian (default = gating off) | `pool.credential = target` |
| 15 | SetLenderSchema | new key / Pool | as SetGuardian (default = no Senior check) | `pool.lender_schema = target` |
| 16 | SetProfessionalSchema | new key / Pool | as SetGuardian (default = no Fender check) | `pool.professional_schema = target` |

Every covenant edit, every loosening, every listing and every role or credential change is timelocked, whichever way it moves. Tightening a line is still done with `tighten`, and tightening an asset with `tighten_asset`. Two queued changes to the same field cannot both execute: the first one moves the field and the second fails with `ChangeStale`. Changes queued by an old authority stay executable after a `TransferAuthority`; the new authority can cancel them.

### Argument encodings

- `tranche`: 0 = Senior, 1 = Fender. `tighten`: 0 freeze, 1 cut factor, 2 margin call. `tighten_asset`: 0 raise haircut, 1 lower max share, 2 disable.
- `feed_id`: the 32-byte Pyth feed id, all zeros for par.
- `min_shares` and `min_payout`: 0 disables the check.
- Every division rounds down unless the text above says otherwise (default seizure rounds up). The accrual rules are the same as v1.

## Governance: the Risk Council on Squads

- `pool.authority` can be a Squads v4 vault (`SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf`). Every authority instruction only needs `authority` to sign, which the vault does in its `vault_transaction_execute` CPI. Create a pool with the vault as `params.authority`, or move an existing pool with `TransferAuthority`: the current council queues it, and after the timelock anyone executes it (`target` = the Pool).
- **The authority must hold SOL**, because it is the payer for `open_line`, `approve_line`, `queue_change`, `add_collateral_asset`, `set_share_metadata` and `gate_fender`. For `record_recovery` it also needs a stable account (the `source` of the proceeds), and `withdraw_fees` pays into an account it owns. Fund the vault PDA (not the multisig account) before proposing these.
- The durable-nonce guard looks at the outer transaction's instruction 0, so Squads executions are fine unless the executor uses a durable nonce.
- **The Harbormaster stays a plain keypair**: `post_attestation` needs its report memo as a top-level instruction of the same transaction, which a vault execution cannot provide. Rotate it with `SetHarbormaster`. The guardian can be either.
- `initialize_pool` is signed by the program's upgrade authority, not the council.

## Credentials (Solana Attestation Service)

- A pool stores one SAS `credential` (the issuer account) and two schema accounts: `lender_schema` ("verified lender", required for Senior deposits) and `professional_schema` ("professional investor", required for Fender deposits). A default key turns that check off. All three are set at `initialize_pool` and changed through the timelock (`SetCredential`, `SetLenderSchema`, `SetProfessionalSchema`). Because the attestation PDA includes the credential, rotating the credential means rotating both schemas too.
- On deposit the program parses the attestation by hand, following `program/src/state/attestation.rs` in solana-foundation/solana-attestation-service (checked at commit `70491fe`, 23 Nov 2026): `[0]` discriminator 2, `[1..33]` nonce, `[33..65]` credential, `[65..97]` schema, `[97..101]` data length, data, `signer [32]`, `expiry i64`, `token_account [32]`. It requires owner = SAS, address = `["attestation", pool.credential, schema, lender]`, discriminator 2, nonce = the depositor, matching credential and schema, and `expiry == 0 || now < expiry` (`InvalidCredential`, `CredentialExpired`). A revoked attestation (SAS `CloseAttestation` deletes the account) fails the owner check.
- Client: pass `attestation` = that PDA on `deposit`, or `null` when the tranche needs none. The subject is the depositing wallet itself, so the SAS `nonce` must be the lender's wallet address.
- Credentials gate deposits only. Redemptions, claims and Senior transfers check nothing, so Senior stays freely transferable and a holder whose credential lapses can always exit.
- Devnet demo issuer: create a credential under our own issuer key with a name that says it is a demo, for example "Bollard demo issuer (not KYC)" (SAS credential names are PDA seeds, so at most 32 bytes), and two schemas with a one-`Bool` layout. The test helper `Env::demo_issuer` in `tests/common/ext.rs` shows the exact SAS instructions (`CreateCredential` 0, `CreateSchema` 1, `CreateAttestation` 6, `CloseAttestation` 7).
- Not checked: whether the schema is paused (SAS only stops new attestations under a paused schema).

## Gated Fender (Token ACL)

A pool created with `fender_gated = true` has a Token-2022 Fender mint with DefaultAccountState = Frozen, so every new Fender account starts frozen and only wallets that a gate approves can be thawed. Senior is unaffected (classic SPL, freely transferable).

1. `initialize_pool` creates the mint with the pool PDA as freeze authority and thaws the pool's Fender escrow at once.
2. Someone (the council or a KYC operator) creates an Allow-mode list in the reference gate (`CreateList` 1, mode 0) and adds wallets (`AddWallet` 2). The list's own authority manages it directly in the gate program; Bollard does not hold it.
3. The council calls `gate_fender` with 1 to 5 lists as remaining accounts. On the first call (MintConfig not yet owned by Token ACL) it runs Token ACL `CreateConfig` (0) with the gate as gating program, which records the pool PDA as the config's freeze authority and moves the mint's freeze authority to the MintConfig PDA, then `TogglePermissionlessInstructions` (8) with freeze off and thaw on. Every call then runs the gate's `SetupExtraMetas` (4), so the thaw checks exactly the lists passed (a wallet must be on all of them). Calling it again replaces the lists.
4. Before a wallet's first Fender deposit (or its `unlock_fender`, or receiving a transfer), the client creates the wallet's Token-2022 Fender ATA and thaws it with Token ACL `ThawPermissionlessIdempotent` (9). Accounts: `authority` (signer, writable; pays the transient flag account), `mint` (Fender), `token_account` (w), flag account `["FLAG_ACCOUNT", token_account]` (w), `token_account_owner`, MintConfig, Token-2022, System, the gate program, then the gate's extras: the thaw extra-metas PDA, and for each configured list the list followed by `["wallet_entry", list, owner]`. Measured at about 46,000 CU for one list.
5. Deposits into a frozen Fender ATA fail with `ShareAccountFrozen`, before the token program's own error. Locked deposits mint into the thawed escrow, so they need no thaw until `unlock_fender`.

Checked against token-acl `c6941ce` and the gate (`GATEzzqx…`) at `86ee7ba`, both 27 Oct 2026, and run in LiteSVM against the devnet binaries. Limits:

- Permissionless freeze stays off. Removing a wallet from the list stops new thaws but does not freeze an account that is already thawed. The pool PDA, as config authority, could freeze through Token ACL `Freeze` (5), but no Bollard instruction does so yet.
- The pool PDA remains the MintConfig authority, and no Bollard instruction calls Token ACL `SetAuthority`, `SetGatingProgram` or `DeleteConfig`, so the gate cannot be swapped out without a program upgrade.
- Anyone can thaw an allowlisted wallet's account (the thaw is permissionless by design); the gate decides who qualifies.

## Accounts the client must pass explicitly

The IDL has seeds for: `pool`, the vaults, mints and escrows in `initialize_pool`, `asset` and `recovery_vault` in `add_collateral_asset`, `collateral_vault` in `post_collateral` and `withdraw_collateral`, `fender_lock` in `deposit` and `unlock_fender`, `request` in `request_redeem`, `cancel_redeem` and `claim_redeem`, `epoch` in `process_epoch`, `metadata` in `set_share_metadata`, and the created `line`, `application` and `change` PDAs. The client must pass these accounts itself:

- **Checked against the pool, no IDL seeds:** `stable_mint`, `cash_vault`, `senior_mint`, `fender_mint`, `senior_escrow` and `fender_escrow`, and `deposit`'s `share_mint`, all read from the Pool account.
- **Program data:** `initialize_pool`'s `program_data` is the PDA with seeds `[program_id]` (the 32 bytes of `ARYXsv8s…`) under the upgradeable loader, and `deployer` is the program's upgrade authority.
- **Token programs:** `stable_token_program` is `pool.stable_token_program`. The collateral `token_program` is `asset.token_program`. Senior's `token_program` is always classic SPL Token and is fixed in the IDL. Fender's is `pool.fender_token_program`: `deposit`'s `share_token_program` (Fender deposits; SPL Token for Senior), `redeem`'s `fender_token_program`, `unlock_fender`'s `token_program`, and `initialize_pool`'s `fender_token_program` (Token-2022 when `fender_gated`).
- **User token accounts:** `lender_stable`, `owner_stable`, `source` and `destination` are the user's accounts of the right mint. `lender_shares` and `owner_shares` are ATAs under the share mint's token program. `draw`'s `destination` must be owned by `draw_wallet`, and `withdraw_fees`'s `destination` by the authority.
- **Credentials:** `deposit`'s `attestation` (optional, `null` in Anchor TS when the tranche needs none).
- **Token ACL:** `gate_fender`'s `mint_config` and `extra_metas` PDAs (Token ACL and the gate verify them), and the list accounts as remaining accounts.
- **Changes:** `queue_change`'s `target` is the Line, the CollateralAsset or the new key; `execute_change`'s `target` (writable) is the Line or CollateralAsset, or the Pool for kinds 11–16. `claim_redeem`'s `epoch` is optional.
- **Remaining accounts:** valuation accounts, `declare_default` groups, `claim_redeem`'s later epochs, the price account of `mark_recovery` and `record_recovery`, and `gate_fender`'s lists, all as described above.

## Errors

| Code | Name | Code | Name |
|---|---|---|---|
| 6000 | Unauthorized | 6029 | UseRedemptionQueue |
| 6001 | InvalidState | 6030 | RedemptionWindowClosed |
| 6002 | InvalidParams | 6031 | FenderLocked |
| 6003 | ZeroAmount | 6032 | SeniorQueueFirst |
| 6004 | MathOverflow | 6033 | EpochNotEnded |
| 6005 | InvalidTranche | 6034 | SettleRequestFirst |
| 6006 | WrongMint | 6035 | NothingToClaim |
| 6007 | DurableNonceForbidden | 6036 | InvalidEpoch |
| 6008 | DepositsPaused | 6037 | UnsupportedMint |
| 6009 | SubordinationBreached | 6038 | AssetDisabled |
| 6010 | TrancheWipedOut | 6039 | TooManyPositions |
| 6011 | InsufficientLiquidity | 6040 | ValuationIncomplete |
| 6012 | LineNotActive (draw check 1) | 6041 | InvalidPriceAccount |
| 6013 | LineMatured (2) | 6042 | WrongPriceFeed |
| 6014 | DrawsPaused (3) | 6043 | StalePrice |
| 6015 | ExceedsAvailableLimit (4) | 6044 | PriceConfidenceTooWide |
| 6016 | InsufficientCollateral (5) | 6045 | ApplicationNotPending |
| 6017 | StaleAttestation (6) | 6046 | LineNotEmpty |
| 6018 | EquityCovenantBreached (7) | 6047 | InsufficientRecovery |
| 6019 | ExceedsFenderCover (8) | 6048 | ProceedsBelowFloor |
| 6020 | BelowCashBuffer (9) | 6049 | ChangeCancelled |
| 6021 | InvalidDrawDestination | 6050 | WrongChangeTarget |
| 6022 | TimelockNotElapsed | 6051 | ChangeStale |
| 6023 | CannotLoosen | 6052 | SlippageExceeded |
| 6024 | FactorBelowFloor | 6053 | InvalidCredential |
| 6025 | ChangeAlreadyExecuted | 6054 | CredentialExpired |
| 6026 | InsufficientFees | 6055 | ShareAccountFrozen |
| 6027 | InvalidSysvar | 6056 | ParNotAllowed |
| 6028 | ReportMemoMissing | | |

New errors are only ever appended.

## Events

The v1 events are kept, with these changes:

- `PoolInitialized` gains `stable_token_program` and `fender_token_program`.
- `Deposited` gains `unlock_at`.
- `CollateralPosted` and `CollateralWithdrawn` gain `mint` and `position`.
- `LineDefaulted.collateral_seized` is now the total booked value.
- `ChangeQueued` and `ChangeExecuted` carry `target` (for the role and credential kinds, the new key), and `ChangeExecuted` gains `executed`.

New events: `FenderUnlocked`, `RedeemRequested` (`shares` is an i64, negative for a cancel), `EpochProcessed`, `RedeemClaimed`, `LineRequested`, `LineDecided`, `CollateralAssetSet` (emitted on add and on every asset change), `CollateralSeized`, `RecoveryRecorded`, `RecoveryMarked` (`asset`, the asset's and the pool's recovery value after the mark) and `FenderGated` (`mint`, number of `lists`).

## Measured compute

From the LiteSVM tests (default 200,000 CU budget): `initialize_pool` with a gated Fender about 108,000; `deposit` with a SAS credential about 60,000; `deposit` into a gated Fender about 42,000; `gate_fender` (first call) about 44,000; `queue_change` about 25,000; `execute_change` (TransferAuthority) about 14,000. The client's Token ACL thaw is about 46,000.

## Suggested devnet demo parameters

| Parameter | Value |
|---|---|
| `max_attestation_age` | 3,600 |
| `loosen_timelock` | 120 |
| `cure_window` | 600 |
| `max_price_age` | 120 |
| `max_conf_bps` | 200 |
| `epoch_length` | 600 (10 minutes) |
| `fender_lockup` | 900 |
| `window_period` | 3,600 |
| `window_length` | 900 |

The SOL asset could use a 2,000 bps haircut and a 7,000–10,000 bps max share. Every value is in seconds except the bps fields. With `loosen_timelock = 120`, listing SOL after `add_collateral_asset` takes one 2-minute `EnableAsset` wait, and listing a second par stable takes two (`AllowPar`, then `EnableAsset`).

## Known limits and residual risks

- **Haircut raised just before a default.** The council or Harbormaster can raise a haircut to 90% at once. A line pushed into a call that way still has `cure_window` to cure, but if it reaches default under that haircut, more of the borrower's collateral is seized (booked at 10% of market) and the sale floor is 10% of market. Lenders are not hurt (proceeds are at least the book), but the borrower's surplus is exposed. The haircut change is public (`CollateralAssetSet`).
- **Pooled seizure haircut.** `recovery_haircut_bps` is kept per asset, not per seizure: when the vault already holds seized tokens, a new seizure keeps the lowest haircut, which gives the highest sale floor and the gentlest mark.
- **Chosen in-window price** for valuations, marks and sales (see "Valuation accounts").
- **Credentials** gate deposits only, and paused SAS schemas are not checked.
- **Gated Fender** has no freeze path yet for a wallet removed from the list (see "Gated Fender").
