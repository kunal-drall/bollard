# Bollard v2 program notes

Program `bollard_v2`, Anchor 1.0.2, source in `programs/bollard_v2`. These notes are for client code (SDK, app, keeper, seed scripts). Where v2 differs from `SPEC.md` and `docs/dev/program-notes.md`, these notes take precedence for v2 pools. v1 (`CSTyG7…1vvi`) is untouched.

- **Program ID:** `ARYXsv8s5kXTSdjxUYBaB1RPHDNwhmbR6AAiUbrVcmv1`. The keypair is `target/deploy/bollard_v2-keypair.json` and is never committed. Both `[programs.localnet]` and `[programs.devnet]` in `Anchor.toml` list it. It has not been deployed yet.
- **IDL:** `packages/sdk/src/idl/bollard_v2.json` and the `BollardV2` type in `packages/sdk/src/idl/bollard_v2.ts`, copied from `target/`.
- **Build:** run `source tools/env.sh && NO_DNA=1 anchor build -p bollard_v2 --ignore-keys` from the repo root. Without `--ignore-keys`, `-p` looks for the keypair under `programs/bollard_v2/target/deploy/`, writes a new stray keypair there, and then fails with a mismatch. Delete `programs/bollard_v2/target` if that happens. The build writes `target/deploy/bollard_v2.so`, `target/idl/bollard_v2.json` and `target/types/bollard_v2.ts`. A full `anchor build` would also rebuild v1.
- **Tests:** `cargo test -p bollard_v2` (LiteSVM, loads `target/deploy/bollard_v2.so`). The Token Metadata fixture is shared with v1 (`programs/bollard/tests/fixtures/mpl_token_metadata.so`).
- **Binary:** 586,544 bytes with `opt-level = "z"` and fat LTO (v1 is 358,024). At about 6,960 lamports per byte, the program-data rent is about 4.1 SOL, and a deploy needs about the same again for the buffer until it is closed. Deploy with `--max-len` equal to the file size unless headroom for upgrades is wanted.

## What changed from v1

1. **Any stablecoin, either token program.** A pool is keyed by its stable mint (`["pool", stable_mint]`), which may be classic SPL Token or Token-2022. Every stable and collateral transfer is `transfer_checked` through `anchor_spl::token_interface`. The pool stores `stable_token_program` and `stable_decimals` (always 6). Share mints and share escrows stay classic SPL Token with 6 decimals.
2. **Token-2022 mints are screened** at `initialize_pool` and `add_collateral_asset` (`UnsupportedMint`). The program rejects TransferFeeConfig, ConfidentialTransferFeeConfig, NonTransferable, a TransferHook with a program set, and DefaultAccountState = Frozen. It accepts everything else, including PermanentDelegate, Pausable, MetadataPointer, TokenMetadata, MintCloseAuthority and a TransferHook with no program. Vaults are sized with the token program's `GetAccountDataSize`, so Token-2022 mints that need account extensions work. The issuer's powers (freeze, pause, permanent delegate) are a trust assumption, the same as USDC's freeze authority.
3. **Multi-asset collateral.** Each pool has a registry of `CollateralAsset`s. A line holds up to 4 positions, one vault per asset. Every check that used "collateral" in v1 (draw check 5 and check 8, withdraw, crank, cure, booked loss) now uses the line's **collateral value**: the sum over assets of `oracle value × (10_000 − haircut_bps) / 10_000`, with each asset capped at `max_share_bps` of the uncapped total. The pool's stable is just a par-priced asset. Register it with `add_collateral_asset(feed_id = 0…0, haircut 0, max share 10_000)` right after `initialize_pool`, because nothing registers it automatically.
4. **Pyth prices.** Non-par assets are priced from a `PriceUpdateV2` account owned by the Pyth receiver (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), parsed by hand. The program checks that the discriminator is `[34,241,35,99,157,126,244,205]` and that verification is `Full`. The feed id must equal the asset's `feed_id`, the price must be > 0, `now − publish_time ≤ pool.max_price_age`, and `conf × 10_000 ≤ price × pool.max_conf_bps`. Any write authority is accepted, whether the sponsored push feed or an update anyone posted.
5. **Default and recovery.** `declare_default` seizes collateral into a per-asset recovery vault and books it at haircut value in `pool.recovery_value`. `record_recovery` turns it back into cash. See the instruction notes below.
6. **Senior redeems by epoch.** `redeem(0, …)` fails with `UseRedemptionQueue`. Senior uses `request_redeem` → `process_epoch` → `claim_redeem`. Fender still uses instant `redeem(1, …)`, now with a lockup, windows and a Senior-queue check.
7. **Line lifecycle.** Borrower applications (`request_line`, `approve_line`, `reject_line`), `close_line`, and covenant edits as timelocked changes.
8. **Pool value** is now `cash − fees_owed − pending_payouts + total_principal_out + interest_receivable + recovery_value − expected_loss` (saturating at 0), where `pending_payouts` is cash already set aside for filled Senior redemptions. Free cash is `cash − fees_owed − pending_payouts`. Every buffer and liquidity check uses free cash. The SDK's `poolMath` must add these two terms.
9. **Errors 6000–6028 keep their v1 codes and meanings.** v2 appends 6029–6050. `WrongMint`'s message now reads "Wrong mint or token account".

## PDAs

| Account | Seeds (program `bollard_v2` unless noted) | Owner |
|---|---|---|
| Pool | `["pool", stable_mint]` | program |
| Cash vault | `["cash", pool]` | stable token program, authority = pool |
| Senior mint / Fender mint | `["senior", pool]` / `["fender", pool]` | SPL Token, mint authority = pool, no freeze authority |
| Senior escrow (queued Senior) | `["senior_escrow", pool]` | SPL Token, authority = pool |
| Fender escrow (locked Fender) | `["fender_escrow", pool]` | SPL Token, authority = pool |
| CollateralAsset | `["collateral_asset", pool, mint]` | program |
| Recovery vault | `["recovery", pool, mint]` (not created for the stable mint) | the asset's token program, authority = pool |
| Line | `["line", pool, line_id u32 LE]` | program |
| Line collateral vault | `["collateral", line, mint]` (created by the first `post_collateral` of that mint) | the asset's token program, authority = pool |
| LineApplication | `["application", pool, application_id u32 LE]` | program |
| PendingChange | `["change", pool, change_id u32 LE]` | program |
| RedeemRequest | `["redeem", pool, owner]` | program |
| Epoch | `["epoch", pool, epoch_id u32 LE]` (only for epochs that had shares queued) | program |
| FenderLock | `["fender_lock", pool, owner]` | program |
| Share metadata | `["metadata", metaqbxx…, share_mint]` under Token Metadata | Token Metadata |

The ids come from `pool.line_count`, `pool.application_count`, `pool.change_count` and `pool.epoch_id` before the instruction that creates the account.

## Accounts

**Pool**: v1 fields (with `usdc_mint` renamed to `stable_mint`), plus:
`stable_token_program`, `senior_escrow`, `fender_escrow`, `recovery_value`, `pending_payouts`, `queued_shares` (Senior shares in escrow, always equal to the escrow balance), `max_conf_bps`, `stable_decimals` (6), `max_price_age`, `epoch_length`, `epoch_ends_at`, `epoch_id` (the open epoch), `fender_lockup`, `window_anchor` (init time), `window_period`, `window_length`, `application_count`, `asset_count`, `senior_escrow_bump`, `fender_escrow_bump`, `reserved [u8; 64]`.

**CollateralAsset**: `pool`, `mint`, `token_program`, `feed_id [u8;32]` (all zeros = par: 1 token = 1 stable token, adjusted for decimals, no oracle), `decimals`, `haircut_bps`, `max_share_bps`, `enabled` (a disabled asset cannot be posted and counts as zero), `recovery_vault` (the cash vault for the pool's own stable, otherwise the recovery PDA), `recovery_amount` (seized tokens not yet sold), `recovery_value` (what they were booked at), `bump`, `recovery_bump`.

**Line**: v1 fields, except that `collateral` and `vault_bump` are replaced by `positions: [Position; 4]` (`mint`, `amount` in the asset's base units, `vault_bump`). Two fields are added: `collateral_value` and `valued_at`, the value and time of the last valuation, which are informational only because every check recomputes the value. A third new field, `application`, holds the LineApplication the line came from (default if opened directly). Slots are allocated in order by the first `post_collateral` of a mint and are never freed.

**LineApplication**: `pool`, `borrower`, `id`, `terms: LineTerms`, `status` (Pending, Approved, Rejected), `line`, `created_at`, `decided_at`, `bump`.

**LineTerms** (argument to `open_line` and `request_line`): `draw_wallet`, `label [u8;32]`, `limit`, `rate_bps`, `min_collateral_bps`, `call_collateral_bps`, `min_equity`, `maturity`. Valid when `limit > 0`, `rate_bps ≤ 10_000`, `call ≤ min` and `maturity > now`.

**PendingChange**: `pool`, `target` (renamed from v1's `line`, because a change can now target a Line or a CollateralAsset), `kind`, `value`, `proposer`, `eta`, `executed`, `cancelled`, `bump`.

**Epoch**: `pool`, `id`, `requested_shares` (everything queued at processing: new requests plus rolled remainders), `filled_shares`, `payout`, `senior_value`, `senior_supply` (the epoch NAV is value / supply), `processed_at`, `bump`.

**RedeemRequest**: `pool`, `owner`, `epoch` (the first epoch not yet settled against), `shares` (still queued), `claimable` (settled but unpaid), `bump`.

**FenderLock**: `pool`, `owner`, `locked_shares`, `unlock_at`, `bump`.

## Valuation accounts (remaining accounts)

`draw`, `withdraw_collateral` (while the line has debt), `crank`, and optionally `post_collateral` and `repay`, take the line's **valuation accounts** as remaining accounts. For each slot of the line, the client passes the slot's `CollateralAsset`, followed by a `PriceUpdateV2` account when that asset is enabled and has a non-zero `feed_id`. Slots may come in any order, and each slot must appear at most once. Every slot holding collateral must appear (`ValuationIncomplete` otherwise). Empty slots may be included or left out.

- The list describes the line **after** the instruction's own change. For a `post_collateral` of a mint the line does not hold yet, include that mint's asset (and price), because it takes the first free slot.
- With no remaining accounts and no collateral, the value is 0. With no remaining accounts and collateral held:
  - `draw` and `withdraw_collateral` fail with `ValuationIncomplete`.
  - `crank` runs only the stale-attestation freeze, so a dead oracle never blocks it.
  - `post_collateral` and `repay` skip the cure and loss rebooking, except when the debt is 0.
- Devnet SOL/USD: feed id `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`, sponsored feed account `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`. On 29 Nov 2026 it was owned by the receiver, Full verification, and published about 15 s before it was read. If the sponsored feed is older than `max_price_age`, post a fresh update through the Pyth receiver in the same transaction and pass that account instead.
- Known limit: any fresh, fully verified update for the feed is accepted. Within the `max_price_age` window, a cranker can choose which update to pass. Keep the window short (devnet 120 s).

## Instructions

Signer and checks, in addition to the v1 behaviour that is unchanged. "Guarded" means the durable-nonce guard applies (`DurableNonceForbidden` if instruction 0 is `AdvanceNonceAccount`). Guarded instructions take `instructions` = `Sysvar1nstructions1111111111111111111111111`, which is fixed in the IDL.

### Pool and lenders

| Instruction | Signer | Notes |
|---|---|---|
| `initialize_pool(params)` | authority, guarded | Creates the Pool, cash vault, both share mints and both escrows. The stable mint must have 6 decimals and be owned by `stable_token_program` (`WrongMint`), and it is screened (`UnsupportedMint`). Params are the v1 ones plus `max_price_age > 0`, `max_conf_bps ≤ 10_000`, `epoch_length > 0`, `fender_lockup ≥ 0`, and `window_period ≥ 0` with `0 < window_length ≤ window_period` when the period is non-zero. `buffer_bps < 10_000`. The first epoch ends at `now + epoch_length`. |
| `deposit(tranche, amount)` | lender | Same as v1. If the pool has a lockup, Fender shares are minted into `fender_escrow`, and `fender_lock` is created or updated: `locked_shares += shares` and `unlock_at = now + fender_lockup` for **all** locked shares. Otherwise shares go to the lender's ATA (created idempotently). Pass `fender_escrow` and the `fender_lock` PDA on every deposit, Senior included. |
| `unlock_fender()` | owner | After `unlock_at`: moves the locked shares to the owner's Fender ATA (created if needed) and closes the lock to the owner. Before then: `FenderLocked`. |
| `redeem(tranche, shares)` | lender | Fender only (tranche 0 → `UseRedemptionQueue`). Fails with `RedemptionWindowClosed` unless `window_period == 0` or `(now − window_anchor) mod window_period < window_length`. The v1 checks follow: `InsufficientLiquidity` and `BelowCashBuffer` on free cash, then `SubordinationBreached` while Senior supply > 0. Then `SeniorQueueFirst`: the payout plus the queued Senior shares at today's NAV must fit in the liquidity above the buffer. |
| `request_redeem(shares)` | owner | Escrows Senior shares into the open epoch and creates the `RedeemRequest` on first use. If the request still holds shares from an earlier epoch, it fails with `SettleRequestFirst`; call `claim_redeem` first (it can go in the same transaction). |
| `cancel_redeem(shares)` | owner | Takes queued shares back out. Only allowed when the request is settled up to the open epoch (`SettleRequestFirst`). |
| `process_epoch()` | anyone (pays the Epoch rent) | After `epoch_ends_at` (else `EpochNotEnded`), fills from liquidity above the buffer at this epoch's NAV. Liquidity is `(free × 10_000 − buffer_bps × pool_value) / (10_000 − buffer_bps)`, or all free cash when nothing is lent out. `filled = min(queued, liquidity × senior_supply / senior_value)` and `payout = filled × senior_value / senior_supply`. Filled shares are burned, `senior_claim` is cut pro rata, and the payout is added to `pending_payouts` (it stays in the cash vault). The Epoch account is written only if shares were queued. Then `epoch_id += 1` and `epoch_ends_at = now + epoch_length`. When the epoch is empty, the epoch PDA is passed but left untouched. |
| `claim_redeem()` | owner | Settles the request against processed epochs and pays `claimable` from the cash vault. `epoch` (optional) is the Epoch for `request.epoch`, and remaining accounts continue with the following ids, in order (`InvalidEpoch` otherwise). Per epoch, `filled = shares × filled_shares / requested_shares` (floored) is paid `filled × payout / filled_shares`, and `shares × (requested − filled) / requested` rolls on. A long backlog can be settled over several calls. The request account closes to the owner when nothing is left. Nothing settled, nothing to pay and shares still queued → `NothingToClaim`. Rounding leaves at most a few base units of shares (in escrow) and of stable (in `pending_payouts`) per epoch. |

### Line lifecycle

| Instruction | Signer | Notes |
|---|---|---|
| `request_line(terms)` | borrower (pays rent) | Creates a Pending `LineApplication` with validated terms (`InvalidParams`). |
| `approve_line()` | authority, guarded | Pending only (`ApplicationNotPending`). Opens the line on the application's exact terms, re-validated (an application whose maturity has passed fails `InvalidParams`). State Approved and `activates_at = now + loosen_timelock`, the same as `open_line`. Records `application.line`. |
| `reject_line()` | authority, guarded | Pending → Rejected. The account is kept as a record. |
| `open_line(borrower, terms)` | authority, guarded | As v1, except that the arguments are now `(borrower, LineTerms)` and no vault is created. |
| `activate_line()` | anyone | Same as v1. |
| `close_line()` | borrower or authority | Any state other than Closed → Closed, once debt, booked loss and every position are zero (`LineNotEmpty`). This covers an Approved line that was never used, a repaid line, and a Defaulted line whose leftovers were withdrawn. |

### Collateral

| Instruction | Signer | Notes |
|---|---|---|
| `add_collateral_asset(feed_id, haircut_bps, max_share_bps)` | authority, guarded | Immediate. `haircut_bps < 10_000` and `0 < max_share_bps ≤ 10_000`. The pool's stable must use `feed_id = 0` (par). `token_program` must own the mint, and the mint is screened. Creates the recovery vault, except for the stable mint, whose seizures go to cash. |
| `tighten_asset(action, value)` | authority or Harbormaster, guarded | Immediate and tighten-only: action 0 raises the haircut to `value` (> current, ≤ 10_000), 1 lowers the max share to `value` (< current), 2 disables the asset. Loosening returns `CannotLoosen` and goes through `queue_change`. |
| `post_collateral(amount)` | anyone (pays the vault rent the first time) | The asset must be enabled (`AssetDisabled`) and the line not Defaulted or Closed. The first post of a mint takes the next free slot (`TooManyPositions` after 4). With valuation accounts, the post cures a Called line at or above the minimum ratio and shrinks a delinquent line's booked loss. |
| `withdraw_collateral(amount)` | borrower | Active lines, or Defaulted lines for leftovers. While the line has debt, valuation accounts are required, and the value **after** the withdrawal must meet the minimum ratio and the Fender cover. With no debt, no valuation is needed (or read). |

### Credit and risk

| Instruction | Signer | Notes |
|---|---|---|
| `draw(amount)` | borrower | The v1 checks in the same order. Check 5 (collateral) and check 8 (Fender cover) use the valuation. Check 9 uses free cash, which excludes pending payouts. `destination` must be a stable-mint account owned by `draw_wallet` (`InvalidDrawDestination`). |
| `repay(amount)` | anyone | Same as v1. Valuation is optional (see above). |
| `post_attestation`, `tighten`, `council_restore`, `set_paused`, `withdraw_fees`, `set_share_metadata` | as v1 | Unchanged apart from token-interface accounts: `withdraw_fees` takes `stable_mint` and `stable_token_program`. The memo check and nonce guard are as in v1.1. |
| `crank()` | anyone | (1) stale-attestation freeze; (2) Called and back at or above the **minimum** ratio → cured, which means a price recovery cures a call without any action by the borrower; (3) Active or Frozen below the call ratio → Called; (4) Called past the deadline → Delinquent; (5) Delinquent → booked loss set to `debt − value`, up or down, on every valued crank. Steps 2–5 need valuation accounts. |
| `declare_default()` | authority, guarded | Delinquent → Defaulted. Collateral is seized in **slot order** until the booked value covers the debt. Stable (the pool's own mint) moves to the cash vault at face value. Any other asset moves to its recovery vault and is booked at haircut value, and if its value exceeds what is still owed, only `ceil(amount × owed / value)` is seized. A disabled asset is seized whole at a booked value of 0 while debt remains. Anything left over stays in the line's vaults for the borrower. Principal and interest are written off and the booked loss is released, as in v1. Remaining accounts: one group per slot holding collateral, in slot order: `asset (w), price (if enabled and oracle-priced), mint, line vault (w), asset.recovery_vault (w), token program`. |
| `record_recovery(amount, proceeds)` | authority, guarded | Sale of `amount` seized tokens (`InsufficientRecovery` if more than held). `proceeds` stable moves from `source`, an authority-signed account, into the cash vault, and the tokens move to `destination`. Proceeds must be at least the tokens' haircut value at the current price (`ProceedsBelowFloor`). For an oracle-priced, enabled asset, pass the price account as the first remaining account. The booked value released is pro rata, or all of it on the last sale. Pool value moves by `proceeds − released`, so a sale below book is a loss through the waterfall. The pool's own stable never needs this (its recovery amount is always 0). |

### Governance

| Instruction | Signer | Notes |
|---|---|---|
| `queue_change(kind, value)` | authority, guarded | `target` is a Line for kinds 0–6 and a CollateralAsset for kinds 7–9 (`WrongChangeTarget` otherwise). `eta = now + loosen_timelock`. The validation table is below. |
| `execute_change()` | anyone | After `eta` (`TimelockNotElapsed`). Fails if the change was executed (`ChangeAlreadyExecuted`) or cancelled (`ChangeCancelled`). `target` must equal `change.target` and be writable. SetMinCollateral and SetCallCollateral re-check `call ≤ min` against the line's current values. |
| `cancel_change()` | authority, guarded | Marks the change cancelled and emits `ChangeExecuted { executed: false }`. |

`ChangeKind` encoding (Borsh enum index):

| # | Kind | Target | Queue-time check | Effect |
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
| 9 | EnableAsset | Asset | asset disabled | loosening (`value` ignored) |

Every covenant edit is timelocked, whichever way it moves. Tightening a line is still done with `tighten`, and tightening an asset with `tighten_asset`.

### Argument encodings

- `tranche`: 0 = Senior, 1 = Fender. `tighten`: 0 freeze, 1 cut factor, 2 margin call. `tighten_asset`: 0 raise haircut, 1 lower max share, 2 disable.
- `feed_id`: the 32-byte Pyth feed id, all zeros for par.
- Every division rounds down unless the text above says otherwise (default seizure rounds up). The accrual rules are the same as v1.

## Accounts the client must pass explicitly

The IDL has seeds for: `pool`, the vaults, mints and escrows in `initialize_pool`, `asset` and `recovery_vault` in `add_collateral_asset`, `collateral_vault` in `post_collateral` and `withdraw_collateral`, `fender_lock` in `deposit` and `unlock_fender`, `request` in `request_redeem`, `cancel_redeem` and `claim_redeem`, `epoch` in `process_epoch`, and the created `line`, `application` and `change` PDAs. The client must pass these accounts itself:

- **Checked against the pool, no IDL seeds:** `stable_mint`, `cash_vault`, `senior_mint`, `fender_mint`, `senior_escrow` and `fender_escrow`, and `deposit`'s `share_mint`, all read from the Pool account.
- **Token programs:** `stable_token_program` is `pool.stable_token_program`. The collateral `token_program` is `asset.token_program`. The share `token_program` is always classic SPL Token, and it is fixed in the IDL.
- **User token accounts:** `lender_stable`, `owner_stable`, `source` and `destination` are the user's accounts of the right mint. `lender_shares` and `owner_shares` are ATAs under classic SPL Token. `draw`'s `destination` must be owned by `draw_wallet`, and `withdraw_fees`'s `destination` by the authority.
- **Changes:** `execute_change`'s `target` (writable) and `queue_change`'s `target` are the Line or CollateralAsset. `claim_redeem`'s `epoch` is optional (`null` in Anchor TS).
- **Remaining accounts:** valuation accounts, `declare_default` groups, `claim_redeem`'s later epochs, and `record_recovery`'s price account, all as described above.

## Errors

| Code | Name | Code | Name |
|---|---|---|---|
| 6000 | Unauthorized | 6026 | InsufficientFees |
| 6001 | InvalidState | 6027 | InvalidSysvar |
| 6002 | InvalidParams | 6028 | ReportMemoMissing |
| 6003 | ZeroAmount | 6029 | UseRedemptionQueue |
| 6004 | MathOverflow | 6030 | RedemptionWindowClosed |
| 6005 | InvalidTranche | 6031 | FenderLocked |
| 6006 | WrongMint | 6032 | SeniorQueueFirst |
| 6007 | DurableNonceForbidden | 6033 | EpochNotEnded |
| 6008 | DepositsPaused | 6034 | SettleRequestFirst |
| 6009 | SubordinationBreached | 6035 | NothingToClaim |
| 6010 | TrancheWipedOut | 6036 | InvalidEpoch |
| 6011 | InsufficientLiquidity | 6037 | UnsupportedMint |
| 6012 | LineNotActive (draw check 1) | 6038 | AssetDisabled |
| 6013 | LineMatured (2) | 6039 | TooManyPositions |
| 6014 | DrawsPaused (3) | 6040 | ValuationIncomplete |
| 6015 | ExceedsAvailableLimit (4) | 6041 | InvalidPriceAccount |
| 6016 | InsufficientCollateral (5) | 6042 | WrongPriceFeed |
| 6017 | StaleAttestation (6) | 6043 | StalePrice |
| 6018 | EquityCovenantBreached (7) | 6044 | PriceConfidenceTooWide |
| 6019 | ExceedsFenderCover (8) | 6045 | ApplicationNotPending |
| 6020 | BelowCashBuffer (9) | 6046 | LineNotEmpty |
| 6021 | InvalidDrawDestination | 6047 | InsufficientRecovery |
| 6022 | TimelockNotElapsed | 6048 | ProceedsBelowFloor |
| 6023 | CannotLoosen | 6049 | ChangeCancelled |
| 6024 | FactorBelowFloor | 6050 | WrongChangeTarget |
| 6025 | ChangeAlreadyExecuted | | |

New errors are only ever appended.

## Events

The v1 events are kept, with these changes:

- `PoolInitialized` gains `stable_token_program`.
- `Deposited` gains `unlock_at`.
- `CollateralPosted` and `CollateralWithdrawn` gain `mint` and `position`.
- `LineDefaulted.collateral_seized` is now the total booked value.
- `ChangeQueued` and `ChangeExecuted` carry `target`, and `ChangeExecuted` gains `executed`.

New events: `FenderUnlocked`, `RedeemRequested` (`shares` is an i64, negative for a cancel), `EpochProcessed`, `RedeemClaimed`, `LineRequested`, `LineDecided`, `CollateralAssetSet` (emitted on add and on every asset change), `CollateralSeized` and `RecoveryRecorded`.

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

The SOL asset could use a 2,000 bps haircut and a 7,000–10,000 bps max share. Every value is in seconds except the bps fields.

## Left for the governance and identity workstream

These are not done here, and the program has hooks for none of them yet. `Pool.reserved` has 64 free bytes.

- **Gated Fender (Token ACL + SAS)** is not implemented.
  - The Fender mint is classic SPL with no freeze authority. Gating needs a Token-2022 Fender mint with DefaultAccountState = Frozen and Token ACL as the freeze authority manager.
  - The share helpers hard-code classic SPL Token for share mints: `token.rs` `mint_supply`, `mint_shares`, the burn functions, `create_share_mint`, and the `token_program: Program<Token>` fields. They would need a per-pool share token program.
  - The pool-owned `fender_escrow` and every lender ATA would be created frozen. The escrow (owner: the pool PDA) and each ATA must be thawed through Token ACL before `mint_to` or `unlock_fender`.
  - Deposits and redemptions do not read any Solana Attestation Service credential.
- **Squads.** `pool.authority` can be a Squads v4 vault: every authority instruction only needs `authority` to sign, which a vault does in a CPI.
  - The vault must hold SOL, because it is the payer for `open_line`, `approve_line`, `queue_change`, `add_collateral_asset` and `set_share_metadata`. For `record_recovery` it also needs a stable account.
  - The durable-nonce guard looks at the outer transaction's instruction 0, so Squads executions are fine unless the executor uses a durable nonce.
  - The Harbormaster should stay a plain keypair, because the report memo must be a top-level instruction of the same transaction.
  - **No instruction transfers `authority` or rotates `guardian` or `harbormaster`** (v1 has none either). Create v2 pools with the Squads vault as `authority` from the start, or add a timelocked authority transfer first.
- **Plan wording.** `docs/dev/v2-plan.md` says adding an asset, or changing a haircut upward, is a timelocked change. This build follows the workstream brief instead: adding an asset is immediate and authority-only, raising a haircut is immediate (a tightening), and lowering it is timelocked. If the council should not be able to add a loose asset instantly, the governance workstream can route `add_collateral_asset` through Squads with its own delay, or add an asset kind to `queue_change`.
