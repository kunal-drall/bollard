//! Regression tests for the bollard_v2 security reviews of 29 Nov 2026. Each test
//! replays a review's proof of concept and asserts that the attack now fails:
//! `f1`-`f8` for the eight findings of the first review, `r2a`-`r2f` for the
//! six findings (A-F) of the second. Build first: `anchor build -p bollard_v2 --ignore-keys`.

mod common;

use anchor_lang::prelude::Pubkey;
use bollard_v2::{
    error::BollardError as E, ChangeKind, LineState, MAX_HAIRCUT_BPS, MIN_ASSET_WEIGHT_BPS,
    ROLE_GUARDIAN, ROLE_HARBORMASTER,
};
use common::*;
use solana_keypair::Keypair;
use solana_signer::Signer;

const RAISE_HAIRCUT: u8 = 0;
const LOWER_MAX_SHARE: u8 = 1;
const DISABLE: u8 = 2;
const FREEZE: u8 = 0;
const CUT_FACTOR: u8 = 1;
const SOL_150: i64 = 15_000_000_000;
const SOL_30: i64 = 3_000_000_000;

/// What `shares` of Fender are worth at today's NAV.
fn worth(env: &Env, shares: u64) -> u64 {
    let (_, _, fv) = env.values();
    let supply = env.supply(&env.fender);
    (shares as u128 * fv as u128 / supply as u128) as u64
}

fn spl_transfer(env: &Env, from: &Pubkey, to: &Pubkey, auth: &Pubkey, amount: u64) -> anchor_lang::solana_program::instruction::Instruction {
    anchor_spl::token::spl_token::instruction::transfer_checked(
        &anchor_spl::token::ID,
        from,
        &env.usdc,
        to,
        auth,
        &[],
        amount,
        6,
    )
    .unwrap()
}

/// Finding 1: an immediate tightening (disable, or a 100% haircut) zeroed both
/// the seizure booking and the sale floor, so all collateral could be seized and
/// sold for 0. Now disabling keeps the asset's value, haircuts stop at 90%, the
/// seizure is booked at a positive value, and the floor uses the seizure haircut.
#[test]
fn f1_tightening_cannot_zero_an_asset_or_its_sale_floor() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let council = env.authority.insecure_clone();
    let harbor = env.harbor.insecure_clone();
    // 50 SOL ($7,500 market, $6,000 haircut value) against a 1,000 draw.
    let l = env.active_line(0, |p| p.limit = 1_000 * USDC);
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 50 * SOL);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 50 * SOL));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 1_000 * USDC));

    // Disabling no longer zeroes the asset: the line stays Active at full value
    // and cannot be pushed into default.
    assert_ok(env.tighten_asset(&harbor, &sol, DISABLE, 0));
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.crank(&l.line));
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Active);
    assert_eq!(s.collateral_value, 6_000 * USDC);
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Active);
    assert_err(env.declare_default(&council, &l.line), E::InvalidState);

    // A 100% haircut is rejected; the cap is 90%.
    assert_err(
        env.tighten_asset(&harbor, &sol, RAISE_HAIRCUT, 10_000),
        E::InvalidParams,
    );
    assert_err(
        env.tighten_asset(&harbor, &sol, RAISE_HAIRCUT, MAX_HAIRCUT_BPS + 1),
        E::InvalidParams,
    );

    // A genuine collapse to $5 (value 200 < 30% of 1,000) defaults the line.
    let sol_5 = 500_000_000;
    env.set_price(&sol, SOL_FEED, sol_5);
    assert_ok(env.crank(&l.line));
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, sol_5);
    assert_ok(env.crank(&l.line));
    assert_eq!(env.line_state(&l.line).state, LineState::Delinquent);
    assert_ok(env.declare_default(&council, &l.line));
    // Seized at the oracle value with the haircut in force (20%), even though disabled.
    let a = env.asset_state(&sol);
    assert_eq!(
        (a.recovery_amount, a.recovery_value, a.recovery_haircut_bps),
        (50 * SOL, 200 * USDC, 2_000)
    );

    // Tightening after the seizure does not cheapen the sale: the floor uses the
    // seizure haircut, and 0 (or anything below 200) is refused.
    assert_ok(env.tighten_asset(&harbor, &sol, RAISE_HAIRCUT, MAX_HAIRCUT_BPS));
    let auth = council.pubkey();
    let usdc = env.usdc;
    let auth_usdc = env.ata(&auth, &usdc);
    env.mint_usdc(&auth_usdc, 1_000 * USDC);
    let auth_sol = env.ata(&auth, &sol);
    env.set_price(&sol, SOL_FEED, sol_5);
    assert_err(
        env.record_recovery(&sol, &auth_sol, &auth_usdc, 50 * SOL, 0),
        E::ProceedsBelowFloor,
    );
    assert_err(
        env.record_recovery(&sol, &auth_sol, &auth_usdc, 50 * SOL, 200 * USDC - 1),
        E::ProceedsBelowFloor,
    );
    assert_ok(env.record_recovery(&sol, &auth_sol, &auth_usdc, 50 * SOL, 200 * USDC));
    assert_eq!(env.balance(&auth_sol), 50 * SOL);
}

/// Finding 2: add_collateral_asset was immediate and `feed_id = 0` priced any
/// mint at par, so the council could list junk and a colluding borrower could
/// swap real collateral for it and draw past the Fender cover in one block.
#[test]
fn f2_listing_an_asset_is_timelocked_and_par_needs_allow_par() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let council = env.authority.insecure_clone();
    let l = env.active_line(1_050 * USDC, |p| p.limit = 3_000 * USDC);
    let junk = env.create_mint(6);
    assert_ok(env.add_asset(&junk, [0; 32], 0, 10_000));
    // Registered disabled: it cannot be posted.
    assert!(!env.asset_state(&junk).enabled);
    let b_junk = env.ata(&l.borrower.pubkey(), &junk);
    env.mint_to(&junk, &b_junk, 1_000_000 * USDC);
    assert_err(
        env.post_collateral_of(&l.borrower, &b_junk, &l.line, &junk, 1_000_000 * USDC),
        E::AssetDisabled,
    );
    // Enabling a par mint other than the stable needs an executed AllowPar first.
    let asset = env.asset_pda(&junk);
    let (r, _) = env.queue_change(&council, &asset, ChangeKind::EnableAsset, 0);
    assert_err(r, E::ParNotAllowed);
    let (r, allow) = env.queue_change(&council, &asset, ChangeKind::AllowPar, 0);
    assert_ok(r);
    assert_err(env.execute_change(&asset, &allow), E::TimelockNotElapsed);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&asset, &allow));
    assert!(env.asset_state(&junk).par_allowed);
    // ... and then its own timelocked EnableAsset: two public delays in all.
    let (r, enable) = env.queue_change(&council, &asset, ChangeKind::EnableAsset, 0);
    assert_ok(r);
    assert_err(env.execute_change(&asset, &enable), E::TimelockNotElapsed);
    assert_err(
        env.post_collateral_of(&l.borrower, &b_junk, &l.line, &junk, 1_000_000 * USDC),
        E::AssetDisabled,
    );
    // The same-block swap fails: with the real collateral withdrawn and the junk
    // refused, the line has nothing to draw against.
    assert_ok(env.withdraw_collateral(&l.borrower, &l.borrower_usdc, &l.line, 1_050 * USDC));
    assert_err(
        env.draw(&l.borrower, &l.line, &l.wallet_usdc, 3_000 * USDC),
        E::InsufficientCollateral,
    );
    // An oracle-priced asset also starts disabled.
    let sol = env.native_mint();
    assert_ok(env.add_asset(&sol, SOL_FEED, 2_000, 10_000));
    assert!(!env.asset_state(&sol).enabled);
    // The pool's own stable is the one asset listed at once (at par).
    assert!(env.asset_state(&env.usdc.clone()).enabled);
}

/// Finding 3: seized collateral was never re-marked, so NAV kept the
/// default-time value after a collapse and the first Fender redeemer took the
/// hole out of the others. `mark_recovery` (permissionless) fixes the mark.
#[test]
fn f3_mark_recovery_lowers_stale_recovery_value() {
    let mut env = Env::new();
    let (lender, l_usdc) = env.fund(2_000 * USDC, 0);
    let (other, o_usdc) = env.user(2_000 * USDC);
    assert_ok(env.deposit(&other, &o_usdc, 1, 2_000 * USDC));
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let council = env.authority.insecure_clone();
    let l = env.active_line(0, |p| p.limit = 2_000 * USDC);
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 10 * SOL));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 2_000 * USDC));
    let sol_50 = 5_000_000_000;
    env.set_price(&sol, SOL_FEED, sol_50);
    assert_ok(env.crank(&l.line));
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, sol_50);
    assert_ok(env.crank(&l.line));
    env.set_price(&sol, SOL_FEED, sol_50);
    assert_ok(env.declare_default(&council, &l.line));
    assert_eq!(env.pool_state().recovery_value, 400 * USDC);

    // SOL to $0.01. Anyone marks the seized SOL down (10 SOL x $0.01 x 80%).
    env.set_price(&sol, SOL_FEED, 1_000_000);
    let m = assert_ok(env.mark_recovery(&sol));
    assert_eq!(event_count(&m), 1);
    assert_eq!(env.pool_state().recovery_value, 80_000);
    assert_eq!(env.asset_state(&sol).recovery_value, 80_000);
    // An unchanged mark emits nothing.
    let m = assert_ok(env.mark_recovery(&sol));
    assert_eq!(event_count(&m), 0);

    // The first Fender holder now gets its fair half (about 1,000), not 1,200.
    let shares = env.shares_of(&lender.pubkey(), 1);
    let (_, _, fv) = env.values();
    let before = env.balance(&l_usdc);
    assert_ok(env.redeem(&lender, &l_usdc, 1, shares));
    let got = env.balance(&l_usdc) - before;
    assert_eq!(got, fv / 2);
    assert!(got < 1_001 * USDC, "redeemed {got}");

    // Marks move both ways (second review, finding B), but never above the book:
    // SOL back at $150 is worth 1,200 at the seizure haircut, and the mark returns to 400.
    env.set_price(&sol, SOL_FEED, SOL_150);
    let m = assert_ok(env.mark_recovery(&sol));
    assert_eq!(event_count(&m), 1);
    let a = env.asset_state(&sol);
    assert_eq!((a.recovery_value, a.recovery_book), (400 * USDC, 400 * USDC));
    assert_eq!(env.pool_state().recovery_value, 400 * USDC);
}

/// Finding 4: a partial repayment without valuation accounts left a delinquent
/// line's booked loss above its remaining debt, understating NAV.
#[test]
fn f4_booked_loss_never_exceeds_debt() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 4_000 * USDC);
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let l = env.active_line(0, |p| p.limit = 1_000 * USDC);
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 10 * SOL));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 1_000 * USDC));
    env.set_price(&sol, SOL_FEED, 100_000_000);
    assert_ok(env.crank(&l.line));
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, 100_000_000);
    assert_ok(env.crank(&l.line));
    let s = env.line_state(&l.line);
    assert_eq!(s.state, LineState::Delinquent);
    assert!(s.booked_loss > 990 * USDC);

    // Repay 990 without valuation accounts: the loss is cut to the remaining debt.
    env.mint_usdc(&l.wallet_usdc, 990 * USDC);
    let i = env.repay_ix(&l.wallet.pubkey(), &l.wallet_usdc, &l.line, 990 * USDC, false);
    assert_ok(env.exec(vec![i], vec![l.wallet.insecure_clone()]));
    let s = env.line_state(&l.line);
    let debt = s.principal + s.interest_owed;
    assert_eq!(s.booked_loss, debt);
    assert_eq!(env.pool_state().expected_loss, debt);

    // The attacker's Fender deposit no longer buys in at a depressed NAV.
    let (attacker, a_usdc) = env.user(1_000 * USDC);
    assert_ok(env.deposit(&attacker, &a_usdc, 1, 1_000 * USDC));
    let shares = env.shares_of(&attacker.pubkey(), 1);
    env.set_price(&sol, SOL_FEED, 100_000_000);
    assert_ok(env.crank(&l.line));
    let (_, _, f2) = env.values();
    let supply = env.supply(&env.fender);
    let worth = (shares as u128 * f2 as u128 / supply as u128) as u64;
    // At most the release of the last 8 of loss, shared with the other holders.
    assert!(worth < 1_003 * USDC, "attacker worth {worth}");
}

/// Finding 5: NAV read the live vault balance, so a first depositor could
/// donate to the vault and steal from the next one; deposits had no slippage bound.
#[test]
fn f5_donations_do_not_move_nav_and_slippage_is_bounded() {
    let mut env = Env::new();
    let (attacker, a_usdc) = env.user(10_001 * USDC);
    assert_ok(env.deposit(&attacker, &a_usdc, 1, 1));
    assert_eq!(env.supply(&env.fender), 1);
    let cash = env.cash;
    let donate = spl_transfer(&env, &a_usdc, &cash, &attacker.pubkey(), 10_000 * USDC);
    assert_ok(env.exec(vec![donate], vec![attacker.insecure_clone()]));
    // The vault holds the donation but the pool's booked cash ignores it.
    assert_eq!(env.balance(&env.cash), 10_000 * USDC + 1);
    assert_eq!(env.pool_state().cash, 1);

    // The victim is minted at NAV 1.0, and a bad price is refused outright.
    let (victim, v_usdc) = env.user(19_999 * USDC);
    let i = env.deposit_ix_with(&victim.pubkey(), &v_usdc, 1, 19_999 * USDC, 19_999 * USDC + 1, None);
    assert_err(
        env.exec(vec![i], vec![victim.insecure_clone()]),
        E::SlippageExceeded,
    );
    let i = env.deposit_ix_with(&victim.pubkey(), &v_usdc, 1, 19_999 * USDC, 19_999 * USDC, None);
    assert_ok(env.exec(vec![i], vec![victim.insecure_clone()]));
    assert_eq!(env.shares_of(&victim.pubkey(), 1), 19_999 * USDC);

    // The attacker's one share redeems for one base unit; a min_payout above it fails.
    assert_err(
        env.redeem_with(&attacker, &a_usdc, 1, 1, 2),
        E::SlippageExceeded,
    );
    let before = env.balance(&a_usdc);
    assert_ok(env.redeem(&attacker, &a_usdc, 1, 1));
    assert_eq!(env.balance(&a_usdc) - before, 1);
    // The victim gets back exactly what it put in.
    let before = env.balance(&v_usdc);
    assert_ok(env.redeem(&victim, &v_usdc, 1, 19_999 * USDC));
    assert_eq!(env.balance(&v_usdc) - before, 19_999 * USDC);

    // claim_redeem takes a min_payout too.
    let (lender, l_usdc) = env.fund(2_000 * USDC, 1_000 * USDC);
    assert_ok(env.request_redeem(&lender, 1_000 * USDC));
    env.end_epoch();
    let e = env.epoch_state(env.pool_state().epoch_id - 1);
    let req = env.request_pda(&lender.pubkey());
    let _ = req;
    let first = Some(env.epoch_pda(e.id));
    assert_err(
        env.claim_redeem_with(&lender, &l_usdc, first, vec![], e.payout + 1),
        E::SlippageExceeded,
    );
    assert_ok(env.claim_redeem_with(&lender, &l_usdc, first, vec![], e.payout));
}

/// Finding 6: a stale queued loosening, executed permissionlessly, silently
/// reversed a later emergency tightening.
#[test]
fn f6_stale_queued_change_cannot_undo_a_later_tightening() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let council = env.authority.insecure_clone();
    let harbor = env.harbor.insecure_clone();
    let asset = env.asset_pda(&sol);
    let (r, change) = env.queue_change(&council, &asset, ChangeKind::LowerHaircut, 1_500);
    assert_ok(r);
    assert_eq!(env.change_state(&change).from, 2_000);
    let (r, share) = env.queue_change(&council, &asset, ChangeKind::RaiseMaxShare, 10_000);
    assert_err(r, E::InvalidParams); // already at 100%
    let _ = share;
    assert_ok(env.tighten_asset(&harbor, &sol, RAISE_HAIRCUT, 6_000));
    env.warp(LOOSEN_TIMELOCK);
    assert_err(env.execute_change(&asset, &change), E::ChangeStale);
    assert_eq!(env.asset_state(&sol).haircut_bps, 6_000);

    // The same holds for line kinds: a queued RestoreFactor after a further cut.
    let l = env.active_line(500 * USDC, |_| {});
    assert_ok(env.tighten(&harbor, &l.line, CUT_FACTOR, 5_000));
    let (r, restore) = env.queue_change(&council, &l.line, ChangeKind::RestoreFactor, 10_000);
    assert_ok(r);
    assert_ok(env.tighten(&harbor, &l.line, CUT_FACTOR, 3_000));
    env.warp(LOOSEN_TIMELOCK);
    assert_err(env.execute_change(&l.line, &restore), E::ChangeStale);
    assert_eq!(env.line_state(&l.line).avail_factor_bps, 3_000);
    // A fresh change queued from the current value executes.
    let (r, restore) = env.queue_change(&council, &l.line, ChangeKind::RestoreFactor, 10_000);
    assert_ok(r);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&l.line, &restore));
    assert_eq!(env.line_state(&l.line).avail_factor_bps, 10_000);
}

/// Finding 7: anyone could fill a line's collateral slots with dust.
#[test]
fn f7_only_the_borrower_opens_a_slot_and_empty_slots_are_freed() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let l = env.active_line(100 * USDC, |p| p.limit = 1_000 * USDC);
    let griefer = Keypair::new();
    env.svm.airdrop(&griefer.pubkey(), 10_000_000_000).unwrap();
    let mut mints = vec![];
    for _ in 0..4 {
        let m = env.create_mint(6);
        env.list_asset(&m, [0; 32], 0, 10_000);
        mints.push(m);
    }
    for m in &mints[..3] {
        let src = env.ata(&griefer.pubkey(), m);
        env.mint_to(m, &src, 1);
        assert_err(
            env.post_collateral_of(&griefer, &src, &l.line, m, 1),
            E::Unauthorized,
        );
    }
    // A stranger can still top up an asset the line already holds.
    let usdc = env.usdc;
    let (_, g_usdc) = {
        let ata = env.ata(&griefer.pubkey(), &usdc);
        env.mint_usdc(&ata, USDC);
        ((), ata)
    };
    assert_ok(env.post_collateral(&griefer, &g_usdc, &l.line, USDC));
    assert_eq!(env.line_state(&l.line).positions[0].amount, 101 * USDC);

    // The borrower fills all four slots ...
    let mut srcs = vec![];
    for m in &mints[..3] {
        let src = env.ata(&l.borrower.pubkey(), m);
        env.mint_to(m, &src, 10 * USDC);
        assert_ok(env.post_collateral_of(&l.borrower, &src, &l.line, m, 10 * USDC));
        srcs.push(src);
    }
    let m4 = mints[3];
    let src4 = env.ata(&l.borrower.pubkey(), &m4);
    env.mint_to(&m4, &src4, 10 * USDC);
    assert_err(
        env.post_collateral_of(&l.borrower, &src4, &l.line, &m4, 10 * USDC),
        E::TooManyPositions,
    );
    // ... withdraws one asset completely, which frees its slot for a new one.
    assert_ok(env.withdraw_collateral_of(&l.borrower, &srcs[0], &l.line, &mints[0], 10 * USDC));
    assert_eq!(env.line_state(&l.line).positions[1].mint, Pubkey::default());
    assert_ok(env.post_collateral_of(&l.borrower, &src4, &l.line, &m4, 10 * USDC));
    assert_eq!(env.line_state(&l.line).positions[1].mint, m4);
    // The freed asset can come back later (its vault is reused).
    assert_ok(env.withdraw_collateral_of(&l.borrower, &src4, &l.line, &m4, 10 * USDC));
    assert_ok(env.post_collateral_of(&l.borrower, &srcs[0], &l.line, &mints[0], 5 * USDC));
    assert_eq!(env.balance(&Env::vault_pda(&l.line, &mints[0])), 5 * USDC);
}

/// Finding 8: anyone could initialize the only pool for a stable mint and own it.
#[test]
fn f8_only_the_upgrade_authority_initializes_pools() {
    let mut env = Env::bare(anchor_spl::token::ID, &[]);
    let squatter = Keypair::new();
    env.svm.airdrop(&squatter.pubkey(), 10_000_000_000).unwrap();
    let usdc = env.usdc;
    assert_err(env.init_pool_by(&squatter, usdc), E::Unauthorized);
    // An immutable program (no upgrade authority) cannot create pools at all.
    set_upgrade_authority(&mut env.svm, None);
    let deployer = env.deployer.insecure_clone();
    assert_err(env.init_pool_by(&deployer, usdc), E::Unauthorized);
    // A forged ProgramData account (right layout, squatter as authority) at
    // another address is refused, whoever signs.
    set_upgrade_authority(&mut env.svm, Some(deployer.pubkey()));
    let fake = Keypair::new().pubkey();
    let mut data = vec![3, 0, 0, 0];
    data.extend([0u8; 8]);
    data.push(1);
    data.extend_from_slice(squatter.pubkey().as_ref());
    env.put_account(&fake, 10_000_000, data, bollard_v2::BPF_UPGRADEABLE_LOADER_ID);
    let i = env.init_pool_ix(&squatter.pubkey(), usdc, fake);
    assert_err(env.exec(vec![i], vec![squatter.insecure_clone()]), E::Unauthorized);
    // The upgrade authority creates the pool, for a council that is a different key.
    assert_ok(env.init_pool_by(&deployer, usdc));
    let p = env.pool_state();
    assert_eq!(p.authority, env.authority.pubkey());
    assert_ne!(p.authority, deployer.pubkey());
}

// ---------- second review (29 Nov 2026): findings A-F ----------

/// Finding A: `tighten_asset(LOWER_MAX_SHARE, 0)` valued an asset at zero in
/// every line at once, so the Harbormaster alone could push a 6x-collateralised
/// line into default and book its whole debt as a loss (and a colluding Fender
/// depositor could buy in at the depressed NAV), while replacing the
/// Harbormaster took the full timelock. Now an asset's weight
/// `(1 - haircut) x max share` never drops below 10%, and the council removes the
/// Harbormaster or the guardian at once.
#[test]
fn r2a_asset_weight_has_a_floor_and_the_council_removes_roles_at_once() {
    let mut env = Env::new();
    let (holder, h_usdc) = env.user(4_000 * USDC);
    assert_ok(env.deposit(&holder, &h_usdc, 1, 4_000 * USDC));
    let (senior, s_usdc) = env.user(8_000 * USDC);
    assert_ok(env.deposit(&senior, &s_usdc, 0, 8_000 * USDC));
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let council = env.authority.insecure_clone();
    let harbor = env.harbor.insecure_clone();
    let pool = env.pool;

    // 50 SOL ($7,500 market, $6,000 after haircut) against 1,000 of debt.
    let l = env.active_line(0, |p| p.limit = 1_000 * USDC);
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 50 * SOL);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 50 * SOL));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 1_000 * USDC));
    let holder_shares = env.shares_of(&holder.pubkey(), 1);
    let holder_before = worth(&env, holder_shares);

    // The PoC's lever is refused: a max share of 0, or any cut that takes the
    // weight below 10% (here 80% x 12.5%).
    assert_err(
        env.tighten_asset(&harbor, &sol, LOWER_MAX_SHARE, 0),
        E::AssetWeightBelowFloor,
    );
    assert_err(
        env.tighten_asset(&harbor, &sol, LOWER_MAX_SHARE, 1_249),
        E::AssetWeightBelowFloor,
    );
    assert_ok(env.tighten_asset(&harbor, &sol, LOWER_MAX_SHARE, 1_250));
    // At the floor, a haircut raise is refused too.
    assert_err(
        env.tighten_asset(&harbor, &sol, RAISE_HAIRCUT, 2_001),
        E::AssetWeightBelowFloor,
    );
    // The same floor covers the pool's own stable (the PoC's variant) and registration.
    let usdc = env.usdc;
    assert_err(
        env.tighten_asset(&harbor, &usdc, LOWER_MAX_SHARE, 0),
        E::AssetWeightBelowFloor,
    );
    assert_err(
        env.tighten_asset(&harbor, &usdc, LOWER_MAX_SHARE, MIN_ASSET_WEIGHT_BPS - 1),
        E::AssetWeightBelowFloor,
    );
    let junk = env.create_mint(6);
    assert_err(
        env.add_asset(&junk, [0; 32], MAX_HAIRCUT_BPS, 9_999),
        E::AssetWeightBelowFloor,
    );

    // At the floor the 7,500 of SOL still counts 750 (10%): the line stays Active,
    // never goes delinquent, and no loss is booked.
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.crank(&l.line));
    let s = env.line_state(&l.line);
    assert_eq!((s.state, s.collateral_value), (LineState::Active, 750 * USDC));
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, SOL_150);
    assert_ok(env.crank(&l.line));
    let s = env.line_state(&l.line);
    assert_eq!((s.state, s.booked_loss), (LineState::Active, 0));
    assert_eq!(env.pool_state().expected_loss, 0);
    // The existing Fender holder only moves by the Senior accrual.
    assert!(worth(&env, holder_shares) + USDC > holder_before);

    // The council starts rotating the Harbormaster out (timelocked) ...
    let new_harbor = Keypair::new();
    let (r, rotate) = env.queue_change(&council, &new_harbor.pubkey(), ChangeKind::SetHarbormaster, 0);
    assert_ok(r);
    assert_err(env.execute_change(&pool, &rotate), E::TimelockNotElapsed);
    // ... and removes the old one at once. Only the council can.
    assert_err(env.remove_role(&harbor, ROLE_HARBORMASTER), E::Unauthorized);
    let m = assert_ok(env.remove_role(&council, ROLE_HARBORMASTER));
    println!("remove_role: {} CU", m.compute_units_consumed);
    assert_eq!(event_count(&m), 1);
    let p = env.pool_state();
    assert_eq!((p.harbormaster, p.version), (Pubkey::default(), 1));
    assert_err(env.remove_role(&council, ROLE_HARBORMASTER), E::InvalidState);
    assert_err(env.remove_role(&council, 2), E::InvalidParams);
    // The old key has no powers left.
    assert_err(env.tighten(&harbor, &l.line, CUT_FACTOR, 5_000), E::Unauthorized);
    assert_err(env.tighten_asset(&harbor, &sol, DISABLE, 0), E::Unauthorized);
    let ixs = env.attest_ixs(&harbor.pubkey(), &l.line, 10_000 * USDC);
    assert_err(env.exec(ixs, vec![harbor.insecure_clone()]), E::Unauthorized);
    // The removal moved the pool's version, so the rotation queued before it is
    // stale; appointing the new keeper is queued again, behind the timelock.
    env.warp(LOOSEN_TIMELOCK);
    assert_err(env.execute_change(&pool, &rotate), E::ChangeStale);
    env.timelocked(&new_harbor.pubkey(), ChangeKind::SetHarbormaster, 0);
    assert_eq!(env.pool_state().harbormaster, new_harbor.pubkey());

    // The guardian is removed the same way and can no longer pause.
    let guardian = env.guardian.insecure_clone();
    assert_ok(env.remove_role(&council, ROLE_GUARDIAN));
    assert_eq!(env.pool_state().guardian, Pubkey::default());
    assert_err(env.set_paused(&guardian, true, true), E::Unauthorized);
}

/// Finding B: marks on seized collateral could only go down, so one dip (or one
/// chosen in-window price) lowered the book for good while the sale floor stayed
/// at the full current value, and the sale gain went to whoever bought Fender in
/// between. Now the seizure book is kept apart and the mark moves both ways:
/// `recovery_value = min(remaining book, value now)`.
#[test]
fn r2b_recovery_marks_move_both_ways_up_to_the_book() {
    let mut env = Env::new();
    let (holder, h_usdc) = env.user(2_000 * USDC);
    assert_ok(env.deposit(&holder, &h_usdc, 1, 2_000 * USDC));
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let council = env.authority.insecure_clone();
    let l = env.active_line(0, |p| p.limit = 1_000 * USDC);
    let b_sol = env.ata(&l.borrower.pubkey(), &sol);
    env.mint_to(&sol, &b_sol, 10 * SOL);
    assert_ok(env.post_collateral_of(&l.borrower, &b_sol, &l.line, &sol, 10 * SOL));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 1_000 * USDC));
    env.set_price(&sol, SOL_FEED, SOL_30);
    assert_ok(env.crank(&l.line));
    env.warp(CURE_WINDOW + 1);
    env.set_price(&sol, SOL_FEED, SOL_30);
    assert_ok(env.crank(&l.line));
    env.set_price(&sol, SOL_FEED, SOL_30);
    assert_ok(env.declare_default(&council, &l.line));
    // 10 SOL seized at $30 and 80%: book and mark 240.
    let a = env.asset_state(&sol);
    assert_eq!((a.recovery_value, a.recovery_book), (240 * USDC, 240 * USDC));

    // A momentary dip to $10: anyone marks it down to 80; the book stays 240.
    env.set_price(&sol, SOL_FEED, 1_000_000_000);
    assert_ok(env.mark_recovery(&sol));
    let a = env.asset_state(&sol);
    assert_eq!((a.recovery_value, a.recovery_book), (80 * USDC, 240 * USDC));
    assert_eq!(env.pool_state().recovery_value, 80 * USDC);
    // SOL back at $30: anyone marks it back up.
    env.set_price(&sol, SOL_FEED, SOL_30);
    let m = assert_ok(env.mark_recovery(&sol));
    assert_eq!(event_count(&m), 1);
    assert_eq!(env.pool_state().recovery_value, 240 * USDC);
    // Never above the book: at $60 (480 now) the mark stays 240 until a sale.
    env.set_price(&sol, SOL_FEED, 2 * SOL_30);
    let m = assert_ok(env.mark_recovery(&sol));
    assert_eq!(event_count(&m), 0);
    assert_eq!(env.asset_state(&sol).recovery_value, 240 * USDC);

    // The attacker's Fender deposit now buys at the fair NAV.
    let (attacker, a_usdc) = env.user(1_000 * USDC);
    assert_ok(env.deposit(&attacker, &a_usdc, 1, 1_000 * USDC));
    let a_shares = env.shares_of(&attacker.pubkey(), 1);

    // The council sells at $30, in two halves: book and mark are released pro rata.
    let auth = council.pubkey();
    let usdc = env.usdc;
    let auth_usdc = env.ata(&auth, &usdc);
    env.mint_usdc(&auth_usdc, 1_000 * USDC);
    let auth_sol = env.ata(&auth, &sol);
    env.set_price(&sol, SOL_FEED, SOL_30);
    assert_err(
        env.record_recovery(&sol, &auth_sol, &auth_usdc, 5 * SOL, 120 * USDC - 1),
        E::ProceedsBelowFloor,
    );
    assert_ok(env.record_recovery(&sol, &auth_sol, &auth_usdc, 5 * SOL, 120 * USDC));
    let a = env.asset_state(&sol);
    assert_eq!(
        (a.recovery_amount, a.recovery_value, a.recovery_book),
        (5 * SOL, 120 * USDC, 120 * USDC)
    );
    assert_ok(env.record_recovery(&sol, &auth_sol, &auth_usdc, 5 * SOL, 120 * USDC));
    let a = env.asset_state(&sol);
    assert_eq!((a.recovery_amount, a.recovery_value, a.recovery_book), (0, 0, 0));
    assert_eq!(env.pool_state().recovery_value, 0);

    // No gain moves to the attacker: it gets back at most what it paid, and the
    // existing holder keeps its fair 1,240 (1,000 cash + 240 recovered).
    let before = env.balance(&a_usdc);
    assert_ok(env.redeem(&attacker, &a_usdc, 1, a_shares));
    let got = env.balance(&a_usdc) - before;
    assert!(got <= 1_000 * USDC, "attacker redeemed {got}");
    let h = env.shares_of(&holder.pubkey(), 1);
    let before = env.balance(&h_usdc);
    assert_ok(env.redeem(&holder, &h_usdc, 1, h));
    let hgot = env.balance(&h_usdc) - before;
    assert!(hgot >= 1_239 * USDC, "holder redeemed {hgot}");
}

/// Finding C: `ChangeStale` compared values, so a stale queued change came back
/// to life once its field returned to the queued `from`, and anyone could then
/// execute it. Now each Line, CollateralAsset and the Pool carries a version that
/// every change to its governed fields bumps; a change records it when queued
/// and is stale for good once it moves.
#[test]
fn r2c_a_stale_change_stays_dead_when_its_field_returns() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let sol = env.add_sol(2_000, 10_000, SOL_150);
    let council = env.authority.insecure_clone();
    let harbor = env.harbor.insecure_clone();
    let asset = env.asset_pda(&sol);

    // The PoC: the council queues 2,000 -> 1,500 ...
    let (r, old) = env.queue_change(&council, &asset, ChangeKind::LowerHaircut, 1_500);
    assert_ok(r);
    let v = env.asset_state(&sol).version;
    assert_eq!(env.change_state(&old).version, v);
    // ... an emergency raise to 6,000 makes it stale ...
    assert_ok(env.tighten_asset(&harbor, &sol, RAISE_HAIRCUT, 6_000));
    assert_eq!(env.asset_state(&sol).version, v + 1);
    env.warp(LOOSEN_TIMELOCK);
    assert_err(env.execute_change(&asset, &old), E::ChangeStale);
    // ... the council deliberately restores 2,000 ...
    env.timelocked(&asset, ChangeKind::LowerHaircut, 2_000);
    assert_eq!(env.asset_state(&sol).haircut_bps, 2_000);
    // ... and the old change, whose `from` matches again, still cannot run.
    assert_err(env.execute_change(&asset, &old), E::ChangeStale);
    assert_eq!(env.asset_state(&sol).haircut_bps, 2_000);

    // A duplicate RestoreFactor does not revive when the factor is cut back.
    let l = env.active_line(500 * USDC, |_| {});
    assert_ok(env.tighten(&harbor, &l.line, CUT_FACTOR, 5_000));
    let (r, first) = env.queue_change(&council, &l.line, ChangeKind::RestoreFactor, 10_000);
    assert_ok(r);
    let (r, dup) = env.queue_change(&council, &l.line, ChangeKind::RestoreFactor, 10_000);
    assert_ok(r);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&l.line, &first));
    assert_ok(env.tighten(&harbor, &l.line, CUT_FACTOR, 5_000));
    assert_err(env.execute_change(&l.line, &dup), E::ChangeStale);
    assert_eq!(env.line_state(&l.line).avail_factor_bps, 5_000);

    // A superseded role change does not revive when the role comes back.
    let pool = env.pool;
    let h = harbor.pubkey();
    let (k1, k2) = (Keypair::new().pubkey(), Keypair::new().pubkey());
    let (r, to_k1) = env.queue_change(&council, &k1, ChangeKind::SetHarbormaster, 0);
    assert_ok(r);
    let (r, to_k2) = env.queue_change(&council, &k2, ChangeKind::SetHarbormaster, 0);
    assert_ok(r);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&pool, &to_k2));
    env.timelocked(&h, ChangeKind::SetHarbormaster, 0);
    assert_eq!(env.pool_state().harbormaster, h);
    assert_err(env.execute_change(&pool, &to_k1), E::ChangeStale);
    assert_eq!(env.pool_state().harbormaster, h);
}

/// Finding D: freeze plus `council_restore` in one transaction set the available
/// factor back to 100% at once, skipping RestoreFactor's timelock. Now
/// `council_restore` only lifts the freeze.
#[test]
fn r2d_council_restore_only_lifts_the_freeze() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let council = env.authority.insecure_clone();
    let harbor = env.harbor.insecure_clone();
    let l = env.active_line(1_000 * USDC, |p| p.limit = 1_000 * USDC);
    assert_ok(env.tighten(&harbor, &l.line, CUT_FACTOR, 2_000));
    let (r, restore_factor) = env.queue_change(&council, &l.line, ChangeKind::RestoreFactor, 10_000);
    assert_ok(r);
    assert_err(env.execute_change(&l.line, &restore_factor), E::TimelockNotElapsed);

    // The PoC's single transaction: the line is Active again, but at 20%.
    let freeze = env.tighten_ix(&council.pubkey(), &l.line, FREEZE, 0);
    let restore = env.council_restore_ix(&council.pubkey(), &l.line);
    assert_ok(env.exec(vec![freeze, restore], vec![council.insecure_clone()]));
    let s = env.line_state(&l.line);
    assert_eq!((s.state, s.avail_factor_bps), (LineState::Active, 2_000));
    assert_err(
        env.draw(&l.borrower, &l.line, &l.wallet_usdc, 1_000 * USDC),
        E::ExceedsAvailableLimit,
    );
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 200 * USDC));
    // Only the timelocked RestoreFactor brings the rest back (a freeze does not
    // touch a governed field, so the queued change is still valid).
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&l.line, &restore_factor));
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 800 * USDC));
}

/// Finding E: every queued Senior share counted toward `SeniorQueueFirst`, but a
/// request could be cancelled at any time before processing, so a Senior holder
/// could block every Fender exit for free. Choice: only committed shares count.
/// Shares queued into the open epoch can be cancelled and do not count; what is
/// left unfilled at processing rolls over, cannot be cancelled, and does count.
#[test]
fn r2e_cancellable_senior_requests_do_not_block_fender_exits() {
    let mut env = Env::new();
    let (holder, h_usdc) = env.user(4_000 * USDC);
    assert_ok(env.deposit(&holder, &h_usdc, 1, 4_000 * USDC));
    let (whale, w_usdc) = env.user(8_000 * USDC);
    assert_ok(env.deposit(&whale, &w_usdc, 0, 8_000 * USDC));
    let l = env.active_line(5_000 * USDC, |p| p.limit = 5_000 * USDC);
    assert_ok(env.draw(&l.borrower, &l.line, &l.wallet_usdc, 4_000 * USDC));

    // The whale queues everything. While it can still cancel, the queue does not
    // hold Fender back.
    assert_ok(env.request_redeem(&whale, 8_000 * USDC));
    let p = env.pool_state();
    assert_eq!((p.queued_shares, p.cancellable_shares), (8_000 * USDC, 8_000 * USDC));
    assert_ok(env.redeem(&holder, &h_usdc, 1, 500 * USDC));
    // Cancelling just before the epoch ends returned the shares, but blocked nothing.
    let ends = env.pool_state().epoch_ends_at;
    let now = env.now();
    env.warp(ends - now - 1);
    assert_ok(env.cancel_redeem(&whale, 8_000 * USDC));
    assert_eq!(env.shares_of(&whale.pubkey(), 0), 8_000 * USDC);
    assert_eq!(env.pool_state().cancellable_shares, 0);
    assert_ok(env.redeem(&holder, &h_usdc, 1, 100 * USDC));

    // A request kept through processing is committed: ~6,694 fills and the ~1,306
    // left rolls over, which the whale can no longer take back.
    assert_ok(env.request_redeem(&whale, 8_000 * USDC));
    env.end_epoch();
    let p = env.pool_state();
    assert!(p.queued_shares > 1_250 * USDC && p.queued_shares < 1_350 * USDC);
    assert_eq!(p.cancellable_shares, 0);
    assert_ok(env.claim_redeem(&whale, &w_usdc));
    let r = env.request_state(&whale.pubkey());
    assert_eq!((r.shares, r.cancellable), (p.queued_shares, 0));
    assert_err(env.cancel_redeem(&whale, USDC), E::RedeemCommitted);

    // The committed remainder has priority over Fender exits: after a 2,000
    // repayment ~2,353 is above the buffer, ~1,306 of it owed to Senior.
    assert_ok(env.repay(&l.wallet, &l.wallet_usdc, &l.line, 2_000 * USDC));
    assert_err(
        env.redeem(&holder, &h_usdc, 1, 1_500 * USDC),
        E::SeniorQueueFirst,
    );
    assert_ok(env.redeem(&holder, &h_usdc, 1, 1_000 * USDC));
}

/// Finding F: in a gated pool with a lockup, a deposit inside the lockup was
/// minted to the escrow without any allowlist check, so a wallet that was not on
/// the list could deposit and then never unlock. Now every Fender deposit in a
/// gated pool needs the lender's thawed Fender account, locked or not.
#[test]
fn r2f_gated_pool_refuses_locked_deposits_from_wallets_not_on_the_list() {
    let mut env = Env::bare(anchor_spl::token::ID, &[]);
    env.load_token_acl();
    env.params.fender_gated = true;
    env.params.fender_lockup = 900;
    let usdc = env.usdc;
    assert_ok(env.init_pool(usdc));
    let kyc = Keypair::new();
    env.svm.airdrop(&kyc.pubkey(), 10_000_000_000).unwrap();
    let list = env.gate_create_list(&kyc);
    assert_ok(env.gate_fender(&[list]));

    // Not on the list: the deposit is refused, and nothing is taken or locked.
    let (outsider, o_usdc) = env.user(5_000 * USDC);
    assert_err(
        env.deposit(&outsider, &o_usdc, 1, 2_000 * USDC),
        E::ShareAccountFrozen,
    );
    assert_eq!(env.balance(&o_usdc), 5_000 * USDC);
    assert_eq!(env.balance(&env.fender_escrow), 0);
    assert!(!env.exists(&env.lock_pda(&outsider.pubkey())));
    // The permissionless thaw still refuses it.
    assert!(env.thaw_fender(&outsider, &list).is_err());

    // Once allowlisted and thawed, the same deposit locks and later unlocks.
    env.gate_add_wallet(&kyc, &list, &outsider.pubkey());
    assert_ok(env.thaw_fender(&outsider, &list));
    assert_ok(env.deposit(&outsider, &o_usdc, 1, 2_000 * USDC));
    assert_eq!(env.lock_state(&outsider.pubkey()).locked_shares, 2_000 * USDC);
    assert_eq!(env.balance(&env.fender_escrow), 2_000 * USDC);
    env.warp(900);
    assert_ok(env.unlock_fender(&outsider));
    assert_eq!(env.shares_of(&outsider.pubkey(), 1), 2_000 * USDC);
}
