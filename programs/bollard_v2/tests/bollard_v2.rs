//! Bollard v2 program tests (LiteSVM). Build first: `anchor build -p bollard_v2 --ignore-keys`
//! (or `anchor build`), then `cargo test -p bollard_v2`.
//!
//! The first group ports every v1 test (USDC collateral is now the par-priced
//! stable CollateralAsset; Senior exits through epochs). The second group covers v2.

mod common;

use anchor_lang::solana_program::system_instruction;
use anchor_spl::token_2022;
use anchor_spl::token_2022::spl_token_2022::extension::ExtensionType;
use bollard_v2::{
    error::BollardError as E, ApplicationStatus, ChangeKind, FreezeReason, LineState,
    MAX_HAIRCUT_BPS, MEMO_PROGRAM_ID, MEMO_V1_PROGRAM_ID, PYTH_RECEIVER_ID,
};
use common::sha256::{hex, sha256};
use common::*;
use solana_keypair::Keypair;
use solana_signer::Signer;

const FREEZE: u8 = 0;
const CUT_FACTOR: u8 = 1;
const MARGIN_CALL: u8 = 2;

const RAISE_HAIRCUT: u8 = 0;
const LOWER_MAX_SHARE: u8 = 1;
const DISABLE: u8 = 2;

/// $150.00000000 with Pyth's 8-decimal exponent.
const SOL_150: i64 = 15_000_000_000;

fn stranger(env: &mut Env) -> Keypair {
    let k = Keypair::new();
    env.svm.airdrop(&k.pubkey(), 1_000_000_000).unwrap();
    k
}

// =====================================================================
// v1 behaviour, ported
// =====================================================================

#[test]
fn pool_init() {
    let mut env = Env::new();
    let p = env.pool_state();
    assert_eq!(p.authority, env.authority.pubkey());
    assert_eq!(p.guardian, env.guardian.pubkey());
    assert_eq!(p.harbormaster, env.harbor.pubkey());
    assert_eq!(p.stable_mint, env.usdc);
    assert_eq!(p.stable_token_program, anchor_spl::token::ID);
    assert_eq!(p.cash_vault, env.cash);
    assert_eq!(p.senior_mint, env.senior);
    assert_eq!(p.fender_mint, env.fender);
    assert_eq!(p.senior_escrow, env.senior_escrow);
    assert_eq!(p.fender_escrow, env.fender_escrow);
    assert_eq!(p.senior_target_bps, SENIOR_TARGET_BPS);
    assert_eq!(p.protocol_fee_bps, PROTOCOL_FEE_BPS);
    assert_eq!(p.buffer_bps, BUFFER_BPS);
    assert_eq!(p.min_fender_bps, MIN_FENDER_BPS);
    assert_eq!(p.max_attestation_age, MAX_ATTESTATION_AGE);
    assert_eq!(p.loosen_timelock, LOOSEN_TIMELOCK);
    assert_eq!(p.cure_window, CURE_WINDOW);
    assert_eq!(p.max_price_age, MAX_PRICE_AGE);
    assert_eq!(p.max_conf_bps, MAX_CONF_BPS);
    assert_eq!(p.epoch_length, EPOCH_LENGTH);
    assert_eq!((p.epoch_id, p.epoch_ends_at), (0, T0 + EPOCH_LENGTH));
    assert_eq!(p.senior_last_accrual, T0);
    assert_eq!(p.window_anchor, T0);
    assert_eq!(
        (p.line_count, p.change_count, p.application_count),
        (0, 0, 0)
    );
    assert_eq!(p.asset_count, 1);
    assert!(!p.paused_deposits && !p.paused_draws);

    // Cash vault: stable token account owned by the pool.
    let cash = env.svm.get_account(&env.cash).unwrap();
    assert_eq!(cash.owner, anchor_spl::token::ID);
    assert_eq!(&cash.data[0..32], env.usdc.as_ref());
    assert_eq!(&cash.data[32..64], env.pool.as_ref());
    // Share mints: 6 decimals, mint authority = pool, no freeze authority.
    for mint in [env.senior, env.fender] {
        let m = env.svm.get_account(&mint).unwrap();
        assert_eq!(&m.data[0..4], &[1, 0, 0, 0]);
        assert_eq!(&m.data[4..36], env.pool.as_ref());
        assert_eq!(m.data[44], 6);
        assert_eq!(&m.data[46..50], &[0, 0, 0, 0]);
    }
    // Escrows hold the share mints, owned by the pool.
    for (escrow, mint) in [
        (env.senior_escrow, env.senior),
        (env.fender_escrow, env.fender),
    ] {
        let a = env.svm.get_account(&escrow).unwrap();
        assert_eq!(&a.data[0..32], mint.as_ref());
        assert_eq!(&a.data[32..64], env.pool.as_ref());
    }
    // The stable is registered as par collateral whose seizures go to cash.
    let usdc = env.usdc;
    let a = env.asset_state(&usdc);
    assert_eq!(
        (a.mint, a.feed_id, a.haircut_bps, a.max_share_bps),
        (usdc, [0; 32], 0, 10_000)
    );
    assert!(a.enabled);
    assert_eq!(a.recovery_vault, env.cash);

    // Cannot initialize the same pool twice.
    assert!(env.init_pool(usdc).is_err());

    // The stable mint must have 6 decimals.
    let mut env2 = Env::bare(anchor_spl::token::ID, &[]);
    let nine = env2.create_mint(9);
    assert_err(env2.init_pool(nine), E::WrongMint);
    // Parameters are validated.
    let mut env3 = Env::bare(anchor_spl::token::ID, &[]);
    env3.params.epoch_length = 0;
    let u = env3.usdc;
    assert_err(env3.init_pool(u), E::InvalidParams);
    env3.params.epoch_length = EPOCH_LENGTH;
    env3.params.window_period = 600;
    env3.params.window_length = 601;
    assert_err(env3.init_pool(u), E::InvalidParams);
}

#[test]
fn fender_then_senior_deposits_with_subordination_check() {
    let mut env = Env::new();
    let (lender, l_usdc) = env.user(20_000 * USDC);

    // Senior cannot go first: Fender would be 0% of pool value.
    assert_err(
        env.deposit(&lender, &l_usdc, 0, 100 * USDC),
        E::SubordinationBreached,
    );
    assert_err(
        env.deposit(&lender, &l_usdc, 2, 100 * USDC),
        E::InvalidTranche,
    );
    assert_err(env.deposit(&lender, &l_usdc, 1, 0), E::ZeroAmount);

    // Fender first, NAV 1.0.
    let m = assert_ok(env.deposit(&lender, &l_usdc, 1, 2_000 * USDC));
    assert_eq!(event_count(&m), 1);
    assert_eq!(env.shares_of(&lender.pubkey(), 1), 2_000 * USDC);

    // Senior up to exactly 80/20.
    assert_ok(env.deposit(&lender, &l_usdc, 0, 8_000 * USDC));
    assert_eq!(env.shares_of(&lender.pubkey(), 0), 8_000 * USDC);
    assert_eq!(env.pool_state().senior_claim, 8_000 * USDC);
    assert_eq!(env.balance(&env.cash), 10_000 * USDC);

    // One more Senior unit would push Fender below 20%.
    assert_err(
        env.deposit(&lender, &l_usdc, 0, USDC),
        E::SubordinationBreached,
    );

    // Fender redemption that breaks the minimum fails while Senior is outstanding.
    assert_err(
        env.redeem(&lender, &l_usdc, 1, USDC),
        E::SubordinationBreached,
    );
    assert_ok(env.deposit(&lender, &l_usdc, 1, 500 * USDC));
    assert_ok(env.redeem(&lender, &l_usdc, 1, 500 * USDC));

    // v2: Senior has no instant redemption; it exits through an epoch at NAV
    // (the claim accrues at 7% APR).
    assert_err(env.redeem(&lender, &l_usdc, 0, USDC), E::UseRedemptionQueue);
    env.warp(30 * DAY);
    let paid = env.redeem_senior(&lender, &l_usdc, 1_000 * USDC);
    let dt = env.now() - T0;
    let expected = 1_000 * USDC + interest(1_000 * USDC, SENIOR_TARGET_BPS, dt);
    assert!(
        paid >= expected - 2 && paid <= expected,
        "senior payout {paid} vs {expected}"
    );
    println!("senior 1,000 redeemed after {} s for {paid} base units", dt);

    // Guardian may pause deposits but never unpause; the authority can do both.
    assert_ok(env.set_paused(&env.guardian.insecure_clone(), true, false));
    assert_err(env.deposit(&lender, &l_usdc, 1, USDC), E::DepositsPaused);
    assert_ok(env.set_paused(&env.guardian.insecure_clone(), false, false));
    assert!(env.pool_state().paused_deposits);
    let s = stranger(&mut env);
    assert_err(env.set_paused(&s, false, false), E::Unauthorized);
    assert_ok(env.set_paused(&env.authority.insecure_clone(), false, false));
    assert_ok(env.deposit(&lender, &l_usdc, 1, USDC));
}

#[test]
fn full_line_lifecycle() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);

    let l = env.open_line_with(2_000 * USDC, |p| p.limit = 3_000 * USDC);
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Approved);
    assert_eq!(s.id, 0);
    assert_eq!(s.activates_at, env.now() + LOOSEN_TIMELOCK);
    assert_eq!(s.avail_factor_bps, 10_000);
    assert_eq!(&s.label[..16], b"Devnet demo desk");
    assert_eq!(env.pool_state().line_count, 1);

    // Timelock on approval.
    assert_err(env.activate(&l.line), E::TimelockNotElapsed);
    env.warp(LOOSEN_TIMELOCK);
    let m = assert_ok(env.activate(&l.line));
    assert_eq!(event_count(&m), 1);
    assert_eq!(env.line_state(&l.line).state, LineState::Active);

    // Collateral: 35% of a full draw, in the line's stable vault (created on first post).
    assert!(!env.exists(&l.vault));
    assert_ok(env.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, 1_050 * USDC));
    assert_eq!(env.balance(&l.vault), 1_050 * USDC);
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.positions[0].mint, s.positions[0].amount),
        (env.usdc, 1_050 * USDC)
    );
    assert_eq!(s.collateral_value, 1_050 * USDC);

    // Attestation.
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    let s = env.line_state(&l.line);
    assert_eq!(s.last_attestation, env.now());
    assert_eq!(s.last_equity, 10_000 * USDC);
    // sha256 of the memo the helper sent alongside.
    assert_eq!(
        s.last_report_hash,
        sha256(env.report_json(&l.line, 10_000 * USDC).as_bytes())
    );

    // Draw the full SWL to the draw wallet.
    let m = assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));
    println!("draw: {} CU", m.compute_units_consumed);
    assert_eq!(env.balance(&l.wallet_usdc), 3_000 * USDC);
    assert_eq!(env.balance(&env.cash), 7_000 * USDC);
    assert_eq!(env.line_state(&l.line).principal, 3_000 * USDC);
    assert_eq!(env.pool_state().total_principal_out, 3_000 * USDC);
    // Only the borrower may draw.
    assert_err(
        env.draw(&l.wallet, &l.line, &l.wallet_usdc, USDC),
        E::Unauthorized,
    );

    // A month of interest at 11%.
    env.warp(30 * DAY);
    let owed = interest(3_000 * USDC, 1_100, 30 * DAY);
    env.mint_usdc(&l.wallet_usdc, owed);
    let cash_before = env.balance(&env.cash);
    // Anyone can repay; amounts above the debt are not taken.
    let m = assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 10_000 * USDC));
    assert_eq!(event_count(&m), 1);
    let s = env.line_state(&l.line);
    assert_eq!((s.principal, s.interest_owed), (0, 0));
    assert_eq!(env.balance(&l.wallet_usdc), 0);
    assert_eq!(env.balance(&env.cash) - cash_before, 3_000 * USDC + owed);
    let p = env.pool_state();
    let fee = owed * PROTOCOL_FEE_BPS as u64 / 10_000;
    assert_eq!(p.fees_owed, fee);
    assert_eq!((p.total_principal_out, p.interest_receivable), (0, 0));
    println!("30-day interest {owed}, protocol fee {fee}");

    // Lenders keep the rest: pool value grew by interest minus fee.
    let (pv, _, _) = env.values();
    assert_eq!(pv, 10_000 * USDC + owed - fee);

    // Borrower takes collateral back (Active, no debt).
    assert_ok(env.withdraw_collateral(&l.borrower, &l.borrower_usdc, &l.line, 1_050 * USDC));
    assert_eq!(env.balance(&l.vault), 0);

    // Council withdraws protocol fees to its own stable account.
    let auth = env.authority.pubkey();
    let usdc = env.usdc;
    let auth_usdc = env.ata(&auth, &usdc);
    assert_err(
        env.withdraw_fees(&env.authority.insecure_clone(), &auth_usdc, fee + 1),
        E::InsufficientFees,
    );
    assert_err(
        env.withdraw_fees(&env.authority.insecure_clone(), &l.wallet_usdc, fee),
        E::Unauthorized,
    );
    assert_err(
        env.withdraw_fees(&env.guardian.insecure_clone(), &auth_usdc, fee),
        E::Unauthorized,
    );
    assert_ok(env.withdraw_fees(&env.authority.insecure_clone(), &auth_usdc, fee));
    assert_eq!(env.balance(&auth_usdc), fee);
    assert_eq!(env.pool_state().fees_owed, 0);

    // v2: the empty line can be closed.
    assert_ok(env.close_line(&l.borrower, &l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Closed);
}

#[test]
fn each_draw_check_fails_with_its_own_error() {
    let mut env = Env::new();
    // Pool 5,000: Fender 1,000 / Senior 4,000. Buffer = 15% = 750.
    env.fund(1_000 * USDC, 4_000 * USDC);
    let l = env.open_line_with(10_000 * USDC, |p| {
        p.limit = 5_000 * USDC;
        p.maturity = T0 + DAY;
    });
    let (b, w) = (l.borrower.insecure_clone(), l.wallet_usdc);

    // 1. state: an Approved line cannot draw.
    assert_err(env.draw(&b, &l.line, &w, USDC), E::LineNotActive);

    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.activate(&l.line));
    assert_ok(env.post_collateral(&b, &l.borrower_usdc, &l.line, 1_000 * USDC));
    assert_ok(env.attest(&l.line, 10_000 * USDC));

    // Destination must belong to the draw wallet.
    assert_err(
        env.draw(&b, &l.line, &l.borrower_usdc, USDC),
        E::InvalidDrawDestination,
    );

    // 3. pause.
    assert_ok(env.set_paused(&env.guardian.insecure_clone(), false, true));
    assert_err(env.draw(&b, &l.line, &w, USDC), E::DrawsPaused);
    assert_ok(env.set_paused(&env.authority.insecure_clone(), false, false));

    // 4. limit x available factor.
    assert_err(
        env.draw(&b, &l.line, &w, 5_001 * USDC),
        E::ExceedsAvailableLimit,
    );
    assert_ok(env.tighten(&env.harbor.insecure_clone(), &l.line, CUT_FACTOR, 5_000));
    assert_err(
        env.draw(&b, &l.line, &w, 2_501 * USDC),
        E::ExceedsAvailableLimit,
    );
    // Restoring the factor is a loosening, so it goes through the timelock.
    let (r, change) = env.queue_change(
        &env.authority.insecure_clone(),
        &l.line,
        ChangeKind::RestoreFactor,
        10_000,
    );
    assert_ok(r);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&l.line, &change));
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    assert_eq!(env.line_state(&l.line).avail_factor_bps, 10_000);

    // 5. collateral ratio: 1,000 collateral covers at most 2,857 of debt at 35%.
    assert_err(
        env.draw(&b, &l.line, &w, 2_900 * USDC),
        E::InsufficientCollateral,
    );

    // 8. unsecured 1,800 > Fender value 1,000 (checks 6 and 7 pass).
    assert_err(
        env.draw(&b, &l.line, &w, 2_800 * USDC),
        E::ExceedsFenderCover,
    );

    // 6. stale attestation.
    env.warp(MAX_ATTESTATION_AGE + 1);
    assert_err(env.draw(&b, &l.line, &w, 100 * USDC), E::StaleAttestation);

    // 7. equity covenant.
    assert_ok(env.attest(&l.line, 4_000 * USDC));
    assert_err(
        env.draw(&b, &l.line, &w, 100 * USDC),
        E::EquityCovenantBreached,
    );
    assert_ok(env.attest(&l.line, 10_000 * USDC));

    // 9. cash buffer: fully collateralised, but cash would fall to 700 < 750.
    assert_ok(env.post_collateral(&b, &l.borrower_usdc, &l.line, 4_000 * USDC));
    assert_err(env.draw(&b, &l.line, &w, 4_300 * USDC), E::BelowCashBuffer);

    // All checks pass.
    assert_ok(env.draw(&b, &l.line, &w, 1_000 * USDC));
    assert_eq!(env.balance(&w), 1_000 * USDC);

    // 2. maturity.
    env.warp(DAY);
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    assert_err(env.draw(&b, &l.line, &w, 100 * USDC), E::LineMatured);
}

#[test]
fn harbormaster_cannot_loosen() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(500 * USDC, |_| {});
    let hm = env.harbor.insecure_clone();
    let council = env.authority.insecure_clone();

    // Cut the available factor: only downwards, never below 2,000 bps.
    assert_ok(env.tighten(&hm, &l.line, CUT_FACTOR, 8_000));
    assert_eq!(env.line_state(&l.line).avail_factor_bps, 8_000);
    assert_err(
        env.tighten(&hm, &l.line, CUT_FACTOR, 9_000),
        E::CannotLoosen,
    );
    assert_err(
        env.tighten(&hm, &l.line, CUT_FACTOR, 8_000),
        E::CannotLoosen,
    );
    assert_err(
        env.tighten(&hm, &l.line, CUT_FACTOR, 1_999),
        E::FactorBelowFloor,
    );
    assert_err(env.tighten(&hm, &l.line, 9, 0), E::InvalidParams);

    // Freeze.
    assert_ok(env.tighten(&hm, &l.line, FREEZE, 0));
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.frozen_by),
        (LineState::Frozen, FreezeReason::Harbormaster)
    );
    assert_err(env.tighten(&hm, &l.line, FREEZE, 0), E::InvalidState);
    // A fresh attestation does not lift a Harbormaster freeze.
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    assert_eq!(env.line_state(&l.line).state, LineState::Frozen);

    // Harbormaster cannot use Council powers.
    assert_err(env.council_restore(&hm, &l.line), E::Unauthorized);
    let (r, _) = env.queue_change(&hm, &l.line, ChangeKind::RaiseLimit, 2_000 * USDC);
    assert_err(r, E::Unauthorized);
    assert_err(env.set_paused(&hm, false, false), E::Unauthorized);
    assert_err(env.declare_default(&hm, &l.line), E::Unauthorized);
    // Nor can anyone else tighten.
    let s = stranger(&mut env);
    assert_err(env.tighten(&s, &l.line, CUT_FACTOR, 5_000), E::Unauthorized);
    let ixs = env.attest_ixs(&s.pubkey(), &l.line, 1);
    assert_err(env.exec(ixs, vec![s.insecure_clone()]), E::Unauthorized);

    // The Council can restore (nonce-guarded) and can tighten too. Restoring
    // only lifts the freeze: the factor cut stays until a timelocked RestoreFactor.
    assert_ok(env.council_restore(&council, &l.line));
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.frozen_by, s.avail_factor_bps),
        (LineState::Active, FreezeReason::None, 8_000)
    );
    assert_ok(env.tighten(&council, &l.line, FREEZE, 0));
    assert_eq!(env.line_state(&l.line).frozen_by, FreezeReason::Council);
}

#[test]
fn stale_attestation_crank_freezes_and_fresh_attestation_unfreezes() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(500 * USDC, |_| {});

    // Fresh: crank does nothing.
    let m = assert_ok(env.crank(&l.line));
    assert_eq!(event_count(&m), 0);
    assert_eq!(env.line_state(&l.line).state, LineState::Active);

    // Stale: crank freezes with StaleData, even without valuation accounts.
    env.warp(MAX_ATTESTATION_AGE + 1);
    let i = env.crank_ix(&l.line, false);
    let m = assert_ok(env.exec(vec![i], vec![]));
    assert_eq!(event_count(&m), 1);
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.frozen_by),
        (LineState::Frozen, FreezeReason::StaleData)
    );
    assert_err(
        env.draw(&l.borrower, &l.line, &l.wallet_usdc, USDC),
        E::LineNotActive,
    );

    // Fresh attestation lifts a StaleData freeze.
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.frozen_by),
        (LineState::Active, FreezeReason::None)
    );
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 100 * USDC));
}

#[test]
fn margin_call_then_cure() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(1_050 * USDC, |p| p.limit = 3_000 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));

    // Harbormaster margin call.
    assert_ok(env.tighten(&env.harbor.insecure_clone(), &l.line, MARGIN_CALL, 0));
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Called);
    assert_eq!(s.call_deadline, env.now() + CURE_WINDOW);
    assert_err(
        env.draw(&l.borrower, &l.line, &l.wallet_usdc, USDC),
        E::LineNotActive,
    );
    assert_err(
        env.withdraw_collateral(&l.borrower, &l.borrower_usdc, &l.line, USDC),
        E::LineNotActive,
    );

    // A partial repayment that does not restore the ratio leaves it Called
    // (10 base units is less than the minute of interest just accrued).
    env.warp(60);
    env.mint_usdc(&l.wallet_usdc, 10 * USDC);
    assert!(interest(3_000 * USDC, 1_100, 60) > 10);
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 10));
    assert_eq!(env.line_state(&l.line).state, LineState::Called);

    // Posting collateral back above 35% cures it before the deadline.
    assert_ok(env.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, 200 * USDC));
    let s = env.line_state(&l.line);
    assert_eq!((s.state, s.call_deadline), (LineState::Active, 0));
    // The deadline passing later changes nothing.
    env.warp(CURE_WINDOW + 1);
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Active);

    // Second call, cured by repayment instead.
    assert_ok(env.tighten(&env.harbor.insecure_clone(), &l.line, MARGIN_CALL, 0));
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 2_000 * USDC));
    assert_eq!(env.line_state(&l.line).state, LineState::Active);
}

#[test]
fn crank_margin_calls_a_line_below_call_ratio() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(1_050 * USDC, |p| {
        p.limit = 3_000 * USDC;
        p.maturity = T0 + 3 * 365 * DAY;
    });
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));

    // Two years of 11% interest takes 1,050 / debt below 30%.
    env.warp(2 * 365 * DAY);
    let m = assert_ok(env.crank(&l.line));
    assert_eq!(event_count(&m), 2); // Frozen(StaleData), then Called
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.frozen_by),
        (LineState::Called, FreezeReason::StaleData)
    );
    assert_eq!(s.call_deadline, env.now() + CURE_WINDOW);
    assert!(s.interest_owed > 600 * USDC);

    // Curing returns it to Frozen (the stale-data freeze still stands), and a
    // fresh attestation then lifts that.
    assert_ok(env.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, 500 * USDC));
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.frozen_by),
        (LineState::Frozen, FreezeReason::StaleData)
    );
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    assert_eq!(env.line_state(&l.line).state, LineState::Active);
}

#[test]
fn margin_call_delinquent_default_loss_hits_fender_before_senior() {
    let mut env = Env::new();
    let (lender, l_usdc) = env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(1_050 * USDC, |p| p.limit = 3_000 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));

    assert_ok(env.tighten(&env.harbor.insecure_clone(), &l.line, MARGIN_CALL, 0));
    // Not past the deadline yet.
    env.warp(CURE_WINDOW);
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Called);
    // Council cannot default a line that is only Called.
    assert_err(
        env.declare_default(&env.authority.insecure_clone(), &l.line),
        E::InvalidState,
    );

    // Past the deadline: Delinquent, unsecured exposure booked as expected loss.
    env.warp(1);
    assert_ok(env.crank(&l.line));
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Delinquent);
    assert_eq!(s.delinquent_since, env.now());
    let unsecured = s.principal + s.interest_owed - s.positions[0].amount;
    assert_eq!(s.booked_loss, unsecured);
    assert!(unsecured > 1_950 * USDC);
    let p = env.pool_state();
    assert_eq!(p.expected_loss, unsecured);

    // The impairment lands on Fender; Senior's claim is untouched.
    let (pv, senior_value, fender_value) = env.values();
    assert_eq!(senior_value, p.senior_claim);
    assert!(p.senior_claim >= 8_000 * USDC);
    assert_eq!(fender_value, pv - p.senior_claim);
    assert!(fender_value < 60 * USDC, "fender value {fender_value}");
    println!("delinquent: pool {pv}, senior {senior_value}, fender {fender_value}, booked loss {unsecured}");

    // Default: stable collateral swept to cash, debt written off, booked loss released.
    let cash_before = env.balance(&env.cash);
    let m = assert_ok(env.declare_default(&env.authority.insecure_clone(), &l.line));
    assert_eq!(event_count(&m), 3); // CollateralSeized, LineStateChanged, LineDefaulted
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Defaulted);
    assert_eq!(
        (
            s.principal,
            s.interest_owed,
            s.positions[0].amount,
            s.booked_loss
        ),
        (0, 0, 0, 0)
    );
    assert_eq!(env.balance(&l.vault), 0);
    assert_eq!(env.balance(&env.cash), cash_before + 1_050 * USDC);
    let p = env.pool_state();
    assert_eq!(
        (
            p.total_principal_out,
            p.interest_receivable,
            p.expected_loss,
            p.recovery_value
        ),
        (0, 0, 0, 0)
    );
    let (pv, senior_value, _) = env.values();
    assert_eq!(pv, 8_050 * USDC);
    assert_eq!(senior_value, p.senior_claim);

    // Senior exits whole, with its accrued yield; Fender takes the loss.
    let senior_shares = env.shares_of(&lender.pubkey(), 0);
    let senior_paid = env.redeem_senior(&lender, &l_usdc, senior_shares);
    assert!(senior_paid >= 8_000 * USDC);
    let (_, _, fender_value) = env.values();
    let before = env.balance(&l_usdc);
    let fender_shares = env.shares_of(&lender.pubkey(), 1);
    assert_ok(env.redeem(&lender, &l_usdc, 1, fender_shares));
    let fender_paid = env.balance(&l_usdc) - before;
    assert_eq!(fender_paid, fender_value);
    assert!(fender_paid < 60 * USDC);
    println!("senior paid {senior_paid} for 8,000; fender paid {fender_paid} for 2,000");

    // Defaulted lines are closed to everything that moves money.
    assert_err(
        env.repay(&l.wallet, &l.wallet_usdc, &l.line, USDC),
        E::InvalidState,
    );
    assert_err(env.attest(&l.line, 1), E::InvalidState);
}

#[test]
fn delinquent_line_repaid_in_full_releases_booked_loss() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(1_050 * USDC, |p| p.limit = 3_000 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));
    assert_ok(env.tighten(&env.harbor.insecure_clone(), &l.line, MARGIN_CALL, 0));
    env.warp(CURE_WINDOW + 1);
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Delinquent);

    // Partial repayment shrinks the booked loss to the new unsecured amount.
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 1_000 * USDC));
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Delinquent);
    assert_eq!(
        s.booked_loss,
        s.principal + s.interest_owed - s.positions[0].amount
    );
    assert_eq!(env.pool_state().expected_loss, s.booked_loss);

    // Without valuation accounts a partial repayment cannot shrink it.
    let before = s.booked_loss;
    let i = env.repay_ix(
        &l.wallet.pubkey(),
        &l.wallet_usdc,
        &l.line,
        100 * USDC,
        false,
    );
    assert_ok(env.exec(vec![i], vec![l.wallet.insecure_clone()]));
    assert_eq!(env.line_state(&l.line).booked_loss, before);

    // Full repayment releases it and returns the line to Active.
    env.mint_usdc(&l.wallet_usdc, 100 * USDC);
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 10_000 * USDC));
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.booked_loss, s.delinquent_since),
        (LineState::Active, 0, 0)
    );
    assert_eq!(env.pool_state().expected_loss, 0);
}

#[test]
fn timelocked_raise_limit_and_restore_factor() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(1_000 * USDC, |_| {});
    let council = env.authority.insecure_clone();

    assert_eq!(env.line_state(&l.line).limit, 1_000 * USDC);
    let (r, change) = env.queue_change(&council, &l.line, ChangeKind::RaiseLimit, 2_000 * USDC);
    assert_eq!(event_count(&assert_ok(r)), 1);
    let c = env.change_state(&change);
    assert_eq!(
        (c.kind, c.value, c.eta, c.executed, c.cancelled),
        (
            ChangeKind::RaiseLimit,
            2_000 * USDC,
            env.now() + LOOSEN_TIMELOCK,
            false,
            false
        )
    );
    assert_eq!(c.target, l.line);
    assert_eq!(c.proposer, council.pubkey());
    assert_eq!(env.pool_state().change_count, 1);

    assert_err(env.execute_change(&l.line, &change), E::TimelockNotElapsed);
    env.warp(LOOSEN_TIMELOCK - 1);
    assert_err(env.execute_change(&l.line, &change), E::TimelockNotElapsed);
    assert_err(
        env.draw(&l.borrower, &l.line, &l.wallet_usdc, 1_500 * USDC),
        E::ExceedsAvailableLimit,
    );
    env.warp(1);
    // The change can only run against its own target.
    let usdc = env.usdc;
    let asset = env.asset_pda(&usdc);
    assert_err(env.execute_change(&asset, &change), E::WrongChangeTarget);
    assert_ok(env.execute_change(&l.line, &change));
    assert_eq!(env.line_state(&l.line).limit, 2_000 * USDC);
    assert!(env.change_state(&change).executed);
    assert_err(
        env.execute_change(&l.line, &change),
        E::ChangeAlreadyExecuted,
    );

    // RaiseLimit must raise.
    let (r, _) = env.queue_change(&council, &l.line, ChangeKind::RaiseLimit, 2_000 * USDC);
    assert_err(r, E::InvalidParams);

    // Factor cut by Harbormaster comes back only through the timelock.
    assert_ok(env.tighten(&env.harbor.insecure_clone(), &l.line, CUT_FACTOR, 5_000));
    let (r, restore) = env.queue_change(&council, &l.line, ChangeKind::RestoreFactor, 10_000);
    assert_ok(r);
    let (r, _) = env.queue_change(&council, &l.line, ChangeKind::RestoreFactor, 10_001);
    assert_err(r, E::InvalidParams);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&l.line, &restore));
    assert_eq!(env.line_state(&l.line).avail_factor_bps, 10_000);
}

#[test]
fn durable_nonce_guard_rejects_authority_instructions() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(500 * USDC, |_| {});
    let council = env.authority.insecure_clone();
    let hm = env.harbor.insecure_clone();

    // A nonce account whose authority is the Council.
    let nonce = Keypair::new();
    let rent = env.svm.minimum_balance_for_rent_exemption(80);
    let ixs = system_instruction::create_nonce_account(
        &env.payer.pubkey(),
        &nonce.pubkey(),
        &council.pubkey(),
        rent,
    );
    assert_ok(env.exec(ixs, vec![nonce.insecure_clone()]));
    let advance = || system_instruction::advance_nonce_account(&nonce.pubkey(), &council.pubkey());
    let guarded = |env: &mut Env, i: anchor_lang::solana_program::instruction::Instruction| {
        let r = env.exec(vec![advance(), i], vec![council.insecure_clone()]);
        assert_err(r, E::DurableNonceForbidden);
    };

    // AdvanceNonceAccount first, then an authority instruction: rejected.
    let i = env.set_paused_ix(&council.pubkey(), true, true);
    guarded(&mut env, i);
    let (i, _) = env.queue_change_ix(
        &council.pubkey(),
        &l.line,
        ChangeKind::RaiseLimit,
        5_000 * USDC,
    );
    guarded(&mut env, i);

    assert_ok(env.tighten(&council, &l.line, FREEZE, 0));
    let i = env.council_restore_ix(&council.pubkey(), &l.line);
    guarded(&mut env, i);
    assert_ok(env.council_restore(&council, &l.line));

    // Keeper attestations are guarded too, so an old pre-signed report cannot land later as fresh.
    let mut ixs = vec![advance()];
    ixs.extend(env.attest_ixs(&hm.pubkey(), &l.line, 10_000 * USDC));
    assert_err(
        env.exec(ixs, vec![council.insecure_clone(), hm.insecure_clone()]),
        E::DurableNonceForbidden,
    );

    // So is set_share_metadata.
    env.load_token_metadata();
    let i = env.set_share_metadata_ix(&council.pubkey(), 0, &env.senior, "Senior", "S", "");
    guarded(&mut env, i);

    // v2 authority instructions: adding an asset and declaring a default.
    let other = env.create_mint(6);
    let i = env.add_asset_ix(&council.pubkey(), &other, [0; 32], 0, 10_000);
    guarded(&mut env, i);
    let i = env.declare_default_ix(&council.pubkey(), &l.line);
    guarded(&mut env, i);

    // Nothing changed, and the same instructions without a nonce work.
    assert!(!env.pool_state().paused_draws);
    let i = env.set_paused_ix(&council.pubkey(), true, true);
    assert_ok(env.exec(vec![i], vec![council.insecure_clone()]));
    assert!(env.pool_state().paused_draws);
}

#[test]
fn withdraw_collateral_respects_ratio_and_fender_cover() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(1_000 * USDC, |p| p.limit = 2_000 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 2_000 * USDC));
    // 35% of 2,000 = 700 must stay.
    assert_err(
        env.withdraw_collateral(&l.borrower, &l.borrower_usdc, &l.line, 301 * USDC),
        E::InsufficientCollateral,
    );
    assert_err(
        env.withdraw_collateral(&l.wallet, &l.wallet_usdc, &l.line, USDC),
        E::Unauthorized,
    );
    assert_ok(env.withdraw_collateral(&l.borrower, &l.borrower_usdc, &l.line, 299 * USDC));
    assert_eq!(env.line_state(&l.line).positions[0].amount, 701 * USDC);
    assert_eq!(env.balance(&l.vault), 701 * USDC);
}

#[test]
fn senior_epoch_fills_only_above_the_cash_buffer() {
    let mut env = Env::new();
    let (lender, _) = env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(2_000 * USDC, |p| p.limit = 6_000 * USDC);
    // Fully collateralised draw, cash 10,000 -> 5,000.
    assert_ok(env.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, 4_000 * USDC));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 5_000 * USDC));
    // Liquidity above the 15% buffer: (5,000 - 0.15 x 10,000) / 0.85 = 4,117.6.
    assert_ok(env.request_redeem(&lender, 4_200 * USDC));
    env.end_epoch();
    let e = env.epoch_state(0);
    assert_eq!(e.requested_shares, 4_200 * USDC);
    assert!(e.filled_shares < 4_200 * USDC && e.filled_shares > 4_100 * USDC);
    // The buffer holds after the fill (free cash excludes the payout set aside).
    let p = env.pool_state();
    let cash = env.balance(&env.cash);
    let (pv, _, _) = env.values();
    let free = cash - p.fees_owed - p.pending_payouts;
    assert!(free >= pv * BUFFER_BPS as u64 / 10_000);
    assert!(free <= pv * BUFFER_BPS as u64 / 10_000 + USDC);
    assert_eq!(p.queued_shares, 4_200 * USDC - e.filled_shares);
    assert_eq!(env.balance(&env.senior_escrow), p.queued_shares);
    println!(
        "epoch 0: filled {} of {} shares for {}",
        e.filled_shares, e.requested_shares, e.payout
    );
}

#[test]
fn compute_units_fit_default_budget() {
    let mut env = Env::bare(anchor_spl::token::ID, &[]);
    let usdc = env.usdc;
    let mut cu = vec![(
        "initialize_pool",
        assert_ok(env.init_pool(usdc)).compute_units_consumed,
    )];
    cu.push((
        "add_collateral_asset (stable)",
        assert_ok(env.add_asset(&usdc, [0; 32], 0, 10_000)).compute_units_consumed,
    ));
    let sol = env.native_mint();
    cu.push((
        "add_collateral_asset (SOL)",
        assert_ok(env.add_asset(&sol, SOL_FEED, 2_000, 10_000)).compute_units_consumed,
    ));
    let sol_asset = env.asset_pda(&sol);
    let (r, enable) = env.queue_change(
        &env.authority.insecure_clone(),
        &sol_asset,
        ChangeKind::EnableAsset,
        0,
    );
    cu.push(("queue_change (EnableAsset)", assert_ok(r).compute_units_consumed));
    env.warp(LOOSEN_TIMELOCK);
    cu.push((
        "execute_change (EnableAsset)",
        assert_ok(env.execute_change(&sol_asset, &enable)).compute_units_consumed,
    ));
    env.set_price(&sol, SOL_FEED, SOL_150);
    let (lender, l_usdc) = env.user(10_000 * USDC);
    cu.push((
        "deposit (creates share ATA)",
        assert_ok(env.deposit(&lender, &l_usdc, 1, 2_000 * USDC)).compute_units_consumed,
    ));
    cu.push((
        "deposit (Senior)",
        assert_ok(env.deposit(&lender, &l_usdc, 0, 8_000 * USDC)).compute_units_consumed,
    ));
    let (borrower, b_usdc) = env.user(5_000 * USDC);
    let b_sol = env.ata(&borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    let (wallet, w_usdc) = env.user(0);
    let (_, app) = env.request_line(&borrower, env.line_terms(wallet.pubkey()));
    let (r, _) = env.approve_line(&env.authority.insecure_clone(), &app);
    cu.push(("approve_line", assert_ok(r).compute_units_consumed));
    let mut terms = env.line_terms(wallet.pubkey());
    terms.limit = 3_000 * USDC;
    let (i, line) = env.open_line_ix(borrower.pubkey(), terms);
    cu.push((
        "open_line",
        assert_ok(env.exec(vec![i], vec![env.authority.insecure_clone()])).compute_units_consumed,
    ));
    env.warp(LOOSEN_TIMELOCK);
    cu.push((
        "activate_line",
        assert_ok(env.activate(&line)).compute_units_consumed,
    ));
    cu.push((
        "post_collateral (stable, new vault)",
        assert_ok(env.post_collateral(&borrower, &b_usdc, &line, 500 * USDC))
            .compute_units_consumed,
    ));
    cu.push((
        "post_collateral (SOL, new vault)",
        assert_ok(env.post_collateral_of(&borrower, &b_sol, &line, &sol, 10 * SOL))
            .compute_units_consumed,
    ));
    env.set_price(&sol, SOL_FEED, SOL_150);
    cu.push((
        "post_attestation",
        assert_ok(env.attest(&line, 10_000 * USDC)).compute_units_consumed,
    ));
    cu.push((
        "draw (2 positions, Pyth)",
        assert_ok(env.draw(&borrower, &line, &w_usdc, 3_000 * USDC)).compute_units_consumed,
    ));
    cu.push((
        "request_redeem",
        assert_ok(env.request_redeem(&lender, 1_000 * USDC)).compute_units_consumed,
    ));
    env.warp(EPOCH_LENGTH);
    cu.push((
        "process_epoch",
        assert_ok(env.process_epoch()).compute_units_consumed,
    ));
    cu.push((
        "claim_redeem",
        assert_ok(env.claim_redeem(&lender, &l_usdc)).compute_units_consumed,
    ));
    env.set_price(&sol, SOL_FEED, SOL_150);
    cu.push((
        "repay",
        assert_ok(env.repay(&wallet, &w_usdc, &line, 100 * USDC)).compute_units_consumed,
    ));
    cu.push((
        "tighten",
        assert_ok(env.tighten(&env.harbor.insecure_clone(), &line, MARGIN_CALL, 0))
            .compute_units_consumed,
    ));
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, 1_000_000_000);
    cu.push((
        "crank (2 positions)",
        assert_ok(env.crank(&line)).compute_units_consumed,
    ));
    cu.push((
        "declare_default (2 positions)",
        assert_ok(env.declare_default(&env.authority.insecure_clone(), &line))
            .compute_units_consumed,
    ));
    for (name, units) in &cu {
        println!("{name:<36} {units:>7} CU");
        assert!(*units < 200_000, "{name} uses {units} CU");
    }
}

#[test]
fn sha256_matches_known_vectors() {
    assert_eq!(
        hex(&sha256(b"")),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert_eq!(
        hex(&sha256(b"abc")),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    // Multi-block input shaped like a keeper report.
    let long = format!(
        "{{\"v\":1,\"src\":\"v0: draw-wallet USDC ATA + line collateral\",\"pad\":\"{}\"}}",
        "x".repeat(120)
    );
    assert_eq!(long.len(), 187);
    assert_eq!(
        hex(&sha256(long.as_bytes())),
        "3186dd08446d795ed877e90db2de4dcb59407f63a05568a374122d30292200d1"
    );
}

#[test]
fn attestation_requires_a_memo_that_hashes_to_report_hash() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(500 * USDC, |_| {});
    let hm = env.harbor.insecure_clone();
    let before = env.line_state(&l.line);

    let json = env.report_json(&l.line, 9_000 * USDC);
    let hash = sha256(json.as_bytes());
    let attest = |env: &Env| env.attest_ix_with_hash(&hm.pubkey(), &l.line, 9_000 * USDC, hash);

    // No memo at all.
    assert_err(
        env.exec(vec![attest(&env)], vec![hm.insecure_clone()]),
        E::ReportMemoMissing,
    );
    // A memo whose bytes differ from what was hashed (one byte appended).
    let other = format!("{json} ");
    assert_err(
        env.exec(
            vec![memo_ix(&MEMO_PROGRAM_ID, other.as_bytes()), attest(&env)],
            vec![hm.insecure_clone()],
        ),
        E::ReportMemoMissing,
    );
    // The right memo for a different hash.
    let wrong = env.attest_ix_with_hash(&hm.pubkey(), &l.line, 9_000 * USDC, [7u8; 32]);
    assert_err(
        env.exec(
            vec![memo_ix(&MEMO_PROGRAM_ID, json.as_bytes()), wrong],
            vec![hm.insecure_clone()],
        ),
        E::ReportMemoMissing,
    );
    // Nothing was recorded.
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.last_attestation, s.last_equity, s.last_report_hash),
        (
            before.last_attestation,
            before.last_equity,
            before.last_report_hash
        )
    );

    // Memo v2 before the attestation: accepted and recorded.
    env.warp(60);
    assert_ok(env.exec(
        vec![memo_ix(&MEMO_PROGRAM_ID, json.as_bytes()), attest(&env)],
        vec![hm.insecure_clone()],
    ));
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.last_attestation, s.last_equity, s.last_report_hash),
        (env.now(), 9_000 * USDC, hash)
    );

    // The memo may come after the attestation, among other memos, or be a legacy v1 memo.
    env.warp(60);
    let json2 = env.report_json(&l.line, 8_000 * USDC);
    let hash2 = sha256(json2.as_bytes());
    assert_ok(env.exec(
        vec![
            memo_ix(&MEMO_PROGRAM_ID, b"unrelated note"),
            env.attest_ix_with_hash(&hm.pubkey(), &l.line, 8_000 * USDC, hash2),
            memo_ix(&MEMO_V1_PROGRAM_ID, json2.as_bytes()),
        ],
        vec![hm.insecure_clone()],
    ));
    assert_eq!(env.line_state(&l.line).last_report_hash, hash2);
}

#[test]
fn set_share_metadata_creates_then_updates_for_the_authority_only() {
    let mut env = Env::new();
    env.load_token_metadata();
    let council = env.authority.insecure_clone();
    let senior = env.senior;
    let fender = env.fender;

    // Not the authority: rejected for both tranches.
    let s = stranger(&mut env);
    for t in [0, 1] {
        assert_err(
            env.set_share_metadata(&s, t, "Fake", "FAKE", "https://example.com"),
            E::Unauthorized,
        );
    }
    let hm = env.harbor.insecure_clone();
    assert_err(
        env.set_share_metadata(&hm, 0, "Fake", "FAKE", ""),
        E::Unauthorized,
    );
    // Tranche and mint must agree.
    let i = env.set_share_metadata_ix(
        &council.pubkey(),
        1,
        &senior,
        "Bollard Senior USDC",
        "blUSDC",
        "",
    );
    assert_err(
        env.exec(vec![i], vec![council.insecure_clone()]),
        E::InvalidTranche,
    );
    let i = env.set_share_metadata_ix(&council.pubkey(), 2, &senior, "x", "x", "");
    assert_err(
        env.exec(vec![i], vec![council.insecure_clone()]),
        E::InvalidTranche,
    );
    // Token Metadata's string limits are checked up front.
    assert_err(
        env.set_share_metadata(&council, 0, &"n".repeat(33), "blUSDC", ""),
        E::InvalidParams,
    );
    assert_err(
        env.set_share_metadata(&council, 0, "Bollard Senior USDC", "TOOLONGSYMB", ""),
        E::InvalidParams,
    );

    // Create both.
    let meta = assert_ok(env.set_share_metadata(
        &council,
        0,
        "Bollard Senior USDC",
        "blUSDC",
        "https://bollard.credit/tokens/blusdc.json",
    ));
    assert!(event_count(&meta) >= 1);
    assert!(meta.compute_units_consumed < 200_000);
    assert_ok(env.set_share_metadata(
        &council,
        1,
        "Bollard Fender USDC",
        "bfUSDC",
        "https://bollard.credit/tokens/bfusdc.json",
    ));
    assert_eq!(
        env.token_metadata(&senior),
        (
            council.pubkey(),
            senior,
            "Bollard Senior USDC".to_string(),
            "blUSDC".to_string(),
            "https://bollard.credit/tokens/blusdc.json".to_string()
        )
    );
    assert_eq!(env.token_metadata(&fender).3, "bfUSDC");

    // Calling again updates in place.
    assert_ok(env.set_share_metadata(
        &council,
        0,
        "Bollard Senior",
        "blUSD",
        "https://bollard.credit/tokens/blusdc-v2.json",
    ));
    let (ua, mint, name, symbol, uri) = env.token_metadata(&senior);
    assert_eq!(
        (ua, mint, name.as_str(), symbol.as_str(), uri.as_str()),
        (
            council.pubkey(),
            senior,
            "Bollard Senior",
            "blUSD",
            "https://bollard.credit/tokens/blusdc-v2.json"
        )
    );
    assert_err(
        env.set_share_metadata(&s, 0, "Fake", "FAKE", ""),
        E::Unauthorized,
    );
    let mint_acc = env.svm.get_account(&senior).unwrap();
    assert_eq!(&mint_acc.data[4..36], env.pool.as_ref());
}

// =====================================================================
// v2
// =====================================================================

/// A Token-2022 stablecoin pool (test USDG: transfer hook with no program,
/// permanent delegate, metadata pointer, pausable) run end to end.
#[test]
fn token2022_stable_pool_end_to_end() {
    let exts = [
        ExtensionType::TransferHook,
        ExtensionType::PermanentDelegate,
        ExtensionType::MetadataPointer,
        ExtensionType::Pausable,
    ];
    let mut env = Env::with(token_2022::ID, &exts, |_| {});
    let usdg = env.usdc;
    assert_eq!(env.owner_of(&usdg), token_2022::ID);
    let p = env.pool_state();
    assert_eq!(p.stable_token_program, token_2022::ID);
    assert_eq!(p.stable_mint, usdg);
    // The cash vault is a Token-2022 account sized for the mint's account extensions.
    let cash = env.svm.get_account(&env.cash).unwrap();
    assert_eq!(cash.owner, token_2022::ID);
    assert!(
        cash.data.len() > 165,
        "cash vault {} bytes",
        cash.data.len()
    );
    assert_eq!(&cash.data[32..64], env.pool.as_ref());

    // Lenders.
    let (lender, l_usdg) = env.fund(2_000 * USDC, 8_000 * USDC);
    assert_eq!(env.balance(&env.cash), 10_000 * USDC);
    assert_eq!(env.shares_of(&lender.pubkey(), 0), 8_000 * USDC);

    // A line secured by USDG at par.
    let l = env.active_line(1_050 * USDC, |p| p.limit = 3_000 * USDC);
    let vault = env.svm.get_account(&l.vault).unwrap();
    assert_eq!(vault.owner, token_2022::ID);
    assert_eq!(env.balance(&l.vault), 1_050 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));
    assert_eq!(env.balance(&l.wallet_usdc), 3_000 * USDC);

    // Interest, repayment and fees.
    env.warp(30 * DAY);
    let owed = interest(3_000 * USDC, 1_100, 30 * DAY);
    env.mint_usdc(&l.wallet_usdc, owed);
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 10_000 * USDC));
    let fee = owed * PROTOCOL_FEE_BPS as u64 / 10_000;
    assert_eq!(env.pool_state().fees_owed, fee);
    let auth = env.authority.pubkey();
    let auth_usdg = env.ata(&auth, &usdg);
    assert_ok(env.withdraw_fees(&env.authority.insecure_clone(), &auth_usdg, fee));
    assert_eq!(env.balance(&auth_usdg), fee);

    // Collateral back, line closed.
    assert_ok(env.withdraw_collateral(&l.borrower, &l.borrower_usdc, &l.line, 1_050 * USDC));
    assert_ok(env.close_line(&l.borrower, &l.line));

    // Senior exits through an epoch, Fender instantly.
    let paid = env.redeem_senior(&lender, &l_usdg, 8_000 * USDC);
    assert!(paid > 8_000 * USDC);
    // Fender takes the residual (here Senior's 7% target outran the one-month line).
    let (_, _, fender_value) = env.values();
    let before = env.balance(&l_usdg);
    assert_ok(env.redeem(&lender, &l_usdg, 1, 2_000 * USDC));
    assert_eq!(env.balance(&l_usdg) - before, fender_value);
    assert_eq!(env.supply(&env.senior), 0);
    assert_eq!(env.supply(&env.fender), 0);
    println!("USDG pool: senior paid {paid}, fees {fee}");
}

#[test]
fn unsupported_token_2022_mints_are_rejected() {
    for ext in [
        ExtensionType::TransferFeeConfig,
        ExtensionType::DefaultAccountState,
    ] {
        let mut env = Env::bare(token_2022::ID, &[ext]);
        let m = env.usdc;
        assert_err(env.init_pool(m), E::UnsupportedMint);
    }
    // ... and as collateral.
    let mut env = Env::new();
    let fee_mint = env.create_mint_2022(6, &[ExtensionType::TransferFeeConfig]);
    assert_err(
        env.add_asset(&fee_mint, [0; 32], 0, 10_000),
        E::UnsupportedMint,
    );
    // A plain Token-2022 mint is fine as collateral.
    let plain = env.create_mint_2022(6, &[ExtensionType::MintCloseAuthority]);
    assert_ok(env.add_asset(&plain, [0; 32], 500, 10_000));
    assert_eq!(env.owner_of(&env.recovery_pda(&plain)), token_2022::ID);
    // Only the authority adds assets; the stable must stay at par.
    let s = stranger(&mut env);
    let other = env.create_mint(6);
    let i = env.add_asset_ix(&s.pubkey(), &other, [0; 32], 0, 10_000);
    assert_err(env.exec(vec![i], vec![s.insecure_clone()]), E::Unauthorized);
    assert_err(
        env.add_asset(&other, [0; 32], 10_000, 10_000),
        E::InvalidParams,
    );
    assert_err(env.add_asset(&other, [0; 32], 0, 0), E::InvalidParams);
}

/// SOL collateral valued from a synthetic Pyth PriceUpdateV2 account.
#[test]
fn sol_collateral_priced_from_pyth() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    // 20% haircut, $150.
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let a = env.asset_state(&sol);
    assert_eq!((a.decimals, a.feed_id, a.haircut_bps), (9, SOL_FEED, 2_000));
    assert_eq!(env.owner_of(&env.recovery_pda(&sol)), anchor_spl::token::ID);

    let l = env.open_line_with(0, |p| p.limit = 3_000 * USDC);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.activate(&l.line));
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 10 * SOL));
    // 10 SOL x $150 = 1,500, less 20% = 1,200.
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.positions[0].mint, s.positions[0].amount),
        (sol, 10 * SOL)
    );
    assert_eq!(s.collateral_value, 1_200 * USDC);
    assert_eq!(env.balance(&Env::vault_pda(&l.line, &sol)), 10 * SOL);
    assert_ok(env.attest(&l.line, 10_000 * USDC));

    // A draw needs the valuation accounts...
    let mut i = env.draw_ix(&l.borrower.pubkey(), &l.line, &l.wallet_usdc, USDC);
    let n = i.accounts.len();
    i.accounts.truncate(n - 2);
    assert_err(
        env.exec(vec![i], vec![l.borrower.insecure_clone()]),
        E::ValuationIncomplete,
    );
    // ... including a price account for an oracle-priced asset, each slot once.
    let mut i = env.draw_ix(&l.borrower.pubkey(), &l.line, &l.wallet_usdc, USDC);
    i.accounts.pop();
    assert_err(
        env.exec(vec![i], vec![l.borrower.insecure_clone()]),
        E::ValuationIncomplete,
    );
    let mut i = env.draw_ix(&l.borrower.pubkey(), &l.line, &l.wallet_usdc, USDC);
    let extra = env.valuation(&l.line);
    i.accounts.extend(extra);
    assert_err(
        env.exec(vec![i], vec![l.borrower.insecure_clone()]),
        E::ValuationIncomplete,
    );

    // Draw checks use the oracle value: 1,200 covers 3,428 of debt at 35%.
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));

    // Stale price rejected.
    env.warp(MAX_PRICE_AGE + 1);
    assert_err(
        env.withdraw_collateral_of(&l.borrower, &b_sol, &l.line, &sol, SOL),
        E::StalePrice,
    );
    let price = env.prices[&sol];
    let now = env.now();
    // Wide confidence rejected (3% > 2%).
    env.write_price(
        &price,
        SOL_FEED,
        SOL_150,
        (SOL_150 * 3 / 100) as u64,
        -8,
        now,
    );
    assert_err(env.crank(&l.line), E::PriceConfidenceTooWide);
    // Wrong feed rejected.
    let mut other_feed = SOL_FEED;
    other_feed[0] ^= 1;
    env.write_price(&price, other_feed, SOL_150, 1, -8, now);
    assert_err(env.crank(&l.line), E::WrongPriceFeed);
    // Not owned by the Pyth receiver, or only partially verified: rejected.
    env.write_price_raw(&price, bollard_v2::ID, 1, SOL_FEED, SOL_150, 1, -8, now);
    assert_err(env.crank(&l.line), E::InvalidPriceAccount);
    env.write_price_raw(&price, PYTH_RECEIVER_ID, 0, SOL_FEED, SOL_150, 1, -8, now);
    assert_err(env.crank(&l.line), E::InvalidPriceAccount);
    // A crank without valuation accounts still runs the stale-data check (and nothing else).
    let i = env.crank_ix(&l.line, false);
    assert_eq!(event_count(&assert_ok(env.exec(vec![i], vec![]))), 0);

    // SOL falls to $100: 1,000 x 0.8 = 800 < 30% of ~3,000 debt -> crank margin-calls.
    env.set_price(&sol, SOL_FEED, 10_000_000_000);
    assert_ok(env.crank(&l.line));
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Called);
    assert_eq!(s.collateral_value, 800 * USDC);
    // SOL recovers to $150 before the deadline: the next crank cures the call.
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.crank(&l.line));
    let s = env.line_state(&l.line);
    assert_eq!((s.state, s.call_deadline), (LineState::Active, 0));

    // The borrower can take SOL back down to the 35% minimum (~1,051 of value).
    assert_err(
        env.withdraw_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 2 * SOL),
        E::InsufficientCollateral,
    );
    assert_ok(env.withdraw_collateral_of(&l.borrower, &b_sol, &l.line, &sol, SOL));
    assert_eq!(env.line_state(&l.line).collateral_value, 1_080 * USDC);
}

/// max_share_bps caps one asset's share of a line's collateral value.
#[test]
fn concentration_cap_limits_one_asset() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let sol = env.add_sol(2_000, 6_000, SOL_150);
    let l = env.active_line(0, |p| p.limit = 3_000 * USDC);
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 10 * SOL));
    // SOL alone: min(1,200, 60% x 1,200) = 720.
    assert_eq!(env.line_state(&l.line).collateral_value, 720 * USDC);
    // 720 / 0.35 = 2,057: a 2,100 draw fails.
    assert_err(
        env.draw(&l.borrower, &l.line, &l.wallet_usdc, 2_100 * USDC),
        E::InsufficientCollateral,
    );
    // Adding 300 USDC: raw 1,500, SOL capped at 900, total 1,200.
    assert_ok(env.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, 300 * USDC));
    let s = env.line_state(&l.line);
    assert_eq!(s.collateral_value, 1_200 * USDC);
    assert_eq!(
        (s.positions[1].mint, s.positions[1].amount),
        (env.usdc, 300 * USDC)
    );
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));
}

/// Raising a haircut (or cutting the max share, or disabling) is immediate;
/// lowering it (or raising the share, or re-enabling) waits on the timelock.
#[test]
fn haircut_tighten_immediate_loosen_timelocked() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let asset = env.asset_pda(&sol);
    let hm = env.harbor.insecure_clone();
    let council = env.authority.insecure_clone();
    let l = env.active_line(0, |p| p.limit = 3_000 * USDC);
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 10 * SOL));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC));

    // Harbormaster raises the haircut to 40% at once: value 900.
    assert_ok(env.tighten_asset(&hm, &sol, RAISE_HAIRCUT, 4_000));
    assert_eq!(env.asset_state(&sol).haircut_bps, 4_000);
    // It cannot lower it, nor can a stranger touch it.
    assert_err(
        env.tighten_asset(&hm, &sol, RAISE_HAIRCUT, 3_000),
        E::CannotLoosen,
    );
    // No haircut above MAX_HAIRCUT_BPS (90%): no asset can be marked to zero.
    assert_err(
        env.tighten_asset(&hm, &sol, RAISE_HAIRCUT, 10_000),
        E::InvalidParams,
    );
    assert_err(
        env.tighten_asset(&hm, &sol, RAISE_HAIRCUT, MAX_HAIRCUT_BPS + 1),
        E::InvalidParams,
    );
    let s = stranger(&mut env);
    assert_err(
        env.tighten_asset(&s, &sol, RAISE_HAIRCUT, 5_000),
        E::Unauthorized,
    );
    // At 40% the line (900 / ~3,000 = 30%) is below the 35% minimum: no more draws
    // or withdrawals, and a further cut to 50% (750) puts it below the call ratio.
    assert_err(
        env.withdraw_collateral_of(&l.borrower, &b_sol, &l.line, &sol, SOL),
        E::InsufficientCollateral,
    );
    assert_ok(env.tighten_asset(&council, &sol, RAISE_HAIRCUT, 5_000));
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Called);

    // Lowering it back is a queued change: 72h on mainnet, 120 s here.
    let (r, change) = env.queue_change(&council, &asset, ChangeKind::LowerHaircut, 2_000);
    assert_ok(r);
    let (r, _) = env.queue_change(&council, &asset, ChangeKind::LowerHaircut, 5_000);
    assert_err(r, E::InvalidParams);
    let (r, _) = env.queue_change(&hm, &asset, ChangeKind::LowerHaircut, 1_000);
    assert_err(r, E::Unauthorized);
    // Line kinds cannot target an asset, nor asset kinds a line.
    let (r, _) = env.queue_change(&council, &asset, ChangeKind::RaiseLimit, 9_000 * USDC);
    assert_err(r, E::WrongChangeTarget);
    let (r, _) = env.queue_change(&council, &l.line, ChangeKind::LowerHaircut, 1_000);
    assert_err(r, E::WrongChangeTarget);
    assert_err(env.execute_change(&asset, &change), E::TimelockNotElapsed);
    assert_eq!(env.asset_state(&sol).haircut_bps, 5_000);
    env.warp(LOOSEN_TIMELOCK);
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.execute_change(&asset, &change));
    assert_eq!(env.asset_state(&sol).haircut_bps, 2_000);
    // Back at 1,200 the call cures on the next valued touch.
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Active);

    // Max share: cut at once, raise via the timelock.
    assert_ok(env.tighten_asset(&hm, &sol, LOWER_MAX_SHARE, 8_000));
    assert_err(
        env.tighten_asset(&hm, &sol, LOWER_MAX_SHARE, 9_000),
        E::CannotLoosen,
    );
    let (r, raise) = env.queue_change(&council, &asset, ChangeKind::RaiseMaxShare, 10_000);
    assert_ok(r);

    // Disable at once (cannot be posted), re-enable via the timelock.
    assert_ok(env.tighten_asset(&hm, &sol, DISABLE, 0));
    assert!(!env.asset_state(&sol).enabled);
    assert_err(env.tighten_asset(&hm, &sol, DISABLE, 0), E::InvalidState);
    env.mint_to(&sol, &b_sol, SOL);
    assert_err(
        env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, SOL),
        E::AssetDisabled,
    );
    // A disabled asset keeps its value (oracle x haircut, here capped at 80% of
    // 1,200), so disabling cannot push a line into default.
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).collateral_value, 960 * USDC);
    assert_eq!(env.line_state(&l.line).state, LineState::Active);
    let (r, enable) = env.queue_change(&council, &asset, ChangeKind::EnableAsset, 0);
    assert_ok(r);
    // A queued change can be cancelled by the council.
    assert_ok(env.cancel_change(&council, &raise));
    assert_err(env.cancel_change(&council, &raise), E::ChangeCancelled);
    env.warp(LOOSEN_TIMELOCK);
    assert_err(env.execute_change(&asset, &raise), E::ChangeCancelled);
    assert_ok(env.execute_change(&asset, &enable));
    let a = env.asset_state(&sol);
    assert!(a.enabled);
    assert_eq!(a.max_share_bps, 8_000);
}

/// Default seizes collateral into recovery vaults at haircut value;
/// record_recovery turns it back into cash through the waterfall.
#[test]
fn default_seizes_collateral_then_record_recovery() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let council = env.authority.insecure_clone();

    // Line A: 10 SOL (1,200 of value) against a 3,000 draw.
    let a = env.active_line(0, |p| p.limit = 3_000 * USDC);
    let a_sol = env.ata(&a.borrower.pubkey(), &sol);
    env.mint_to(&sol, &a_sol, 10 * SOL);
    assert_ok(env.post_collateral_of(&a.borrower, &a_sol, &a.line, &sol, 10 * SOL));
    assert_ok(env.draw(&a.borrower, &a.line, &a.wallet_usdc, 3_000 * USDC));
    // SOL at $100: 800 of value, under the 30% call ratio.
    let sol_100 = 10_000_000_000;
    env.set_price(&sol, SOL_FEED, sol_100);
    assert_ok(env.crank(&a.line));
    assert_eq!(env.line_state(&a.line).state, LineState::Called);
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, sol_100);
    assert_ok(env.crank(&a.line));
    let s = env.line_state(&a.line);
    assert_eq!(s.state, LineState::Delinquent);
    let debt = s.principal + s.interest_owed;
    assert_eq!(s.booked_loss, debt - 800 * USDC);

    // Default: all 10 SOL move to the recovery vault, booked at 800.
    let (pv_before, _, _) = env.values();
    assert_ok(env.declare_default(&council, &a.line));
    let recovery = env.recovery_pda(&sol);
    assert_eq!(env.balance(&recovery), 10 * SOL);
    assert_eq!(env.balance(&Env::vault_pda(&a.line, &sol)), 0);
    let asset = env.asset_state(&sol);
    assert_eq!(
        (asset.recovery_amount, asset.recovery_value),
        (10 * SOL, 800 * USDC)
    );
    let p = env.pool_state();
    assert_eq!(p.recovery_value, 800 * USDC);
    assert_eq!((p.total_principal_out, p.expected_loss), (0, 0));
    // The pool already carried the loss net of recovery as expected loss.
    let (pv, _, _) = env.values();
    assert_eq!(pv, pv_before);
    assert_eq!(pv, 7_000 * USDC + 800 * USDC);

    // Council sells 4 SOL. The floor is the haircut value at the current price (320).
    let auth = council.pubkey();
    let usdc = env.usdc;
    let auth_usdc = env.ata(&auth, &usdc);
    env.mint_usdc(&auth_usdc, 2_000 * USDC);
    let auth_sol = env.ata(&auth, &sol);
    assert_err(
        env.record_recovery(&sol, &auth_sol, &auth_usdc, 4 * SOL, 319 * USDC),
        E::ProceedsBelowFloor,
    );
    assert_err(
        env.record_recovery(&sol, &auth_sol, &auth_usdc, 11 * SOL, 2_000 * USDC),
        E::InsufficientRecovery,
    );
    let cash_before = env.balance(&env.cash);
    assert_ok(env.record_recovery(&sol, &auth_sol, &auth_usdc, 4 * SOL, 400 * USDC));
    assert_eq!(env.balance(&env.cash), cash_before + 400 * USDC);
    assert_eq!(env.balance(&auth_sol), 4 * SOL);
    let asset = env.asset_state(&sol);
    assert_eq!(
        (asset.recovery_amount, asset.recovery_value),
        (6 * SOL, 480 * USDC)
    );
    assert_eq!(env.pool_state().recovery_value, 480 * USDC);
    // Sold 80 above book: pool value up by 80.
    let (pv2, _, _) = env.values();
    assert_eq!(pv2, pv + 80 * USDC);

    // The rest at $90: floor 432, sold for 450, releasing the remaining 480 (a 30 loss).
    env.set_price(&sol, SOL_FEED, 9_000_000_000);
    assert_ok(env.record_recovery(&sol, &auth_sol, &auth_usdc, 6 * SOL, 450 * USDC));
    let asset = env.asset_state(&sol);
    assert_eq!((asset.recovery_amount, asset.recovery_value), (0, 0));
    assert_eq!(env.pool_state().recovery_value, 0);
    let (pv3, _, _) = env.values();
    assert_eq!(pv3, pv2 - 30 * USDC);
    // Only the council records recoveries; the stable itself never needs one.
    assert_err(
        env.record_recovery(&usdc, &auth_usdc, &auth_usdc, 1, 1),
        E::InsufficientRecovery,
    );

    // Line B: 100 USDC + 10 SOL, defaulted after SOL recovers: seizure stops at the debt.
    let b = env.active_line(100 * USDC, |p| p.limit = 1_000 * USDC);
    let b_sol = env.ata(&b.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.post_collateral_of(&b.borrower, &b_sol, &b.line, &sol, 10 * SOL));
    assert_ok(env.draw(&b.borrower, &b.line, &b.wallet_usdc, 1_000 * USDC));
    // SOL at $20: value 100 + 160 = 260 < 30% -> Called -> Delinquent.
    env.set_price(&sol, SOL_FEED, 2_000_000_000);
    assert_ok(env.crank(&b.line));
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, 2_000_000_000);
    assert_ok(env.crank(&b.line));
    let s = env.line_state(&b.line);
    assert_eq!(s.state, LineState::Delinquent);
    let booked_low = s.booked_loss;
    // SOL back to $150: the delinquent line's booked loss is re-booked on the next crank.
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.crank(&b.line));
    let s = env.line_state(&b.line);
    assert_eq!(s.state, LineState::Delinquent);
    assert!(s.booked_loss < booked_low);
    assert_eq!(s.booked_loss, 0);
    let debt = s.principal + s.interest_owed;
    // Default: 100 USDC to cash first, then just enough SOL for the rest of the debt.
    let cash_before = env.balance(&env.cash);
    let m = assert_ok(env.declare_default(&council, &b.line));
    assert_eq!(event_count(&m), 4); // 2 seizures, state, default
    assert_eq!(env.balance(&env.cash), cash_before + 100 * USDC);
    let rest = debt - 100 * USDC;
    // SOL needed at 1,200 of value per 10 SOL, rounded up.
    let seized = (10 * SOL as u128 * rest as u128).div_ceil(1_200 * USDC as u128) as u64;
    let asset = env.asset_state(&sol);
    assert_eq!(
        (asset.recovery_amount, asset.recovery_value),
        (seized, rest)
    );
    let s = env.line_state(&b.line);
    assert_eq!(s.state, LineState::Defaulted);
    assert_eq!(s.positions[1].amount, 10 * SOL - seized);
    // The borrower keeps (and can withdraw) the excess without any price account.
    let left = 10 * SOL - seized;
    // Even with a stale price: a defaulted line owes nothing, so no valuation is needed.
    env.warp(MAX_PRICE_AGE + 1);
    let before = env.balance(&b_sol);
    assert_ok(env.withdraw_collateral_of(&b.borrower, &b_sol, &b.line, &sol, left));
    assert_eq!(env.balance(&b_sol) - before, left);
    assert_ok(env.close_line(&council, &b.line));
    println!("line B: debt {debt}, seized {seized} lamports, returned {left}");
}

/// Senior requests fill pro rata from liquidity above the buffer; the unfilled
/// part rolls into the next epoch.
#[test]
fn epoch_fill_pro_rata_with_partial_fills_rolling() {
    let mut env = Env::new();
    let (_f, _) = env.fund(3_000 * USDC, 0);
    let (alice, a_usdc) = env.user(4_000 * USDC);
    let (bob, b_usdc) = env.user(2_000 * USDC);
    assert_ok(env.deposit(&alice, &a_usdc, 0, 4_000 * USDC));
    assert_ok(env.deposit(&bob, &b_usdc, 0, 2_000 * USDC));
    // A fully collateralised 6,000 draw leaves 3,000 cash against ~9,000 of value.
    let l = env.active_line(6_000 * USDC, |p| p.limit = 6_000 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 6_000 * USDC));

    // Epoch 0: Alice 3,000, Bob 1,000.
    assert_ok(env.request_redeem(&alice, 3_000 * USDC));
    assert_ok(env.request_redeem(&bob, 1_000 * USDC));
    assert_eq!(env.pool_state().queued_shares, 4_000 * USDC);
    assert_eq!(env.balance(&env.senior_escrow), 4_000 * USDC);
    assert_eq!(env.shares_of(&alice.pubkey(), 0), 1_000 * USDC);
    // Too early to process, and nothing to claim yet.
    assert_err(env.process_epoch(), E::EpochNotEnded);
    assert_err(env.claim_redeem(&alice, &a_usdc), E::NothingToClaim);

    let m = env.end_epoch();
    assert_eq!(event_count(&m), 1);
    let e0 = env.epoch_state(0);
    let p = env.pool_state();
    assert_eq!(p.epoch_id, 1);
    assert_eq!(e0.requested_shares, 4_000 * USDC);
    // ~1,941 of liquidity: under half the queue.
    assert!(e0.filled_shares > 1_900 * USDC && e0.filled_shares < 2_000 * USDC);
    assert_eq!(p.queued_shares, 4_000 * USDC - e0.filled_shares);
    assert_eq!(env.balance(&env.senior_escrow), p.queued_shares);
    assert_eq!(p.pending_payouts, e0.payout);
    assert_eq!(env.supply(&env.senior), 6_000 * USDC - e0.filled_shares);

    // Alice settles epoch 0: 3/4 of the fill.
    let before = env.balance(&a_usdc);
    assert_ok(env.claim_redeem(&alice, &a_usdc));
    let a_paid0 = env.balance(&a_usdc) - before;
    let a_fill0 = 3_000 * USDC * e0.filled_shares / e0.requested_shares;
    assert_eq!(
        a_paid0,
        (a_fill0 as u128 * e0.payout as u128 / e0.filled_shares as u128) as u64
    );
    let r = env.request_state(&alice.pubkey());
    assert_eq!(r.epoch, 1);
    assert!(r.shares > 1_500 * USDC && r.shares < 1_600 * USDC);
    // Settled, Alice may add to (or take from) the open epoch.
    assert_ok(env.request_redeem(&alice, 500 * USDC));
    assert_ok(env.cancel_redeem(&alice, 500 * USDC));
    // Bob has not settled epoch 0, so he cannot add yet.
    assert_err(env.request_redeem(&bob, 100 * USDC), E::SettleRequestFirst);
    assert_err(env.cancel_redeem(&bob, 100 * USDC), E::SettleRequestFirst);

    // The borrower repays; epoch 1 fills everything still queued.
    env.mint_usdc(&l.wallet_usdc, 100 * USDC);
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 6_100 * USDC));
    env.end_epoch();
    let e1 = env.epoch_state(1);
    assert_eq!(e1.filled_shares, e1.requested_shares);
    assert_eq!(env.pool_state().queued_shares, 0);
    assert_eq!(env.balance(&env.senior_escrow), 0);

    // Epochs must be passed in order, starting at the request's own epoch.
    let (e0p, e1p) = (env.epoch_pda(0), env.epoch_pda(1));
    assert_err(
        env.claim_redeem_with(&bob, &b_usdc, Some(e1p), vec![], 0),
        E::InvalidEpoch,
    );
    assert_err(
        env.claim_redeem_with(&bob, &b_usdc, None, vec![e1p, e0p], 0),
        E::InvalidEpoch,
    );
    // Bob settles both epochs in one claim and his request closes.
    let before = env.balance(&b_usdc);
    assert_ok(env.claim_redeem(&bob, &b_usdc));
    let b_paid = env.balance(&b_usdc) - before;
    assert!(!env.exists(&env.request_pda(&bob.pubkey())));
    let b_fill0 = 1_000 * USDC * e0.filled_shares / e0.requested_shares;
    let b_pay0 = (b_fill0 as u128 * e0.payout as u128 / e0.filled_shares as u128) as u64;
    assert!(b_paid > b_pay0 && b_paid > 1_000 * USDC);
    // Pro rata: Bob's epoch-0 fill is a third of Alice's.
    assert!(a_fill0.abs_diff(3 * b_fill0) <= 3);
    let before = env.balance(&a_usdc);
    assert_ok(env.claim_redeem(&alice, &a_usdc));
    let a_paid = a_paid0 + env.balance(&a_usdc) - before;
    assert!(a_paid > 3_000 * USDC);
    // Payouts never exceed what was set aside (dust may remain).
    assert!(env.pool_state().pending_payouts < 10);
    // Empty epochs roll the clock without an account.
    env.end_epoch();
    assert!(!env.exists(&env.epoch_pda(2)));
    assert_eq!(env.pool_state().epoch_id, 3);
    println!("alice paid {a_paid} for 3,000; bob paid {b_paid} for 1,000");
}

/// Fender deposits lock for `fender_lockup`; Fender redemptions only inside
/// windows, keeping the Fender minimum and committed Senior requests covered.
#[test]
fn fender_lockup_and_windows() {
    let mut env = Env::with(anchor_spl::token::ID, &[], |p| {
        p.fender_lockup = 300;
        p.window_period = 3_600;
        p.window_length = 600;
    });
    let (lender, l_usdc) = env.user(10_000 * USDC);
    assert_ok(env.deposit(&lender, &l_usdc, 1, 3_000 * USDC));
    // Shares sit in escrow until the lockup ends.
    assert_eq!(env.shares_of(&lender.pubkey(), 1), 0);
    assert_eq!(env.balance(&env.fender_escrow), 3_000 * USDC);
    let lock = env.lock_state(&lender.pubkey());
    assert_eq!(
        (lock.locked_shares, lock.unlock_at),
        (3_000 * USDC, env.now() + 300)
    );
    assert_err(env.unlock_fender(&lender), E::FenderLocked);
    // Another deposit adds to the lock and restarts the clock.
    env.warp(200);
    assert_ok(env.deposit(&lender, &l_usdc, 1, 500 * USDC));
    let lock = env.lock_state(&lender.pubkey());
    assert_eq!(
        (lock.locked_shares, lock.unlock_at),
        (3_500 * USDC, env.now() + 300)
    );
    env.warp(299);
    assert_err(env.unlock_fender(&lender), E::FenderLocked);
    env.warp(1);
    assert_ok(env.unlock_fender(&lender));
    assert_eq!(env.shares_of(&lender.pubkey(), 1), 3_500 * USDC);
    assert!(!env.exists(&env.lock_pda(&lender.pubkey())));
    // Senior is never locked.
    assert_ok(env.deposit(&lender, &l_usdc, 0, 4_000 * USDC));
    assert_eq!(env.shares_of(&lender.pubkey(), 0), 4_000 * USDC);

    // t = T0 + 500: inside the first window [0, 600).
    assert_ok(env.redeem(&lender, &l_usdc, 1, 100 * USDC));
    env.warp(100);
    assert_err(
        env.redeem(&lender, &l_usdc, 1, 100 * USDC),
        E::RedemptionWindowClosed,
    );

    // Next window opens at T0 + 3,600. Meanwhile a line draws most of the cash
    // and Senior queues all 4,000 of its shares.
    let l = env.active_line(4_000 * USDC, |p| p.limit = 4_000 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 4_000 * USDC));
    assert_ok(env.request_redeem(&lender, 4_000 * USDC));
    let now = env.now();
    env.warp(T0 + 3_600 - now);
    // The Fender minimum binds: 3,400 Fender of ~7,400 is 46%; a 2,500 exit
    // would leave 900 of 4,900 (18%).
    assert_err(
        env.redeem(&lender, &l_usdc, 1, 2_500 * USDC),
        E::SubordinationBreached,
    );
    // The epoch fills the ~2,694 above the buffer; the ~1,306 left rolls over,
    // committed (no longer cancellable).
    env.end_epoch();
    let p = env.pool_state();
    assert!(p.queued_shares > 1_250 * USDC && p.queued_shares < 1_350 * USDC);
    assert_eq!(p.cancellable_shares, 0);
    // A 2,000 repayment puts ~2,353 above the buffer. ~1,306 of it is owed to the
    // committed Senior queue, so a 1,500 Fender exit would eat into it.
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 2_000 * USDC));
    assert_err(
        env.redeem(&lender, &l_usdc, 1, 1_500 * USDC),
        E::SeniorQueueFirst,
    );
    assert_ok(env.redeem(&lender, &l_usdc, 1, 1_000 * USDC));
}

/// Borrower applications: request, approve (timelocked like open_line), reject, close.
#[test]
fn request_approve_reject_close_line() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let council = env.authority.insecure_clone();
    let (borrower, b_usdc) = env.user(5_000 * USDC);
    let (wallet, w_usdc) = env.user(0);

    // Terms are validated up front.
    let mut bad = env.line_terms(wallet.pubkey());
    bad.call_collateral_bps = 4_000;
    let (r, _) = env.request_line(&borrower, bad);
    assert_err(r, E::InvalidParams);

    let mut terms = env.line_terms(wallet.pubkey());
    terms.limit = 2_000 * USDC;
    terms.label = label("Desk Alder");
    let (r, app) = env.request_line(&borrower, terms);
    assert_eq!(event_count(&assert_ok(r)), 1);
    let a = env.application_state(&app);
    assert_eq!(
        (a.borrower, a.id, a.status),
        (borrower.pubkey(), 0, ApplicationStatus::Pending)
    );
    assert_eq!(a.terms, terms);
    assert_eq!(env.pool_state().application_count, 1);

    // Only the council decides.
    let (r, _) = env.approve_line(&borrower, &app);
    assert_err(r, E::Unauthorized);
    assert_err(
        env.reject_line(&env.harbor.insecure_clone(), &app),
        E::Unauthorized,
    );

    let (r, line) = env.approve_line(&council, &app);
    assert_ok(r);
    let a = env.application_state(&app);
    assert_eq!(
        (a.status, a.line, a.decided_at),
        (ApplicationStatus::Approved, line, env.now())
    );
    let s = env.line_state(&line);
    assert_eq!(
        (s.state, s.borrower, s.draw_wallet),
        (LineState::Approved, borrower.pubkey(), wallet.pubkey())
    );
    assert_eq!((s.limit, s.application), (2_000 * USDC, app));
    assert_eq!(&s.label[..10], b"Desk Alder");
    // Approval is timelocked exactly like open_line.
    assert_eq!(s.activates_at, env.now() + LOOSEN_TIMELOCK);
    assert_err(env.activate(&line), E::TimelockNotElapsed);
    // Decided once.
    let (r, _) = env.approve_line(&council, &app);
    assert_err(r, E::ApplicationNotPending);
    assert_err(env.reject_line(&council, &app), E::ApplicationNotPending);

    // A second application is rejected.
    let (r, app2) = env.request_line(&borrower, env.line_terms(wallet.pubkey()));
    assert_ok(r);
    assert_ok(env.reject_line(&council, &app2));
    assert_eq!(
        env.application_state(&app2).status,
        ApplicationStatus::Rejected
    );
    let (r, _) = env.approve_line(&council, &app2);
    assert_err(r, E::ApplicationNotPending);

    // Run the approved line, then close it.
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.activate(&line));
    assert_ok(env.post_collateral(&borrower, &b_usdc, &line, 700 * USDC));
    assert_ok(env.attest(&line, 10_000 * USDC));
    assert_ok(env.draw(&borrower, &line, &w_usdc, 2_000 * USDC));
    assert_err(env.close_line(&borrower, &line), E::LineNotEmpty);
    env.mint_usdc(&w_usdc, 10 * USDC);
    assert_ok(env.repay(&wallet, &w_usdc, &line, 3_000 * USDC));
    // Collateral still held.
    assert_err(env.close_line(&borrower, &line), E::LineNotEmpty);
    assert_ok(env.withdraw_collateral(&borrower, &b_usdc, &line, 700 * USDC));
    let s = stranger(&mut env);
    assert_err(env.close_line(&s, &line), E::Unauthorized);
    let m = assert_ok(env.close_line(&borrower, &line));
    assert_eq!(event_count(&m), 1);
    assert_eq!(env.line_state(&line).state, LineState::Closed);
    assert_err(env.close_line(&borrower, &line), E::InvalidState);
    // A closed line takes nothing.
    assert_err(
        env.post_collateral(&borrower, &b_usdc, &line, USDC),
        E::InvalidState,
    );

    // The council can close an approved line before it activates.
    let other = env.open_line_with(0, |_| {});
    assert_ok(env.close_line(&council, &other.line));
    assert_eq!(env.line_state(&other.line).state, LineState::Closed);
}

/// Covenant edits are PendingChanges, checked again when they execute. Changes
/// on one line run one at a time: executing one bumps the line's version, so
/// every other change queued on the line before it is stale.
#[test]
fn covenant_edits_are_timelocked() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let council = env.authority.insecure_clone();
    let l = env.active_line(1_000 * USDC, |_| {});
    let maturity = env.now() + 2 * 365 * DAY;
    let edits = [
        (ChangeKind::SetMinCollateral, 5_000),
        (ChangeKind::SetMinEquity, 2_000 * USDC),
        (ChangeKind::SetMaturity, maturity as u64),
        (ChangeKind::SetRate, 900),
    ];
    let mut changes = vec![];
    for (kind, value) in edits {
        let (r, c) = env.queue_change(&council, &l.line, kind, value);
        assert_ok(r);
        assert_eq!(env.change_state(&c).version, 0);
        changes.push(c);
    }
    // Invalid edits are refused at queue time.
    for (kind, value) in [
        (ChangeKind::SetMinCollateral, 2_000), // below the 30% call ratio
        (ChangeKind::SetCallCollateral, 4_000), // above the 35% minimum
        (ChangeKind::SetMaturity, 1),
        (ChangeKind::SetRate, 10_001),
    ] {
        let (r, _) = env.queue_change(&council, &l.line, kind, value);
        assert_err(r, E::InvalidParams);
    }
    // Nothing changes before the timelock.
    for c in &changes {
        assert_err(env.execute_change(&l.line, c), E::TimelockNotElapsed);
    }
    env.warp(LOOSEN_TIMELOCK);
    // The first to execute wins; the others were queued at the old version.
    assert_ok(env.execute_change(&l.line, &changes[0]));
    assert_eq!(env.line_state(&l.line).version, 1);
    for c in &changes[1..] {
        assert_err(env.execute_change(&l.line, c), E::ChangeStale);
    }
    // Queued again one after another, they all apply. A call ratio of 34% is
    // valid once the minimum is 50%.
    for (kind, value) in edits[1..]
        .iter()
        .copied()
        .chain([(ChangeKind::SetCallCollateral, 3_400)])
    {
        env.timelocked(&l.line, kind, value);
    }
    let s = env.line_state(&l.line);
    assert_eq!(
        (
            s.min_collateral_bps,
            s.call_collateral_bps,
            s.min_equity,
            s.maturity,
            s.rate_bps
        ),
        (5_000, 3_400, 2_000 * USDC, maturity, 900)
    );
    // 1,000 collateral now supports at most 2,000 of debt at 50% (limit 1,000 anyway).
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 1_000 * USDC));

    // A pair queued together: once the minimum moves down to 34%, the call raise
    // to 50% (valid against the old minimum) is stale and never executes.
    let (r, min_down) = env.queue_change(&council, &l.line, ChangeKind::SetMinCollateral, 3_400);
    assert_ok(r);
    let (r, call_up) = env.queue_change(&council, &l.line, ChangeKind::SetCallCollateral, 5_000);
    assert_ok(r);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&l.line, &min_down));
    assert_err(env.execute_change(&l.line, &call_up), E::ChangeStale);
    assert_eq!(env.line_state(&l.line).call_collateral_bps, 3_400);
}

/// A second stablecoin as par collateral (it goes to a recovery vault on default,
/// and its sale needs no price account), and the four-asset limit per line.
#[test]
fn par_collateral_in_another_stable_and_position_limit() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let council = env.authority.insecure_clone();
    // Test USDG on Token-2022, at par with a 1% haircut (listed through AllowPar
    // and EnableAsset, both timelocked).
    let usdg = env.create_mint_2022(6, &[]);
    env.list_asset(&usdg, [0; 32], 100, 10_000);
    let l = env.active_line(0, |p| p.limit = 2_000 * USDC);
    let b_usdg = env.ata(&l.borrower.pubkey(), &usdg);
    env.mint_to(&usdg, &b_usdg, 2_000 * USDC);
    assert_ok(env.post_collateral_of(&l.borrower, &b_usdg, &l.line, &usdg, 1_000 * USDC));
    assert_eq!(env.line_state(&l.line).collateral_value, 990 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 2_000 * USDC));

    // Fill the other three slots, then a fifth asset does not fit.
    let mut mints = vec![];
    for _ in 0..4 {
        let m = env.create_mint(6);
        env.list_asset(&m, [0; 32], 0, 10_000);
        let a = env.ata(&l.borrower.pubkey(), &m);
        env.mint_to(&m, &a, 10 * USDC);
        mints.push((m, a));
    }
    for (m, a) in mints.iter().take(3) {
        assert_ok(env.post_collateral_of(&l.borrower, a, &l.line, m, USDC));
    }
    let (m5, a5) = mints[3];
    assert_err(
        env.post_collateral_of(&l.borrower, &a5, &l.line, &m5, USDC),
        E::TooManyPositions,
    );
    assert_eq!(env.line_state(&l.line).collateral_value, 993 * USDC);

    // The Harbormaster cuts USDG to 20% of par (an immediate tightening): 203 of value
    // against ~2,000 of debt. Called, delinquent, defaulted: each asset goes to its
    // recovery vault at its haircut value.
    assert_ok(env.tighten_asset(&env.harbor.insecure_clone(), &usdg, RAISE_HAIRCUT, 8_000));
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Called);
    env.warp(CURE_WINDOW + 1);
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Delinquent);
    assert_ok(env.declare_default(&council, &l.line));
    let recovery = env.recovery_pda(&usdg);
    assert_eq!(env.owner_of(&recovery), token_2022::ID);
    assert_eq!(env.balance(&recovery), 1_000 * USDC);
    assert_eq!(env.pool_state().recovery_value, 200 * USDC + 3 * USDC);
    // Sold at par to the council: no price account, floor 200.
    let auth = council.pubkey();
    let usdc = env.usdc;
    let auth_usdc = env.ata(&auth, &usdc);
    env.mint_usdc(&auth_usdc, 1_000 * USDC);
    let auth_usdg = env.ata(&auth, &usdg);
    assert_err(
        env.record_recovery(&usdg, &auth_usdg, &auth_usdc, 1_000 * USDC, 199 * USDC),
        E::ProceedsBelowFloor,
    );
    let (pv, _, _) = env.values();
    assert_ok(env.record_recovery(&usdg, &auth_usdg, &auth_usdc, 1_000 * USDC, 1_000 * USDC));
    assert_eq!(env.balance(&auth_usdg), 1_000 * USDC);
    assert_eq!(env.pool_state().recovery_value, 3 * USDC);
    // Selling above book is a gain for the pool.
    let (pv2, _, _) = env.values();
    assert_eq!(pv2, pv + 800 * USDC);
}
