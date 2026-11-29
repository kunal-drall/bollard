//! Bollard program tests (LiteSVM). Build first: `anchor build`, then `cargo test -p bollard`.

mod common;

use anchor_lang::solana_program::system_instruction;
use bollard::{
    error::BollardError as E, ChangeKind, FreezeReason, LineState, MEMO_PROGRAM_ID,
    MEMO_V1_PROGRAM_ID,
};
use common::sha256::{hex, sha256};
use common::*;
use solana_keypair::Keypair;
use solana_signer::Signer;

const FREEZE: u8 = 0;
const CUT_FACTOR: u8 = 1;
const MARGIN_CALL: u8 = 2;

#[test]
fn pool_init() {
    let mut env = Env::new();
    let p = env.pool_state();
    assert_eq!(p.authority, env.authority.pubkey());
    assert_eq!(p.guardian, env.guardian.pubkey());
    assert_eq!(p.harbormaster, env.harbor.pubkey());
    assert_eq!(p.usdc_mint, env.usdc);
    assert_eq!(p.cash_vault, env.cash);
    assert_eq!(p.senior_mint, env.senior);
    assert_eq!(p.fender_mint, env.fender);
    assert_eq!(p.senior_target_bps, SENIOR_TARGET_BPS);
    assert_eq!(p.protocol_fee_bps, PROTOCOL_FEE_BPS);
    assert_eq!(p.buffer_bps, BUFFER_BPS);
    assert_eq!(p.min_fender_bps, MIN_FENDER_BPS);
    assert_eq!(p.max_attestation_age, MAX_ATTESTATION_AGE);
    assert_eq!(p.loosen_timelock, LOOSEN_TIMELOCK);
    assert_eq!(p.cure_window, CURE_WINDOW);
    assert_eq!(p.senior_last_accrual, T0);
    assert_eq!((p.line_count, p.change_count), (0, 0));
    assert!(!p.paused_deposits && !p.paused_draws);

    // Cash vault: USDC token account owned by the pool.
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

    // Cannot initialize the same pool twice.
    let usdc = env.usdc;
    assert!(env.init_pool(usdc).is_err());

    // USDC mint must have 6 decimals.
    let mut env2 = Env::bare();
    let nine = env2.create_mint(9);
    assert_err(env2.init_pool(nine), E::WrongMint);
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

    // Senior redeems at NAV (claim accrues at 7% APR).
    env.warp(30 * DAY);
    let before = env.balance(&l_usdc);
    assert_ok(env.redeem(&lender, &l_usdc, 0, 1_000 * USDC));
    let paid = env.balance(&l_usdc) - before;
    let expected = 1_000 * USDC + interest(1_000 * USDC, SENIOR_TARGET_BPS, 30 * DAY);
    assert!(
        paid >= expected - 1 && paid <= expected,
        "senior payout {paid} vs {expected}"
    );
    println!("senior 1,000 redeemed after 30 days for {paid} base units");

    // Guardian may pause deposits but never unpause; the authority can do both.
    assert_ok(env.set_paused(&env.guardian.insecure_clone(), true, false));
    assert_err(env.deposit(&lender, &l_usdc, 1, USDC), E::DepositsPaused);
    assert_ok(env.set_paused(&env.guardian.insecure_clone(), false, false));
    assert!(env.pool_state().paused_deposits);
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    assert_err(env.set_paused(&stranger, false, false), E::Unauthorized);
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

    // Collateral: 35% of a full draw.
    assert_ok(env.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, 1_050 * USDC));
    assert_eq!(env.balance(&l.vault), 1_050 * USDC);
    assert_eq!(env.line_state(&l.line).collateral, 1_050 * USDC);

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
    // Only the draw wallet may receive, and only the borrower may draw.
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

    // Council withdraws protocol fees to its own USDC account.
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
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    assert_err(
        env.tighten(&stranger, &l.line, CUT_FACTOR, 5_000),
        E::Unauthorized,
    );
    let ixs = env.attest_ixs(&stranger.pubkey(), &l.line, 1);
    assert_err(
        env.exec(ixs, vec![stranger.insecure_clone()]),
        E::Unauthorized,
    );

    // The Council can restore (nonce-guarded) and can tighten too.
    assert_ok(env.council_restore(&council, &l.line));
    let s = env.line_state(&l.line);
    assert_eq!(
        (s.state, s.frozen_by, s.avail_factor_bps),
        (LineState::Active, FreezeReason::None, 10_000)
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

    // Stale: crank freezes with StaleData.
    env.warp(MAX_ATTESTATION_AGE + 1);
    let m = assert_ok(env.crank(&l.line));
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
    let unsecured = s.principal + s.interest_owed - s.collateral;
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

    // Default: collateral swept to cash, debt written off, booked loss released.
    let cash_before = env.balance(&env.cash);
    let m = assert_ok(env.declare_default(&env.authority.insecure_clone(), &l.line));
    assert_eq!(event_count(&m), 2);
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Defaulted);
    assert_eq!(
        (s.principal, s.interest_owed, s.collateral, s.booked_loss),
        (0, 0, 0, 0)
    );
    assert_eq!(env.balance(&l.vault), 0);
    assert_eq!(env.balance(&env.cash), cash_before + 1_050 * USDC);
    let p = env.pool_state();
    assert_eq!(
        (
            p.total_principal_out,
            p.interest_receivable,
            p.expected_loss
        ),
        (0, 0, 0)
    );
    let (pv, senior_value, fender_value) = env.values();
    assert_eq!(pv, 8_050 * USDC);
    assert_eq!(senior_value, p.senior_claim);

    // Senior exits whole, with its accrued yield; Fender takes the loss.
    let before = env.balance(&l_usdc);
    let senior_shares = env.shares_of(&lender.pubkey(), 0);
    assert_ok(env.redeem(&lender, &l_usdc, 0, senior_shares));
    let senior_paid = env.balance(&l_usdc) - before;
    assert!(senior_paid >= 8_000 * USDC);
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
    assert_eq!(s.booked_loss, s.principal + s.interest_owed - s.collateral);
    assert_eq!(env.pool_state().expected_loss, s.booked_loss);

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
        (c.kind, c.value, c.eta, c.executed),
        (
            ChangeKind::RaiseLimit,
            2_000 * USDC,
            env.now() + LOOSEN_TIMELOCK,
            false
        )
    );
    assert_eq!(c.line, l.line);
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

    // AdvanceNonceAccount first, then an authority instruction: rejected.
    let i = env.set_paused_ix(&council.pubkey(), true, true);
    let r = env.exec(vec![advance(), i], vec![council.insecure_clone()]);
    assert_err(r, E::DurableNonceForbidden);

    let (i, _) = env.queue_change_ix(
        &council.pubkey(),
        &l.line,
        ChangeKind::RaiseLimit,
        5_000 * USDC,
    );
    assert_err(
        env.exec(vec![advance(), i], vec![council.insecure_clone()]),
        E::DurableNonceForbidden,
    );

    assert_ok(env.tighten(&council, &l.line, FREEZE, 0));
    let i = env.council_restore_ix(&council.pubkey(), &l.line);
    assert_err(
        env.exec(vec![advance(), i], vec![council.insecure_clone()]),
        E::DurableNonceForbidden,
    );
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
    assert_err(
        env.exec(vec![advance(), i], vec![council.insecure_clone()]),
        E::DurableNonceForbidden,
    );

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
    assert_eq!(env.line_state(&l.line).collateral, 701 * USDC);
    assert_eq!(env.balance(&l.vault), 701 * USDC);
}

#[test]
fn redeem_respects_cash_buffer_while_lines_are_drawn() {
    let mut env = Env::new();
    let (lender, l_usdc) = env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(2_000 * USDC, |p| p.limit = 6_000 * USDC);
    // Fully collateralised draw, cash 10,000 -> 5,000.
    assert_ok(env.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, 4_000 * USDC));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 5_000 * USDC));
    // Buffer after redeeming x: (10,000 - x) * 15%; cash after 5,000 - x.
    // x = 4,000 leaves 1,000 cash vs 900 buffer: allowed. x = 4,200 leaves 800 vs 870: not.
    assert_err(
        env.redeem(&lender, &l_usdc, 0, 4_200 * USDC),
        E::BelowCashBuffer,
    );
    assert_ok(env.redeem(&lender, &l_usdc, 0, 4_000 * USDC));
}

#[test]
fn compute_units_fit_default_budget() {
    let mut env = Env::bare();
    let usdc = env.usdc;
    let mut cu = vec![(
        "initialize_pool",
        assert_ok(env.init_pool(usdc)).compute_units_consumed,
    )];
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
    let (wallet, w_usdc) = env.user(0);
    let mut params = env.line_params(borrower.pubkey(), wallet.pubkey());
    params.limit = 3_000 * USDC;
    let (i, line, _) = env.open_line_ix(params);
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
        "post_collateral",
        assert_ok(env.post_collateral(&borrower, &b_usdc, &line, 1_050 * USDC))
            .compute_units_consumed,
    ));
    cu.push((
        "post_attestation",
        assert_ok(env.attest(&line, 10_000 * USDC)).compute_units_consumed,
    ));
    cu.push((
        "draw",
        assert_ok(env.draw(&borrower, &line, &w_usdc, 3_000 * USDC)).compute_units_consumed,
    ));
    env.warp(DAY);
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
    cu.push(("crank", assert_ok(env.crank(&line)).compute_units_consumed));
    cu.push((
        "declare_default",
        assert_ok(env.declare_default(&env.authority.insecure_clone(), &line))
            .compute_units_consumed,
    ));
    cu.push((
        "redeem",
        assert_ok(env.redeem(&lender, &l_usdc, 0, 1_000 * USDC)).compute_units_consumed,
    ));
    for (name, units) in &cu {
        println!("{name:<28} {units:>7} CU");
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
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    for t in [0, 1] {
        assert_err(
            env.set_share_metadata(&stranger, t, "Fake", "FAKE", "https://example.com"),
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
    assert!(env
        .svm
        .get_account(&Env::metadata_pda(&senior))
        .map_or(true, |a| a.lamports == 0));

    // Create both.
    let meta = assert_ok(env.set_share_metadata(
        &council,
        0,
        "Bollard Senior USDC",
        "blUSDC",
        "https://bollard.credit/tokens/blusdc.json",
    ));
    assert!(event_count(&meta) >= 1);
    println!(
        "set_share_metadata (create) {} CU",
        meta.compute_units_consumed
    );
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
    assert_eq!(
        env.token_metadata(&fender),
        (
            council.pubkey(),
            fender,
            "Bollard Fender USDC".to_string(),
            "bfUSDC".to_string(),
            "https://bollard.credit/tokens/bfusdc.json".to_string()
        )
    );

    // Calling again updates in place.
    let meta = assert_ok(env.set_share_metadata(
        &council,
        0,
        "Bollard Senior",
        "blUSD",
        "https://bollard.credit/tokens/blusdc-v2.json",
    ));
    println!(
        "set_share_metadata (update) {} CU",
        meta.compute_units_consumed
    );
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
    // Others still cannot update it.
    assert_err(
        env.set_share_metadata(&stranger, 0, "Fake", "FAKE", ""),
        E::Unauthorized,
    );
    // The mint authority is still the pool, and pool state is untouched.
    let mint_acc = env.svm.get_account(&senior).unwrap();
    assert_eq!(&mint_acc.data[4..36], env.pool.as_ref());
}
