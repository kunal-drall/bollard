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
9. **Unused or unverified items.** The `Closed` state exists, but nothing sets it in v0. The program records `report_hash` but doesn't check it against the memo.
10. **Accounts the client must pass explicitly.**
    - **Always:** `cash_vault`, `senior_mint`/`fender_mint`, and deposit's `share_mint` are checked against the addresses stored in the pool, so the IDL has no seeds for them.
    - **Auto-filled:** `collateral_vault`, `line` and `change` on creation, and the pool, vault and mints in `initialize_pool` do have IDL seeds.
    - **Sysvar:** guarded instructions take `instructions` at the fixed sysvar address.
    - **Share ATA:** deposit's `lender_shares` must be the lender's ATA. It's created through the ATA program's idempotent create, which has the same effect as `init_if_needed`.
11. **Argument encoding.**
    - `queue_change` takes `kind` as the `ChangeKind` enum.
    - `tighten` actions: 0 = freeze, 1 = cut factor, 2 = margin call.
    - `tranche`: 0 = Senior, 1 = Fender.
    - Errors are 6000–6027, in the order listed in the IDL.
12. **For whoever writes the SDK's `poolMath`:** every division rounds down. Interest accrual only moves `last_accrual` forward when something actually accrued or the base is zero. Mirror both rules or the SDK's NAV previews will drift from on-chain values.
