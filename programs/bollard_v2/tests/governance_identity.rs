//! Governance and identity (issue #28, plan section B, program side): timelocked
//! role changes for a Squads-held Risk Council, Solana Attestation Service
//! credentials on deposits, and Fender as an allowlisted Token-2022 share gated by
//! Token ACL. SAS, Token ACL and its reference gate run from devnet dumps in
//! `tests/fixtures`. Build first: `anchor build -p bollard_v2 --ignore-keys`.

mod common;

use anchor_lang::prelude::Pubkey;
use anchor_spl::associated_token::get_associated_token_address_with_program_id;
use anchor_spl::token_2022;
use bollard_v2::{error::BollardError as E, ChangeKind, TOKEN_ACL_ID};
use common::ext::*;
use common::*;
use solana_keypair::Keypair;
use solana_signer::Signer;

fn funded(env: &mut Env) -> Keypair {
    let k = Keypair::new();
    env.svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
    k
}

/// transfer_authority / set_guardian / set_harbormaster are PendingChanges: queued
/// by the council, executed by anyone after the timelock, and refused if stale.
#[test]
fn role_changes_are_timelocked_and_executed_by_anyone() {
    let mut env = Env::new();
    env.fund(2_000 * USDC, 8_000 * USDC);
    let council = env.authority.insecure_clone();
    let pool = env.pool;
    // Stand-in for a Squads v4 vault: any address can be the new authority.
    let vault = funded(&mut env);
    let (r, change) = env.queue_change(&council, &vault.pubkey(), ChangeKind::TransferAuthority, 0);
    let m = assert_ok(r);
    println!("queue_change (TransferAuthority): {} CU", m.compute_units_consumed);
    let c = env.change_state(&change);
    assert_eq!((c.target, c.from_key), (vault.pubkey(), council.pubkey()));
    // Not before the timelock, and only against the pool.
    assert_err(env.execute_change(&pool, &change), E::TimelockNotElapsed);
    env.warp(LOOSEN_TIMELOCK);
    assert_err(env.execute_change(&vault.pubkey(), &change), E::WrongChangeTarget);
    let m = assert_ok(env.execute_change(&pool, &change));
    println!("execute_change (TransferAuthority): {} CU", m.compute_units_consumed);
    assert_eq!(env.pool_state().authority, vault.pubkey());
    assert_err(env.execute_change(&pool, &change), E::ChangeAlreadyExecuted);

    // The old council is out; the new one acts.
    assert_err(env.set_paused(&council, true, true), E::Unauthorized);
    assert_ok(env.set_paused(&vault, true, false));
    assert_ok(env.set_paused(&vault, false, false));
    env.authority = vault.insecure_clone();
    let council = vault;

    // A transfer to the default key or to the current key is refused.
    let (r, _) = env.queue_change(&council, &Pubkey::default(), ChangeKind::TransferAuthority, 0);
    assert_err(r, E::InvalidParams);
    let (r, _) = env.queue_change(&council, &council.pubkey(), ChangeKind::TransferAuthority, 0);
    assert_err(r, E::InvalidParams);
    // Nor can any role go to the pool PDA, which can never sign.
    let (r, _) = env.queue_change(&council, &pool, ChangeKind::TransferAuthority, 0);
    assert_err(r, E::InvalidParams);
    let (r, _) = env.queue_change(&council, &pool, ChangeKind::SetHarbormaster, 0);
    assert_err(r, E::InvalidParams);

    // Two competing transfers: the first to execute wins, the other is stale.
    let a = Keypair::new().pubkey();
    let b = Keypair::new().pubkey();
    let (r, to_a) = env.queue_change(&council, &a, ChangeKind::TransferAuthority, 0);
    assert_ok(r);
    let (r, to_b) = env.queue_change(&council, &b, ChangeKind::TransferAuthority, 0);
    assert_ok(r);
    env.warp(LOOSEN_TIMELOCK);
    assert_ok(env.execute_change(&pool, &to_a));
    assert_err(env.execute_change(&pool, &to_b), E::ChangeStale);
    assert_eq!(env.pool_state().authority, a);

    // Guardian and Harbormaster rotate the same way (the authority now is `a`,
    // so use a fresh env for the remaining roles).
    let mut env = Env::new();
    let l = env.active_line(500 * USDC, |_| {});
    let old_hm = env.harbor.insecure_clone();
    let new_hm = funded(&mut env);
    let new_guardian = funded(&mut env);
    let council = env.authority.insecure_clone();
    let (r, hm) = env.queue_change(&council, &new_hm.pubkey(), ChangeKind::SetHarbormaster, 0);
    assert_ok(r);
    let (r, g) = env.queue_change(&council, &new_guardian.pubkey(), ChangeKind::SetGuardian, 0);
    assert_ok(r);
    // A stranger cannot queue, only execute.
    let s = funded(&mut env);
    let (r, _) = env.queue_change(&s, &s.pubkey(), ChangeKind::SetGuardian, 0);
    assert_err(r, E::Unauthorized);
    env.warp(LOOSEN_TIMELOCK);
    let pool = env.pool;
    assert_ok(env.execute_change(&pool, &hm));
    // Every Pool-kind change shares the pool's version: the guardian change was
    // queued before the Harbormaster moved, so it is stale and must be queued again.
    assert_err(env.execute_change(&pool, &g), E::ChangeStale);
    env.timelocked(&new_guardian.pubkey(), ChangeKind::SetGuardian, 0);
    let p = env.pool_state();
    assert_eq!(p.version, 2);
    assert_eq!(
        (p.harbormaster, p.guardian),
        (new_hm.pubkey(), new_guardian.pubkey())
    );
    // The old keeper can no longer attest; the new one can.
    let ixs = env.attest_ixs(&old_hm.pubkey(), &l.line, 10_000 * USDC);
    assert_err(env.exec(ixs, vec![old_hm.insecure_clone()]), E::Unauthorized);
    env.harbor = new_hm.insecure_clone();
    assert_ok(env.attest(&l.line, 10_000 * USDC));
    assert_ok(env.set_paused(&new_guardian, true, true));
    // A cancelled role change never executes.
    let (r, c) = env.queue_change(&council, &old_hm.pubkey(), ChangeKind::SetHarbormaster, 0);
    assert_ok(r);
    assert_ok(env.cancel_change(&council, &c));
    env.warp(LOOSEN_TIMELOCK);
    assert_err(env.execute_change(&pool, &c), E::ChangeCancelled);
}

/// Senior deposits need a valid, unexpired SAS attestation of the lender schema
/// for the depositor; Fender deposits need the professional-investor schema.
#[test]
fn sas_credentials_gate_senior_and_fender_deposits() {
    let mut env = Env::bare(anchor_spl::token::ID, &[]);
    let d = env.demo_issuer();
    env.params.credential = d.credential;
    env.params.lender_schema = d.lender_schema;
    env.params.professional_schema = d.professional_schema;
    let usdc = env.usdc;
    assert_ok(env.init_pool(usdc));
    assert_ok(env.add_asset(&usdc, [0; 32], 0, 10_000));
    let p = env.pool_state();
    assert_eq!(
        (p.credential, p.lender_schema, p.professional_schema),
        (d.credential, d.lender_schema, d.professional_schema)
    );

    let (pro, pro_usdc) = env.user(10_000 * USDC);
    let (lender, l_usdc) = env.user(10_000 * USDC);
    // No attestation: refused for both tranches.
    assert_err(env.deposit(&pro, &pro_usdc, 1, 2_000 * USDC), E::InvalidCredential);
    let pro_lender = env.attest_credential(&d, &d.lender_schema, &pro.pubkey(), 0);
    let pro_pro = env.attest_credential(&d, &d.professional_schema, &pro.pubkey(), 0);
    // The lender schema does not admit a Fender deposit.
    assert_err(
        env.deposit_attested(&pro, &pro_usdc, 1, 2_000 * USDC, Some(pro_lender)),
        E::InvalidCredential,
    );
    let m = assert_ok(env.deposit_attested(&pro, &pro_usdc, 1, 2_000 * USDC, Some(pro_pro)));
    println!("deposit (Fender, SAS credential): {} CU", m.compute_units_consumed);
    assert_eq!(env.shares_of(&pro.pubkey(), 1), 2_000 * USDC);

    // Senior: someone else's attestation is refused; the lender's own works.
    assert_err(env.deposit(&lender, &l_usdc, 0, 1_000 * USDC), E::InvalidCredential);
    assert_err(
        env.deposit_attested(&lender, &l_usdc, 0, 1_000 * USDC, Some(pro_lender)),
        E::InvalidCredential,
    );
    let now = env.now();
    let lender_att = env.attest_credential(&d, &d.lender_schema, &lender.pubkey(), now + 100);
    let m = assert_ok(env.deposit_attested(&lender, &l_usdc, 0, 1_000 * USDC, Some(lender_att)));
    println!("deposit (Senior, SAS credential): {} CU", m.compute_units_consumed);
    // Expired.
    env.warp(100);
    assert_err(
        env.deposit_attested(&lender, &l_usdc, 0, 1_000 * USDC, Some(lender_att)),
        E::CredentialExpired,
    );
    // Revoked (SAS closes the account).
    assert_ok(env.deposit_attested(&pro, &pro_usdc, 0, 1_000 * USDC, Some(pro_lender)));
    env.revoke_credential(&d, &pro_lender);
    assert_err(
        env.deposit_attested(&pro, &pro_usdc, 0, 1_000 * USDC, Some(pro_lender)),
        E::InvalidCredential,
    );
    // A look-alike account not owned by SAS is refused.
    let data = env.svm.get_account(&pro_pro).unwrap().data;
    let fake = Keypair::new().pubkey();
    env.put_account(&fake, 10_000_000, data, bollard_v2::ID);
    assert_err(
        env.deposit_attested(&pro, &pro_usdc, 1, 1_000 * USDC, Some(fake)),
        E::InvalidCredential,
    );
    // Credentials gate deposits only: redemptions and transfers need none.
    assert_ok(env.redeem(&pro, &pro_usdc, 1, 100 * USDC));

    // Turning the Senior check off is itself a timelocked change (target = default key).
    let council = env.authority.insecure_clone();
    let (r, off) = env.queue_change(&council, &Pubkey::default(), ChangeKind::SetLenderSchema, 0);
    assert_ok(r);
    assert_err(env.deposit(&lender, &l_usdc, 0, 100 * USDC), E::InvalidCredential);
    env.warp(LOOSEN_TIMELOCK);
    let pool = env.pool;
    assert_ok(env.execute_change(&pool, &off));
    assert_eq!(env.pool_state().lender_schema, Pubkey::default());
    assert_ok(env.deposit(&lender, &l_usdc, 0, 100 * USDC));
    // Fender still needs the professional credential.
    assert_err(env.deposit(&lender, &l_usdc, 1, 100 * USDC), E::InvalidCredential);
}

/// Fender as an allowlisted token: Token-2022 with DefaultAccountState = Frozen,
/// freeze authority handed to Token ACL with the reference gate, so only wallets
/// on the gate's allow list can hold it. Senior stays classic SPL.
#[test]
fn gated_fender_is_allowlisted_through_token_acl() {
    let mut env = Env::bare(anchor_spl::token::ID, &[]);
    env.load_token_acl();
    env.params.fender_gated = true;
    let usdc = env.usdc;
    let m = assert_ok(env.init_pool(usdc));
    println!("initialize_pool (gated Fender): {} CU", m.compute_units_consumed);
    assert_ok(env.add_asset(&usdc, [0; 32], 0, 10_000));
    let p = env.pool_state();
    assert_eq!(p.fender_token_program, token_2022::ID);
    // Fender: Token-2022, 171 bytes, DefaultAccountState = Frozen, freeze authority = pool (for now).
    let mint = env.svm.get_account(&env.fender).unwrap();
    assert_eq!(mint.owner, token_2022::ID);
    assert_eq!(mint.data.len(), 171);
    assert_eq!(&mint.data[46..50], &[1, 0, 0, 0]);
    assert_eq!(&mint.data[50..82], env.pool.as_ref());
    assert_eq!(&mint.data[165..171], &[1, 6, 0, 1, 0, 2]);
    // The pool's Fender escrow was thawed at setup; Senior is classic SPL.
    assert_eq!(env.token_state(&env.fender_escrow), 1);
    assert_eq!(env.owner_of(&env.senior), anchor_spl::token::ID);

    // Not gated yet: a lender's fresh Fender ATA is frozen, so the deposit is refused.
    let (lender, l_usdc) = env.user(20_000 * USDC);
    assert_err(env.deposit(&lender, &l_usdc, 1, 2_000 * USDC), E::ShareAccountFrozen);

    // Only the council gates Fender, and only with 1 to 5 lists.
    let kyc = funded(&mut env); // list authority: the council or a KYC operator
    let list = env.gate_create_list(&kyc);
    let s = funded(&mut env);
    let i = env.gate_fender_ix(&s.pubkey(), &[list]);
    assert_err(env.exec(vec![i], vec![s.insecure_clone()]), E::Unauthorized);
    assert_err(env.gate_fender(&[]), E::InvalidParams);
    let m = assert_ok(env.gate_fender(&[list]));
    println!("gate_fender (first call): {} CU", m.compute_units_consumed);
    let config = acl_mint_config_pda(&env.fender);
    let c = env.svm.get_account(&config).unwrap();
    assert_eq!(c.owner, TOKEN_ACL_ID);
    // MintConfig: disc 1, bump, thaw on, freeze off, mint, freeze authority (pool), gating program.
    assert_eq!((c.data[0], c.data[2], c.data[3]), (1, 1, 0));
    assert_eq!(&c.data[4..36], env.fender.as_ref());
    assert_eq!(&c.data[36..68], env.pool.as_ref());
    assert_eq!(&c.data[68..100], bollard_v2::ACL_GATE_ID.as_ref());
    // The mint's freeze authority is now the Token ACL config.
    let mint = env.svm.get_account(&env.fender).unwrap();
    assert_eq!(&mint.data[50..82], config.as_ref());

    // Not on the list: Token ACL refuses the thaw.
    assert!(env.thaw_fender(&lender, &list).is_err());
    // On the list: thaw, then deposit.
    env.gate_add_wallet(&kyc, &list, &lender.pubkey());
    let m = assert_ok(env.thaw_fender(&lender, &list));
    println!("Token ACL thaw_permissionless (client, before first deposit): {} CU", m.compute_units_consumed);
    let ata = env.shares_ata(&lender.pubkey(), 1);
    assert_eq!(env.token_state(&ata), 1);
    let m = assert_ok(env.deposit(&lender, &l_usdc, 1, 2_000 * USDC));
    println!("deposit (gated Fender): {} CU", m.compute_units_consumed);
    assert_eq!(env.shares_of(&lender.pubkey(), 1), 2_000 * USDC);
    // Senior is unaffected: classic SPL, no thaw needed, freely transferable.
    assert_ok(env.deposit(&lender, &l_usdc, 0, 4_000 * USDC));
    let other = funded(&mut env);
    let senior = env.senior;
    let o_senior = env.ata(&other.pubkey(), &senior);
    let i = anchor_spl::token::spl_token::instruction::transfer_checked(
        &anchor_spl::token::ID,
        &env.shares_ata(&lender.pubkey(), 0),
        &senior,
        &o_senior,
        &lender.pubkey(),
        &[],
        USDC,
        6,
    )
    .unwrap();
    assert_ok(env.exec(vec![i], vec![lender.insecure_clone()]));

    // Fender cannot move to a wallet that is not allowlisted (its account stays frozen).
    let fender = env.fender;
    let o_fender = env.ata(&other.pubkey(), &fender);
    assert_eq!(env.token_state(&o_fender), 2);
    let xfer = |env: &Env, to: &Pubkey| {
        anchor_spl::token_2022::spl_token_2022::instruction::transfer_checked(
            &token_2022::ID,
            &env.shares_ata(&lender.pubkey(), 1),
            &fender,
            to,
            &lender.pubkey(),
            &[],
            USDC,
            6,
        )
        .unwrap()
    };
    let i = xfer(&env, &o_fender);
    assert!(env.exec(vec![i], vec![lender.insecure_clone()]).is_err());
    // Once allowlisted and thawed, it can.
    env.gate_add_wallet(&kyc, &list, &other.pubkey());
    assert_ok(env.thaw_fender(&other, &list));
    let i = xfer(&env, &o_fender);
    assert_ok(env.exec(vec![i], vec![lender.insecure_clone()]));
    assert_eq!(env.balance(&o_fender), USDC);

    // Redemption burns gated Fender through Token-2022.
    let before = env.balance(&l_usdc);
    assert_ok(env.redeem(&lender, &l_usdc, 1, 100 * USDC));
    assert!(env.balance(&l_usdc) > before);
    // A second gate_fender call replaces the lists (config already exists).
    let list2 = env.gate_create_list(&kyc);
    assert_ok(env.gate_fender(&[list, list2]));
    // A wallet must now be on both lists to thaw.
    let third = funded(&mut env);
    env.gate_add_wallet(&kyc, &list, &third.pubkey());
    let ixs = {
        let mut v = env.thaw_fender_ixs(&third.pubkey(), &list);
        let thaw = v.last_mut().unwrap();
        thaw.accounts.push(anchor_lang::solana_program::instruction::AccountMeta::new_readonly(list2, false));
        thaw.accounts.push(anchor_lang::solana_program::instruction::AccountMeta::new_readonly(
            gate_wallet_entry_pda(&list2, &third.pubkey()),
            false,
        ));
        v
    };
    assert!(env.exec(ixs.clone(), vec![third.insecure_clone()]).is_err());
    env.gate_add_wallet(&kyc, &list2, &third.pubkey());
    assert_ok(env.exec(ixs, vec![third.insecure_clone()]));
}

/// A gated pool with a Fender lockup: only a wallet whose Fender account the
/// gate has thawed can deposit; the shares wait in the (thawed) escrow and
/// unlock into that account.
#[test]
fn gated_fender_lockup_unlocks_into_a_thawed_account() {
    let mut env = Env::bare(anchor_spl::token::ID, &[]);
    env.load_token_acl();
    env.params.fender_gated = true;
    env.params.fender_lockup = 900;
    let usdc = env.usdc;
    assert_ok(env.init_pool(usdc));
    let kyc = funded(&mut env);
    let list = env.gate_create_list(&kyc);
    assert_ok(env.gate_fender(&[list]));
    let (lender, l_usdc) = env.user(5_000 * USDC);
    // Even a locked deposit (minted into the escrow) needs the lender's thawed
    // Fender account: not on the list, refused.
    assert_err(env.deposit(&lender, &l_usdc, 1, 2_000 * USDC), E::ShareAccountFrozen);
    env.gate_add_wallet(&kyc, &list, &lender.pubkey());
    assert_ok(env.thaw_fender(&lender, &list));
    let m = assert_ok(env.deposit(&lender, &l_usdc, 1, 2_000 * USDC));
    println!("deposit (gated Fender, locked): {} CU", m.compute_units_consumed);
    assert_eq!(env.balance(&env.fender_escrow), 2_000 * USDC);
    assert_err(env.unlock_fender(&lender), E::FenderLocked);
    env.warp(900);
    assert_ok(env.unlock_fender(&lender));
    assert_eq!(env.shares_of(&lender.pubkey(), 1), 2_000 * USDC);
    let ata = get_associated_token_address_with_program_id(&lender.pubkey(), &env.fender, &token_2022::ID);
    assert_eq!(env.token_state(&ata), 1);

    // Share metadata works for the Token-2022 Fender mint too.
    env.load_token_metadata();
    let council = env.authority.insecure_clone();
    assert_ok(env.set_share_metadata(&council, 1, "Bollard Fender", "bFND", "https://bollard.credit/f.json"));
    let fender = env.fender;
    let (ua, mint, name, symbol, _) = env.token_metadata(&fender);
    assert_eq!(
        (ua, mint, name.as_str(), symbol.as_str()),
        (council.pubkey(), fender, "Bollard Fender", "bFND")
    );
}

/// gate_fender only applies to a gated pool.
#[test]
fn gate_fender_rejects_a_classic_fender_pool() {
    let mut env = Env::new();
    env.load_token_acl();
    let kyc = funded(&mut env);
    let list = env.gate_create_list(&kyc);
    assert_err(env.gate_fender(&[list]), E::InvalidState);
    assert_eq!(env.pool_state().fender_token_program, anchor_spl::token::ID);
}
