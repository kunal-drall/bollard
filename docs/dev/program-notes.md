# Program notes for client code

From the program workstream (PR #10). These override SPEC.md where they differ.

## Divergences from SPEC.md
1. **Nonce guard covers more instructions.** It runs on every authority and keeper instruction: also `initialize_pool`, `open_line`, `tighten` and `post_attestation`. Otherwise a pre-signed attestation could be replayed later as if fresh.
2. **Curing a margin call.** Posting collateral also cures it, not only `repay`. A cured line goes back to Frozen instead of Active if a freeze is still in force; the same applies to a delinquent line repaid in full.
3. **Booked loss.** While delinquent, partial repayments or collateral top-ups shrink `booked_loss` down to the current unsecured amount.
4. **Default.** `declare_default` seizes collateral only up to the debt. Anything above that stays in the vault, and the borrower can withdraw it while the line is Defaulted.
5. **Guardian pause.** Passing `false` leaves that flag as it is (no error).
6. **Fee destination.** `withdraw_fees` sends to any USDC account owned by the authority, not necessarily its ATA.
7. **Never-attested lines.** A line that was never attested always counts as stale for draws.
8. **Redemptions.** Senior's claim is reduced pro rata. The buffer is measured on free cash (`cash - fees_owed`) against pool value after the redemption. A payout larger than free cash fails with `InsufficientLiquidity`.
9. **Unused items.** The `Closed` state exists, but nothing sets it in v0. (Since v1.1 the program does check `report_hash` against the memo; see below.)
10. **Accounts the client must pass explicitly.**
    - **Always:** `cash_vault`, `senior_mint`/`fender_mint`, and deposit's `share_mint` are checked against the addresses stored in the pool, so the IDL has no seeds for them.
    - **Auto-filled:** `collateral_vault`, `line` and `change` on creation, and the pool, vault and mints in `initialize_pool` do have IDL seeds.
    - **Sysvar:** guarded instructions take `instructions` at the fixed sysvar address.
    - **Share ATA:** deposit's `lender_shares` must be the lender's ATA. It's created through the ATA program's idempotent create, which has the same effect as `init_if_needed`.
11. **Argument encoding.**
    - `queue_change` takes `kind` as the `ChangeKind` enum.
    - `tighten` actions: 0 = freeze, 1 = cut factor, 2 = margin call.
    - `tranche`: 0 = Senior, 1 = Fender.
    - Errors are 6000–6028, in the order listed in the IDL. New errors are only ever appended.
12. **For whoever writes the SDK's `poolMath`:** every division rounds down. Interest accrual only moves `last_accrual` forward when something actually accrued or the base is zero. Mirror both rules or the SDK's NAV previews will drift from on-chain values.

## v1.1 additions (issues #19 and #20)

No account layout, size or existing instruction changed; everything below is additive.

13. **Report memo is enforced (#20).** `post_attestation` scans the instructions sysvar for a top-level instruction to SPL Memo (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) or legacy Memo v1 (`Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo`) whose data hashes (sha256) to `report_hash`. Without one it fails with `ReportMemoMissing` (6028). The memo can sit anywhere in the transaction; the JSON is not parsed. A memo sent by CPI does not count. The keeper (`packages/scripts/src/lib/keeper.ts`) and the council page already send the memo bytes they hash.
14. **Share-token metadata (#19).** `set_share_metadata(tranche, name, symbol, uri)`, authority only and nonce-guarded, creates the Senior or Fender mint's Metaplex Token Metadata account (`CreateMetadataAccountV3`, pool PDA signs as mint authority, pool authority is update authority and payer) or updates name, symbol and URI if it exists (`UpdateMetadataAccountV2`). Instruction data is Borsh-encoded by hand; there is no mpl dependency. Limits: name ≤ 32, symbol ≤ 10, uri ≤ 200 bytes (`InvalidParams`), and the mint must match `tranche` (`InvalidTranche`). Accounts: `authority`, `pool`, `share_mint`, `metadata` (PDA `["metadata", metaqbxx…, mint]` under Token Metadata; SDK `shareMetadataPda`), `instructions`, `token_metadata_program`, `system_program`. Script: `pnpm --filter @bollard/scripts metadata`.
15. **Tests.** The LiteSVM suite loads Token Metadata from `programs/bollard/tests/fixtures/mpl_token_metadata.so`, dumped from devnet with `solana program dump metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s programs/bollard/tests/fixtures/mpl_token_metadata.so --url devnet`.
