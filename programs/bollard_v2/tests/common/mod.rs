//! LiteSVM harness for the Bollard v2 program. Loads the SBF build from
//! `target/deploy/bollard_v2.so`, so run `anchor build -p bollard_v2` before `cargo test`.
#![allow(dead_code)]

pub mod ext;
pub mod sha256;

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{
        instruction::{AccountMeta, Instruction},
        system_instruction,
    },
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::{
    associated_token::{
        self, get_associated_token_address_with_program_id, spl_associated_token_account,
    },
    token::{self, spl_token},
    token_2022::{self, spl_token_2022},
};
use bollard_v2::{
    accounts as acc, error::BollardError, instruction as ix, ChangeKind, CollateralAsset, Epoch,
    FenderLock, InitPoolParams, Line, LineApplication, LineTerms, PendingChange, Pool,
    RedeemRequest, IX_SYSVAR, MEMO_PROGRAM_ID, METADATA_SEED, PRICE_UPDATE_V2_DISC,
    PYTH_RECEIVER_ID, TOKEN_METADATA_ID,
};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;
use spl_token_2022::extension::ExtensionType;
use std::collections::HashMap;

pub type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

/// 1 stable token in base units (6 decimals).
pub const USDC: u64 = 1_000_000;
/// 1 SOL in lamports (9 decimals).
pub const SOL: u64 = 1_000_000_000;
pub const DAY: i64 = 86_400;
pub const T0: i64 = 1_764_000_000;

// Devnet demo pool parameters used throughout the tests.
pub const SENIOR_TARGET_BPS: u16 = 700;
pub const PROTOCOL_FEE_BPS: u16 = 1_100;
pub const BUFFER_BPS: u16 = 1_500;
pub const MIN_FENDER_BPS: u16 = 2_000;
pub const MAX_ATTESTATION_AGE: i64 = 3_600;
pub const LOOSEN_TIMELOCK: i64 = 120;
pub const CURE_WINDOW: i64 = 300;
pub const MAX_PRICE_AGE: i64 = 120;
pub const MAX_CONF_BPS: u16 = 200;
/// Demo pools use minutes: a 10-minute redemption epoch.
pub const EPOCH_LENGTH: i64 = 600;

/// Wrapped SOL (the native mint).
pub const NATIVE_MINT: Pubkey =
    anchor_lang::prelude::pubkey!("So11111111111111111111111111111111111111112");
/// Pyth SOL/USD feed id.
pub const SOL_FEED: [u8; 32] = [
    0xef, 0x0d, 0x8b, 0x6f, 0xda, 0x2c, 0xeb, 0xa4, 0x1d, 0xa1, 0x5d, 0x40, 0x95, 0xd1, 0xda, 0x39,
    0x2a, 0x0d, 0x2f, 0x8e, 0xd0, 0xc6, 0xc7, 0xbc, 0x0f, 0x4c, 0xfa, 0xc8, 0xc2, 0x80, 0xb5, 0x6d,
];

pub fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &bollard_v2::ID).0
}

pub fn label(s: &str) -> [u8; 32] {
    let mut l = [0u8; 32];
    l[..s.len()].copy_from_slice(s.as_bytes());
    l
}

fn bix<A: ToAccountMetas, D: InstructionData>(accounts: A, data: D) -> Instruction {
    Instruction {
        program_id: bollard_v2::ID,
        accounts: accounts.to_account_metas(None),
        data: data.data(),
    }
}

fn with_remaining(mut i: Instruction, extra: Vec<AccountMeta>) -> Instruction {
    i.accounts.extend(extra);
    i
}

/// Assert that a transaction failed with the given Bollard error.
pub fn assert_err(res: TxResult, e: BollardError) {
    let code: u32 = e.into();
    match res {
        Ok(_) => panic!("expected error {code} ({e:?}), transaction succeeded"),
        Err(f) => {
            let got = format!("{:?}", f.err);
            assert!(
                got.contains(&format!("Custom({code})")),
                "expected Custom({code}) {e:?}, got {got}\nlogs: {:#?}",
                f.meta.logs
            );
        }
    }
}

pub fn assert_ok(res: TxResult) -> TransactionMetadata {
    match res {
        Ok(m) => m,
        Err(f) => panic!("transaction failed: {:?}\nlogs: {:#?}", f.err, f.meta.logs),
    }
}

/// Count Anchor events (`Program data:` lines) emitted by a transaction.
pub fn event_count(meta: &TransactionMetadata) -> usize {
    meta.logs
        .iter()
        .filter(|l| l.starts_with("Program data: "))
        .count()
}

pub struct LineCtx {
    pub line: Pubkey,
    /// The line's vault for the pool's stable mint.
    pub vault: Pubkey,
    pub borrower: Keypair,
    pub borrower_usdc: Pubkey,
    pub wallet: Keypair,
    pub wallet_usdc: Pubkey,
}

pub struct Env {
    pub svm: LiteSVM,
    /// Fee payer and test-mint authority.
    pub payer: Keypair,
    /// The program's upgrade authority (the only key allowed to `initialize_pool`).
    pub deployer: Keypair,
    pub authority: Keypair,
    pub guardian: Keypair,
    pub harbor: Keypair,
    /// The pool's stable mint and its token program.
    pub usdc: Pubkey,
    pub stable_program: Pubkey,
    pub pool: Pubkey,
    pub cash: Pubkey,
    pub senior: Pubkey,
    pub fender: Pubkey,
    pub senior_escrow: Pubkey,
    pub fender_escrow: Pubkey,
    /// Token program of the Fender mint (SPL Token, or Token-2022 when gated).
    pub fender_program: Pubkey,
    pub params: InitPoolParams,
    /// Pyth price account per collateral mint.
    pub prices: HashMap<Pubkey, Pubkey>,
}

impl Env {
    /// Fresh SVM with test USDC (classic SPL Token), an initialized pool and
    /// USDC registered as par collateral.
    pub fn new() -> Self {
        Self::with(token::ID, &[], |_| {})
    }

    /// Fresh SVM whose stable mint lives under `program` (with Token-2022
    /// `extensions`), a pool initialized with `f(params)`, and the stable
    /// registered as par collateral.
    pub fn with(
        program: Pubkey,
        extensions: &[ExtensionType],
        f: impl FnOnce(&mut InitPoolParams),
    ) -> Self {
        let mut env = Self::bare(program, extensions);
        f(&mut env.params);
        let usdc = env.usdc;
        assert_ok(env.init_pool(usdc));
        assert_ok(env.add_asset(&usdc, [0; 32], 0, 10_000));
        env
    }

    /// Fresh SVM with a stable mint, no pool yet.
    pub fn bare(program: Pubkey, extensions: &[ExtensionType]) -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program(
            bollard_v2::ID,
            include_bytes!("../../../../target/deploy/bollard_v2.so"),
        )
        .unwrap();
        let mut clock: Clock = svm.get_sysvar();
        clock.unix_timestamp = T0;
        svm.set_sysvar(&clock);

        let payer = Keypair::new();
        let deployer = Keypair::new();
        let authority = Keypair::new();
        let guardian = Keypair::new();
        let harbor = Keypair::new();
        for k in [&payer, &deployer, &authority, &guardian, &harbor] {
            svm.airdrop(&k.pubkey(), 100_000_000_000).unwrap();
        }
        set_upgrade_authority(&mut svm, Some(deployer.pubkey()));
        let params = InitPoolParams {
            authority: authority.pubkey(),
            guardian: guardian.pubkey(),
            harbormaster: harbor.pubkey(),
            senior_target_bps: SENIOR_TARGET_BPS,
            protocol_fee_bps: PROTOCOL_FEE_BPS,
            buffer_bps: BUFFER_BPS,
            min_fender_bps: MIN_FENDER_BPS,
            max_attestation_age: MAX_ATTESTATION_AGE,
            loosen_timelock: LOOSEN_TIMELOCK,
            cure_window: CURE_WINDOW,
            max_price_age: MAX_PRICE_AGE,
            max_conf_bps: MAX_CONF_BPS,
            epoch_length: EPOCH_LENGTH,
            fender_lockup: 0,
            window_period: 0,
            window_length: 0,
            credential: Pubkey::default(),
            lender_schema: Pubkey::default(),
            professional_schema: Pubkey::default(),
            fender_gated: false,
        };
        let mut env = Env {
            svm,
            payer,
            deployer,
            authority,
            guardian,
            harbor,
            usdc: Pubkey::default(),
            stable_program: program,
            pool: Pubkey::default(),
            cash: Pubkey::default(),
            senior: Pubkey::default(),
            fender: Pubkey::default(),
            senior_escrow: Pubkey::default(),
            fender_escrow: Pubkey::default(),
            fender_program: token::ID,
            params,
            prices: HashMap::new(),
        };
        env.usdc = if program == token::ID {
            env.create_mint(6)
        } else {
            env.create_mint_2022(6, extensions)
        };
        env
    }

    // ---------- plumbing ----------

    pub fn exec(&mut self, ixs: Vec<Instruction>, signers: Vec<Keypair>) -> TxResult {
        let mut all: Vec<&Keypair> = vec![&self.payer];
        for s in signers.iter() {
            if !all.iter().any(|k| k.pubkey() == s.pubkey()) {
                all.push(s);
            }
        }
        let msg = Message::new_with_blockhash(
            &ixs,
            Some(&self.payer.pubkey()),
            &self.svm.latest_blockhash(),
        );
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &all).unwrap();
        let res = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        res
    }

    pub fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }

    pub fn warp(&mut self, secs: i64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp += secs;
        clock.slot += 1;
        self.svm.set_sysvar(&clock);
    }

    /// Write an arbitrary (non-executable) account, using the payer's account as a template.
    pub fn put_account(&mut self, addr: &Pubkey, lamports: u64, data: Vec<u8>, owner: Pubkey) {
        let mut a = self.svm.get_account(&self.payer.pubkey()).unwrap();
        a.lamports = lamports;
        a.data = data;
        a.owner = owner;
        a.executable = false;
        self.svm.set_account(*addr, a).unwrap();
    }

    pub fn owner_of(&self, account: &Pubkey) -> Pubkey {
        self.svm.get_account(account).unwrap().owner
    }

    /// Classic SPL Token mint, mint authority = payer.
    pub fn create_mint(&mut self, decimals: u8) -> Pubkey {
        let mint = Keypair::new();
        let rent = self.svm.minimum_balance_for_rent_exemption(82);
        let ixs = vec![
            system_instruction::create_account(
                &self.payer.pubkey(),
                &mint.pubkey(),
                rent,
                82,
                &token::ID,
            ),
            spl_token::instruction::initialize_mint2(
                &token::ID,
                &mint.pubkey(),
                &self.payer.pubkey(),
                None,
                decimals,
            )
            .unwrap(),
        ];
        let key = mint.pubkey();
        assert_ok(self.exec(ixs, vec![mint]));
        key
    }

    /// Token-2022 mint with the given extensions, mint and freeze authority = payer.
    pub fn create_mint_2022(&mut self, decimals: u8, exts: &[ExtensionType]) -> Pubkey {
        use spl_token_2022::extension::{
            default_account_state, metadata_pointer, pausable, transfer_fee, transfer_hook,
        };
        let mint = Keypair::new();
        let m = mint.pubkey();
        let p = self.payer.pubkey();
        let t = token_2022::ID;
        let space =
            ExtensionType::try_calculate_account_len::<spl_token_2022::state::Mint>(exts).unwrap();
        let rent = self.svm.minimum_balance_for_rent_exemption(space);
        let mut ixs = vec![system_instruction::create_account(
            &p,
            &m,
            rent,
            space as u64,
            &t,
        )];
        for e in exts {
            ixs.push(match e {
                ExtensionType::TransferHook => {
                    transfer_hook::instruction::initialize(&t, &m, Some(p), None).unwrap()
                }
                ExtensionType::Pausable => pausable::instruction::initialize(&t, &m, &p).unwrap(),
                ExtensionType::PermanentDelegate => {
                    spl_token_2022::instruction::initialize_permanent_delegate(&t, &m, &p).unwrap()
                }
                ExtensionType::MetadataPointer => {
                    metadata_pointer::instruction::initialize(&t, &m, Some(p), Some(m)).unwrap()
                }
                ExtensionType::MintCloseAuthority => {
                    spl_token_2022::instruction::initialize_mint_close_authority(&t, &m, Some(&p))
                        .unwrap()
                }
                ExtensionType::TransferFeeConfig => {
                    transfer_fee::instruction::initialize_transfer_fee_config(
                        &t,
                        &m,
                        Some(&p),
                        Some(&p),
                        10,
                        1_000_000,
                    )
                    .unwrap()
                }
                ExtensionType::DefaultAccountState => {
                    default_account_state::instruction::initialize_default_account_state(
                        &t,
                        &m,
                        &spl_token_2022::state::AccountState::Frozen,
                    )
                    .unwrap()
                }
                other => panic!("extension {other:?} not supported by the harness"),
            });
        }
        ixs.push(
            spl_token_2022::instruction::initialize_mint2(&t, &m, &p, Some(&p), decimals).unwrap(),
        );
        assert_ok(self.exec(ixs, vec![mint]));
        m
    }

    /// The native mint (wrapped SOL), created at its canonical address.
    pub fn native_mint(&mut self) -> Pubkey {
        if self.svm.get_account(&NATIVE_MINT).is_none() {
            let mut data = vec![0u8; 82];
            data[44] = 9; // decimals
            data[45] = 1; // is_initialized
            let lamports = self.svm.minimum_balance_for_rent_exemption(82);
            self.put_account(&NATIVE_MINT, lamports, data, token::ID);
        }
        NATIVE_MINT
    }

    /// ATA for `owner` and `mint` under the mint's token program.
    pub fn ata(&mut self, owner: &Pubkey, mint: &Pubkey) -> Pubkey {
        let program = self.owner_of(mint);
        let ix = spl_associated_token_account::instruction::create_associated_token_account(
            &self.payer.pubkey(),
            owner,
            mint,
            &program,
        );
        assert_ok(self.exec(vec![ix], vec![]));
        get_associated_token_address_with_program_id(owner, mint, &program)
    }

    pub fn ata_addr(&self, owner: &Pubkey, mint: &Pubkey) -> Pubkey {
        get_associated_token_address_with_program_id(owner, mint, &self.owner_of(mint))
    }

    /// Mint test tokens (payer is the mint authority). For the native mint, wrap lamports.
    pub fn mint_to(&mut self, mint: &Pubkey, to: &Pubkey, amount: u64) {
        if *mint == NATIVE_MINT {
            let ixs = vec![
                system_instruction::transfer(&self.payer.pubkey(), to, amount),
                spl_token::instruction::sync_native(&token::ID, to).unwrap(),
            ];
            assert_ok(self.exec(ixs, vec![]));
            return;
        }
        let program = self.owner_of(mint);
        let ix = spl_token_2022::instruction::mint_to(
            &program,
            mint,
            to,
            &self.payer.pubkey(),
            &[],
            amount,
        )
        .unwrap();
        assert_ok(self.exec(vec![ix], vec![]));
    }

    pub fn mint_usdc(&mut self, to: &Pubkey, amount: u64) {
        let usdc = self.usdc;
        self.mint_to(&usdc, to, amount);
    }

    /// New funded wallet with a stable ATA holding `usdc` base units.
    pub fn user(&mut self, usdc: u64) -> (Keypair, Pubkey) {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 10_000_000_000).unwrap();
        let usdc_mint = self.usdc;
        let ata = self.ata(&kp.pubkey(), &usdc_mint);
        if usdc > 0 {
            self.mint_usdc(&ata, usdc);
        }
        (kp, ata)
    }

    pub fn balance(&self, token_account: &Pubkey) -> u64 {
        let a = self.svm.get_account(token_account).unwrap();
        u64::from_le_bytes(a.data[64..72].try_into().unwrap())
    }

    pub fn supply(&self, mint: &Pubkey) -> u64 {
        let a = self.svm.get_account(mint).unwrap();
        u64::from_le_bytes(a.data[36..44].try_into().unwrap())
    }

    fn get<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        let a = self.svm.get_account(key).unwrap();
        T::try_deserialize(&mut &a.data[..]).unwrap()
    }

    pub fn exists(&self, key: &Pubkey) -> bool {
        self.svm
            .get_account(key)
            .is_some_and(|a| a.lamports > 0 && !a.data.is_empty())
    }

    pub fn pool_state(&self) -> Pool {
        self.get(&self.pool)
    }
    pub fn line_state(&self, line: &Pubkey) -> Line {
        self.get(line)
    }
    pub fn change_state(&self, change: &Pubkey) -> PendingChange {
        self.get(change)
    }
    pub fn asset_state(&self, mint: &Pubkey) -> CollateralAsset {
        self.get(&self.asset_pda(mint))
    }
    pub fn request_state(&self, owner: &Pubkey) -> RedeemRequest {
        self.get(&self.request_pda(owner))
    }
    pub fn epoch_state(&self, id: u32) -> Epoch {
        self.get(&self.epoch_pda(id))
    }
    pub fn lock_state(&self, owner: &Pubkey) -> FenderLock {
        self.get(&self.lock_pda(owner))
    }
    pub fn application_state(&self, app: &Pubkey) -> LineApplication {
        self.get(app)
    }

    /// (pool_value, senior_value, fender_value) computed exactly as the program does.
    pub fn values(&self) -> (u64, u64, u64) {
        let p = self.pool_state();
        let pv = bollard_v2::math::pool_value(&bollard_v2::math::PoolBook {
            cash: p.cash,
            fees_owed: p.fees_owed,
            pending_payouts: p.pending_payouts,
            total_principal_out: p.total_principal_out,
            interest_receivable: p.interest_receivable,
            recovery_value: p.recovery_value,
            expected_loss: p.expected_loss,
        });
        let (s, f) = bollard_v2::math::split(pv, p.senior_claim);
        (pv, s, f)
    }

    // ---------- PDAs ----------

    pub fn asset_pda(&self, mint: &Pubkey) -> Pubkey {
        pda(&[b"collateral_asset", self.pool.as_ref(), mint.as_ref()])
    }
    pub fn recovery_pda(&self, mint: &Pubkey) -> Pubkey {
        pda(&[b"recovery", self.pool.as_ref(), mint.as_ref()])
    }
    pub fn vault_pda(line: &Pubkey, mint: &Pubkey) -> Pubkey {
        pda(&[b"collateral", line.as_ref(), mint.as_ref()])
    }
    pub fn request_pda(&self, owner: &Pubkey) -> Pubkey {
        pda(&[b"redeem", self.pool.as_ref(), owner.as_ref()])
    }
    pub fn epoch_pda(&self, id: u32) -> Pubkey {
        pda(&[b"epoch", self.pool.as_ref(), &id.to_le_bytes()])
    }
    pub fn lock_pda(&self, owner: &Pubkey) -> Pubkey {
        pda(&[b"fender_lock", self.pool.as_ref(), owner.as_ref()])
    }
    pub fn application_pda(&self, id: u32) -> Pubkey {
        pda(&[b"application", self.pool.as_ref(), &id.to_le_bytes()])
    }

    // ---------- Pyth ----------

    /// Write a synthetic Pyth `PriceUpdateV2` account (Full verification) at `addr`.
    pub fn write_price(
        &mut self,
        addr: &Pubkey,
        feed: [u8; 32],
        price: i64,
        conf: u64,
        expo: i32,
        publish_time: i64,
    ) {
        self.write_price_raw(
            addr,
            PYTH_RECEIVER_ID,
            1,
            feed,
            price,
            conf,
            expo,
            publish_time,
        );
    }

    #[allow(clippy::too_many_arguments)]
    pub fn write_price_raw(
        &mut self,
        addr: &Pubkey,
        owner: Pubkey,
        verification: u8,
        feed: [u8; 32],
        price: i64,
        conf: u64,
        expo: i32,
        publish_time: i64,
    ) {
        let mut d = Vec::with_capacity(134);
        d.extend_from_slice(&PRICE_UPDATE_V2_DISC);
        d.extend_from_slice(&[7u8; 32]); // write authority
        d.push(verification);
        if verification == 0 {
            d.push(3); // Partial { num_signatures }
        }
        d.extend_from_slice(&feed);
        d.extend_from_slice(&price.to_le_bytes());
        d.extend_from_slice(&conf.to_le_bytes());
        d.extend_from_slice(&expo.to_le_bytes());
        d.extend_from_slice(&publish_time.to_le_bytes());
        d.extend_from_slice(&(publish_time - 1).to_le_bytes());
        d.extend_from_slice(&price.to_le_bytes());
        d.extend_from_slice(&conf.to_le_bytes());
        d.extend_from_slice(&1u64.to_le_bytes()); // posted slot
        d.resize(134, 0);
        let lamports = self.svm.minimum_balance_for_rent_exemption(134);
        self.put_account(addr, lamports, d, owner);
    }

    /// Set the price used for `mint` (USD with 8 decimals, like Pyth crypto feeds),
    /// published now, with conf = 0.1% of price.
    pub fn set_price(&mut self, mint: &Pubkey, feed: [u8; 32], usd_e8: i64) {
        let now = self.now();
        let addr = *self
            .prices
            .entry(*mint)
            .or_insert_with(|| Keypair::new().pubkey());
        self.write_price(&addr, feed, usd_e8, (usd_e8 / 1_000) as u64, -8, now);
    }

    // ---------- valuation ----------

    /// Valuation remaining accounts for `line`'s allocated slots, plus `extra`
    /// (an asset about to be posted for the first time).
    pub fn valuation_with(&self, line: &Pubkey, extra: Option<&Pubkey>) -> Vec<AccountMeta> {
        let l = self.line_state(line);
        let mut mints: Vec<Pubkey> = l
            .positions
            .iter()
            .filter(|p| p.mint != Pubkey::default())
            .map(|p| p.mint)
            .collect();
        if let Some(m) = extra {
            if !mints.contains(m) {
                mints.push(*m);
            }
        }
        let mut out = vec![];
        for m in mints {
            let asset = self.asset_state(&m);
            out.push(AccountMeta::new_readonly(self.asset_pda(&m), false));
            if asset.feed_id != [0; 32] {
                out.push(AccountMeta::new_readonly(self.prices[&m], false));
            }
        }
        out
    }

    pub fn valuation(&self, line: &Pubkey) -> Vec<AccountMeta> {
        self.valuation_with(line, None)
    }

    // ---------- pool ----------

    pub fn init_pool(&mut self, usdc: Pubkey) -> TxResult {
        let deployer = self.deployer.insecure_clone();
        self.init_pool_by(&deployer, usdc)
    }

    /// `initialize_pool` signed (and paid) by `signer`, which must be the upgrade authority.
    pub fn init_pool_by(&mut self, signer: &Keypair, usdc: Pubkey) -> TxResult {
        let i = self.init_pool_ix(&signer.pubkey(), usdc, program_data_address());
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    /// `initialize_pool` with an explicit ProgramData account (sets the Env's pool addresses).
    pub fn init_pool_ix(&mut self, signer: &Pubkey, usdc: Pubkey, program_data: Pubkey) -> Instruction {
        let pool = pda(&[b"pool", usdc.as_ref()]);
        self.pool = pool;
        self.cash = pda(&[b"cash", pool.as_ref()]);
        self.senior = pda(&[b"senior", pool.as_ref()]);
        self.fender = pda(&[b"fender", pool.as_ref()]);
        self.senior_escrow = pda(&[b"senior_escrow", pool.as_ref()]);
        self.fender_escrow = pda(&[b"fender_escrow", pool.as_ref()]);
        let program = self.owner_of(&usdc);
        self.fender_program = if self.params.fender_gated {
            token_2022::ID
        } else {
            token::ID
        };
        bix(
            acc::InitializePool {
                deployer: *signer,
                program_data,
                stable_mint: usdc,
                pool,
                cash_vault: self.cash,
                senior_mint: self.senior,
                fender_mint: self.fender,
                senior_escrow: self.senior_escrow,
                fender_escrow: self.fender_escrow,
                instructions: IX_SYSVAR,
                stable_token_program: program,
                token_program: token::ID,
                fender_token_program: self.fender_program,
                system_program: anchor_lang::system_program::ID,
            },
            ix::InitializePool {
                params: self.params.clone(),
            },
        )
    }

    pub fn add_asset_ix(
        &self,
        signer: &Pubkey,
        mint: &Pubkey,
        feed: [u8; 32],
        haircut: u16,
        max_share: u16,
    ) -> Instruction {
        bix(
            acc::AddCollateralAsset {
                authority: *signer,
                pool: self.pool,
                mint: *mint,
                asset: self.asset_pda(mint),
                recovery_vault: self.recovery_pda(mint),
                token_program: self.owner_of(mint),
                instructions: IX_SYSVAR,
                system_program: anchor_lang::system_program::ID,
            },
            ix::AddCollateralAsset {
                feed_id: feed,
                haircut_bps: haircut,
                max_share_bps: max_share,
            },
        )
    }

    pub fn add_asset(
        &mut self,
        mint: &Pubkey,
        feed: [u8; 32],
        haircut: u16,
        max_share: u16,
    ) -> TxResult {
        let i = self.add_asset_ix(&self.authority.pubkey(), mint, feed, haircut, max_share);
        self.exec(vec![i], vec![self.authority.insecure_clone()])
    }

    /// Queue `kind` on `target`, wait out the timelock and execute it (target for
    /// the Pool kinds: the new key; executed against the pool).
    pub fn timelocked(&mut self, target: &Pubkey, kind: ChangeKind, value: u64) -> Pubkey {
        let council = self.authority.insecure_clone();
        let (r, change) = self.queue_change(&council, target, kind, value);
        assert_ok(r);
        self.warp(LOOSEN_TIMELOCK);
        let exec_target = if kind as u8 >= ChangeKind::TransferAuthority as u8 {
            self.pool
        } else {
            *target
        };
        assert_ok(self.execute_change(&exec_target, &change));
        change
    }

    /// Register an asset and list it: new assets start disabled, so this queues
    /// `AllowPar` (par-priced mints other than the stable) and `EnableAsset` and
    /// waits out the timelock for each.
    pub fn list_asset(&mut self, mint: &Pubkey, feed: [u8; 32], haircut: u16, max_share: u16) {
        assert_ok(self.add_asset(mint, feed, haircut, max_share));
        let asset = self.asset_pda(mint);
        if feed == [0; 32] && *mint != self.usdc {
            self.timelocked(&asset, ChangeKind::AllowPar, 0);
        }
        self.timelocked(&asset, ChangeKind::EnableAsset, 0);
    }

    /// Register and list wrapped SOL priced from Pyth SOL/USD at `usd_e8`.
    pub fn add_sol(&mut self, haircut: u16, max_share: u16, usd_e8: i64) -> Pubkey {
        let sol = self.native_mint();
        self.list_asset(&sol, SOL_FEED, haircut, max_share);
        self.set_price(&sol, SOL_FEED, usd_e8);
        sol
    }

    pub fn tighten_asset(
        &mut self,
        signer: &Keypair,
        mint: &Pubkey,
        action: u8,
        value: u16,
    ) -> TxResult {
        let i = bix(
            acc::TightenAsset {
                signer: signer.pubkey(),
                pool: self.pool,
                asset: self.asset_pda(mint),
                instructions: IX_SYSVAR,
            },
            ix::TightenAsset { action, value },
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn share_mint(&self, tranche: u8) -> Pubkey {
        if tranche == 0 {
            self.senior
        } else {
            self.fender
        }
    }

    /// Token program of the share mint of `tranche`.
    pub fn share_program(&self, tranche: u8) -> Pubkey {
        if tranche == 0 {
            token::ID
        } else {
            self.fender_program
        }
    }

    pub fn deposit_ix(
        &self,
        lender: &Pubkey,
        lender_usdc: &Pubkey,
        tranche: u8,
        amount: u64,
    ) -> Instruction {
        self.deposit_ix_with(lender, lender_usdc, tranche, amount, 0, None)
    }

    pub fn deposit_ix_with(
        &self,
        lender: &Pubkey,
        lender_usdc: &Pubkey,
        tranche: u8,
        amount: u64,
        min_shares: u64,
        attestation: Option<Pubkey>,
    ) -> Instruction {
        let share_mint = self.share_mint(tranche);
        let share_program = self.share_program(tranche);
        bix(
            acc::Deposit {
                lender: *lender,
                pool: self.pool,
                stable_mint: self.usdc,
                cash_vault: self.cash,
                share_mint,
                lender_stable: *lender_usdc,
                lender_shares: get_associated_token_address_with_program_id(
                    lender,
                    &share_mint,
                    &share_program,
                ),
                fender_escrow: self.fender_escrow,
                fender_lock: self.lock_pda(lender),
                attestation,
                stable_token_program: self.stable_program,
                share_token_program: share_program,
                associated_token_program: associated_token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::Deposit {
                tranche,
                amount,
                min_shares,
            },
        )
    }

    pub fn deposit(
        &mut self,
        lender: &Keypair,
        lender_usdc: &Pubkey,
        tranche: u8,
        amount: u64,
    ) -> TxResult {
        let i = self.deposit_ix(&lender.pubkey(), lender_usdc, tranche, amount);
        self.exec(vec![i], vec![lender.insecure_clone()])
    }

    pub fn shares_ata(&self, owner: &Pubkey, tranche: u8) -> Pubkey {
        get_associated_token_address_with_program_id(
            owner,
            &self.share_mint(tranche),
            &self.share_program(tranche),
        )
    }

    pub fn shares_of(&self, owner: &Pubkey, tranche: u8) -> u64 {
        let ata = self.shares_ata(owner, tranche);
        if self
            .svm
            .get_account(&ata)
            .is_some_and(|a| a.data.len() >= 72)
        {
            self.balance(&ata)
        } else {
            0
        }
    }

    /// Fender instant redemption (tranche 1; tranche 0 is rejected by the program).
    pub fn redeem(
        &mut self,
        lender: &Keypair,
        lender_usdc: &Pubkey,
        tranche: u8,
        shares: u64,
    ) -> TxResult {
        self.redeem_with(lender, lender_usdc, tranche, shares, 0)
    }

    pub fn redeem_with(
        &mut self,
        lender: &Keypair,
        lender_usdc: &Pubkey,
        tranche: u8,
        shares: u64,
        min_payout: u64,
    ) -> TxResult {
        let i = bix(
            acc::Redeem {
                lender: lender.pubkey(),
                pool: self.pool,
                stable_mint: self.usdc,
                cash_vault: self.cash,
                senior_mint: self.senior,
                fender_mint: self.fender,
                lender_shares: self.shares_ata(&lender.pubkey(), tranche),
                lender_stable: *lender_usdc,
                stable_token_program: self.stable_program,
                fender_token_program: self.fender_program,
            },
            ix::Redeem {
                tranche,
                shares,
                min_payout,
            },
        );
        self.exec(vec![i], vec![lender.insecure_clone()])
    }

    pub fn unlock_fender(&mut self, owner: &Keypair) -> TxResult {
        let i = bix(
            acc::UnlockFender {
                owner: owner.pubkey(),
                pool: self.pool,
                fender_mint: self.fender,
                fender_escrow: self.fender_escrow,
                fender_lock: self.lock_pda(&owner.pubkey()),
                owner_shares: self.shares_ata(&owner.pubkey(), 1),
                token_program: self.fender_program,
                associated_token_program: associated_token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::UnlockFender {},
        );
        self.exec(vec![i], vec![owner.insecure_clone()])
    }

    pub fn request_redeem(&mut self, owner: &Keypair, shares: u64) -> TxResult {
        let i = bix(
            acc::RequestRedeem {
                owner: owner.pubkey(),
                pool: self.pool,
                senior_mint: self.senior,
                owner_shares: self.shares_ata(&owner.pubkey(), 0),
                senior_escrow: self.senior_escrow,
                request: self.request_pda(&owner.pubkey()),
                token_program: token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::RequestRedeem { shares },
        );
        self.exec(vec![i], vec![owner.insecure_clone()])
    }

    pub fn cancel_redeem(&mut self, owner: &Keypair, shares: u64) -> TxResult {
        let i = bix(
            acc::CancelRedeem {
                owner: owner.pubkey(),
                pool: self.pool,
                senior_mint: self.senior,
                senior_escrow: self.senior_escrow,
                owner_shares: self.shares_ata(&owner.pubkey(), 0),
                request: self.request_pda(&owner.pubkey()),
                token_program: token::ID,
            },
            ix::CancelRedeem { shares },
        );
        self.exec(vec![i], vec![owner.insecure_clone()])
    }

    pub fn process_epoch(&mut self) -> TxResult {
        let id = self.pool_state().epoch_id;
        let i = bix(
            acc::ProcessEpoch {
                payer: self.payer.pubkey(),
                pool: self.pool,
                senior_mint: self.senior,
                senior_escrow: self.senior_escrow,
                epoch: self.epoch_pda(id),
                token_program: token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::ProcessEpoch {},
        );
        self.exec(vec![i], vec![])
    }

    /// Wait out the open epoch and process it.
    pub fn end_epoch(&mut self) -> TransactionMetadata {
        let ends = self.pool_state().epoch_ends_at;
        let now = self.now();
        if ends > now {
            self.warp(ends - now);
        }
        assert_ok(self.process_epoch())
    }

    /// claim_redeem with the request's processed epochs (that exist) as remaining accounts.
    /// claim_redeem with the request's processed epochs (that exist): the first in
    /// the typed `epoch` slot, the rest as remaining accounts.
    pub fn claim_redeem(&mut self, owner: &Keypair, owner_usdc: &Pubkey) -> TxResult {
        let req = self.request_pda(&owner.pubkey());
        let mut epochs = vec![];
        if self.exists(&req) {
            let r = self.request_state(&owner.pubkey());
            let current = self.pool_state().epoch_id;
            for id in r.epoch..current {
                let e = self.epoch_pda(id);
                if self.exists(&e) {
                    epochs.push(e);
                }
            }
        }
        let first = if epochs.is_empty() {
            None
        } else {
            Some(epochs.remove(0))
        };
        self.claim_redeem_with(owner, owner_usdc, first, epochs, 0)
    }

    pub fn claim_redeem_with(
        &mut self,
        owner: &Keypair,
        owner_usdc: &Pubkey,
        first: Option<Pubkey>,
        rest: Vec<Pubkey>,
        min_payout: u64,
    ) -> TxResult {
        let i = bix(
            acc::ClaimRedeem {
                owner: owner.pubkey(),
                pool: self.pool,
                stable_mint: self.usdc,
                cash_vault: self.cash,
                owner_stable: *owner_usdc,
                request: self.request_pda(&owner.pubkey()),
                epoch: first,
                stable_token_program: self.stable_program,
            },
            ix::ClaimRedeem { min_payout },
        );
        let rest = rest
            .into_iter()
            .map(|e| AccountMeta::new_readonly(e, false))
            .collect();
        self.exec(vec![with_remaining(i, rest)], vec![owner.insecure_clone()])
    }

    /// Senior exit: request, wait out the epoch, process, claim. Returns the amount paid.
    pub fn redeem_senior(&mut self, owner: &Keypair, owner_usdc: &Pubkey, shares: u64) -> u64 {
        assert_ok(self.request_redeem(owner, shares));
        self.end_epoch();
        let before = self.balance(owner_usdc);
        assert_ok(self.claim_redeem(owner, owner_usdc));
        self.balance(owner_usdc) - before
    }

    // ---------- lines ----------

    /// Default line terms: SWL 1,000, 11% APR, 35% min / 30% call collateral,
    /// 5,000 equity covenant, one-year maturity.
    pub fn line_terms(&self, draw_wallet: Pubkey) -> LineTerms {
        LineTerms {
            draw_wallet,
            label: label("Devnet demo desk"),
            limit: 1_000 * USDC,
            rate_bps: 1_100,
            min_collateral_bps: 3_500,
            call_collateral_bps: 3_000,
            min_equity: 5_000 * USDC,
            maturity: self.now() + 365 * DAY,
        }
    }

    pub fn next_line(&self) -> Pubkey {
        let id = self.pool_state().line_count;
        pda(&[b"line", self.pool.as_ref(), &id.to_le_bytes()])
    }

    pub fn open_line_ix(&self, borrower: Pubkey, terms: LineTerms) -> (Instruction, Pubkey) {
        let line = self.next_line();
        let i = bix(
            acc::OpenLine {
                authority: self.authority.pubkey(),
                pool: self.pool,
                line,
                instructions: IX_SYSVAR,
                system_program: anchor_lang::system_program::ID,
            },
            ix::OpenLine { borrower, terms },
        );
        (i, line)
    }

    /// Open a line for a new borrower (with `borrower_usdc` in its wallet) and a separate draw wallet.
    pub fn open_line_with(
        &mut self,
        borrower_usdc: u64,
        f: impl FnOnce(&mut LineTerms),
    ) -> LineCtx {
        let (borrower, b_usdc) = self.user(borrower_usdc);
        let (wallet, w_usdc) = self.user(0);
        let mut terms = self.line_terms(wallet.pubkey());
        f(&mut terms);
        let (i, line) = self.open_line_ix(borrower.pubkey(), terms);
        assert_ok(self.exec(vec![i], vec![self.authority.insecure_clone()]));
        LineCtx {
            line,
            vault: Self::vault_pda(&line, &self.usdc),
            borrower,
            borrower_usdc: b_usdc,
            wallet,
            wallet_usdc: w_usdc,
        }
    }

    pub fn request_line(&mut self, borrower: &Keypair, terms: LineTerms) -> (TxResult, Pubkey) {
        let app = self.application_pda(self.pool_state().application_count);
        let i = bix(
            acc::RequestLine {
                borrower: borrower.pubkey(),
                pool: self.pool,
                application: app,
                system_program: anchor_lang::system_program::ID,
            },
            ix::RequestLine { terms },
        );
        (self.exec(vec![i], vec![borrower.insecure_clone()]), app)
    }

    pub fn approve_line(&mut self, signer: &Keypair, app: &Pubkey) -> (TxResult, Pubkey) {
        let line = self.next_line();
        let i = bix(
            acc::ApproveLine {
                authority: signer.pubkey(),
                pool: self.pool,
                application: *app,
                line,
                instructions: IX_SYSVAR,
                system_program: anchor_lang::system_program::ID,
            },
            ix::ApproveLine {},
        );
        (self.exec(vec![i], vec![signer.insecure_clone()]), line)
    }

    pub fn reject_line(&mut self, signer: &Keypair, app: &Pubkey) -> TxResult {
        let i = bix(
            acc::RejectLine {
                authority: signer.pubkey(),
                pool: self.pool,
                application: *app,
                instructions: IX_SYSVAR,
            },
            ix::RejectLine {},
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn close_line(&mut self, signer: &Keypair, line: &Pubkey) -> TxResult {
        let i = bix(
            acc::CloseLine {
                signer: signer.pubkey(),
                pool: self.pool,
                line: *line,
            },
            ix::CloseLine {},
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn activate(&mut self, line: &Pubkey) -> TxResult {
        let i = bix(acc::ActivateLine { line: *line }, ix::ActivateLine {});
        self.exec(vec![i], vec![])
    }

    // ---------- collateral ----------

    pub fn post_collateral_ix(
        &self,
        payer: &Pubkey,
        source: &Pubkey,
        line: &Pubkey,
        mint: &Pubkey,
        amount: u64,
        valued: bool,
    ) -> Instruction {
        let i = bix(
            acc::PostCollateral {
                payer: *payer,
                pool: self.pool,
                line: *line,
                asset: self.asset_pda(mint),
                mint: *mint,
                collateral_vault: Self::vault_pda(line, mint),
                source: *source,
                token_program: self.owner_of(mint),
                system_program: anchor_lang::system_program::ID,
            },
            ix::PostCollateral { amount },
        );
        let extra = if valued {
            self.valuation_with(line, Some(mint))
        } else {
            vec![]
        };
        with_remaining(i, extra)
    }

    /// Post `amount` of `mint` with valuation accounts (cures a call right away).
    pub fn post_collateral_of(
        &mut self,
        payer: &Keypair,
        source: &Pubkey,
        line: &Pubkey,
        mint: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = self.post_collateral_ix(&payer.pubkey(), source, line, mint, amount, true);
        self.exec(vec![i], vec![payer.insecure_clone()])
    }

    /// Post stable collateral.
    pub fn post_collateral(
        &mut self,
        payer: &Keypair,
        source: &Pubkey,
        line: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let usdc = self.usdc;
        self.post_collateral_of(payer, source, line, &usdc, amount)
    }

    pub fn withdraw_collateral_of(
        &mut self,
        borrower: &Keypair,
        dest: &Pubkey,
        line: &Pubkey,
        mint: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = bix(
            acc::WithdrawCollateral {
                borrower: borrower.pubkey(),
                pool: self.pool,
                line: *line,
                asset: self.asset_pda(mint),
                mint: *mint,
                collateral_vault: Self::vault_pda(line, mint),
                destination: *dest,
                token_program: self.owner_of(mint),
            },
            ix::WithdrawCollateral { amount },
        );
        let i = with_remaining(i, self.valuation(line));
        self.exec(vec![i], vec![borrower.insecure_clone()])
    }

    pub fn withdraw_collateral(
        &mut self,
        borrower: &Keypair,
        dest: &Pubkey,
        line: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let usdc = self.usdc;
        self.withdraw_collateral_of(borrower, dest, line, &usdc, amount)
    }

    // ---------- attest / draw / repay ----------

    /// `post_attestation` alone, with an explicit `report_hash`.
    pub fn attest_ix_with_hash(
        &self,
        signer: &Pubkey,
        line: &Pubkey,
        equity: u64,
        report_hash: [u8; 32],
    ) -> Instruction {
        bix(
            acc::PostAttestation {
                harbormaster: *signer,
                pool: self.pool,
                line: *line,
                instructions: IX_SYSVAR,
            },
            ix::PostAttestation {
                equity,
                report_hash,
            },
        )
    }

    /// A small report JSON, like the keeper's, for `line` at the current time.
    pub fn report_json(&self, line: &Pubkey, equity: u64) -> String {
        format!(
            "{{\"v\":2,\"line\":\"{line}\",\"equity\":\"{equity}\",\"ts\":{}}}",
            self.now()
        )
    }

    /// What the keeper sends: Memo(report JSON) then `post_attestation(equity, sha256(JSON))`.
    pub fn attest_ixs(&self, signer: &Pubkey, line: &Pubkey, equity: u64) -> Vec<Instruction> {
        let json = self.report_json(line, equity);
        vec![
            memo_ix(&MEMO_PROGRAM_ID, json.as_bytes()),
            self.attest_ix_with_hash(signer, line, equity, sha256::sha256(json.as_bytes())),
        ]
    }

    pub fn attest(&mut self, line: &Pubkey, equity: u64) -> TxResult {
        let ixs = self.attest_ixs(&self.harbor.pubkey(), line, equity);
        self.exec(ixs, vec![self.harbor.insecure_clone()])
    }

    pub fn draw_ix(
        &self,
        borrower: &Pubkey,
        line: &Pubkey,
        dest: &Pubkey,
        amount: u64,
    ) -> Instruction {
        let i = bix(
            acc::Draw {
                borrower: *borrower,
                pool: self.pool,
                stable_mint: self.usdc,
                cash_vault: self.cash,
                line: *line,
                destination: *dest,
                stable_token_program: self.stable_program,
            },
            ix::Draw { amount },
        );
        with_remaining(i, self.valuation(line))
    }

    pub fn draw(
        &mut self,
        borrower: &Keypair,
        line: &Pubkey,
        dest: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = self.draw_ix(&borrower.pubkey(), line, dest, amount);
        self.exec(vec![i], vec![borrower.insecure_clone()])
    }

    pub fn repay_ix(
        &self,
        payer: &Pubkey,
        source: &Pubkey,
        line: &Pubkey,
        amount: u64,
        valued: bool,
    ) -> Instruction {
        let i = bix(
            acc::Repay {
                payer: *payer,
                pool: self.pool,
                stable_mint: self.usdc,
                cash_vault: self.cash,
                line: *line,
                source: *source,
                stable_token_program: self.stable_program,
            },
            ix::Repay { amount },
        );
        let extra = if valued { self.valuation(line) } else { vec![] };
        with_remaining(i, extra)
    }

    pub fn repay(
        &mut self,
        payer: &Keypair,
        source: &Pubkey,
        line: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = self.repay_ix(&payer.pubkey(), source, line, amount, true);
        self.exec(vec![i], vec![payer.insecure_clone()])
    }

    pub fn tighten_ix(&self, signer: &Pubkey, line: &Pubkey, action: u8, value: u16) -> Instruction {
        bix(
            acc::Tighten {
                signer: *signer,
                pool: self.pool,
                line: *line,
                instructions: IX_SYSVAR,
            },
            ix::Tighten { action, value },
        )
    }

    pub fn tighten(&mut self, signer: &Keypair, line: &Pubkey, action: u8, value: u16) -> TxResult {
        let i = self.tighten_ix(&signer.pubkey(), line, action, value);
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn council_restore_ix(&self, signer: &Pubkey, line: &Pubkey) -> Instruction {
        bix(
            acc::CouncilRestore {
                authority: *signer,
                pool: self.pool,
                line: *line,
                instructions: IX_SYSVAR,
            },
            ix::CouncilRestore {},
        )
    }

    pub fn council_restore(&mut self, signer: &Keypair, line: &Pubkey) -> TxResult {
        let i = self.council_restore_ix(&signer.pubkey(), line);
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn crank_ix(&self, line: &Pubkey, valued: bool) -> Instruction {
        let i = bix(
            acc::Crank {
                pool: self.pool,
                line: *line,
            },
            ix::Crank {},
        );
        let extra = if valued { self.valuation(line) } else { vec![] };
        with_remaining(i, extra)
    }

    pub fn crank(&mut self, line: &Pubkey) -> TxResult {
        let i = self.crank_ix(line, true);
        self.exec(vec![i], vec![])
    }

    /// declare_default with one remaining-account group per slot holding collateral.
    pub fn declare_default_ix(&self, signer: &Pubkey, line: &Pubkey) -> Instruction {
        let l = self.line_state(line);
        let mut extra = vec![];
        for p in l.positions.iter().filter(|p| p.amount > 0) {
            let asset = self.asset_state(&p.mint);
            extra.push(AccountMeta::new(self.asset_pda(&p.mint), false));
            if asset.feed_id != [0; 32] {
                extra.push(AccountMeta::new_readonly(self.prices[&p.mint], false));
            }
            extra.push(AccountMeta::new_readonly(p.mint, false));
            extra.push(AccountMeta::new(Self::vault_pda(line, &p.mint), false));
            extra.push(AccountMeta::new(asset.recovery_vault, false));
            extra.push(AccountMeta::new_readonly(asset.token_program, false));
        }
        let i = bix(
            acc::DeclareDefault {
                authority: *signer,
                pool: self.pool,
                line: *line,
                instructions: IX_SYSVAR,
            },
            ix::DeclareDefault {},
        );
        with_remaining(i, extra)
    }

    pub fn declare_default(&mut self, signer: &Keypair, line: &Pubkey) -> TxResult {
        let i = self.declare_default_ix(&signer.pubkey(), line);
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    /// Council sells `amount` of seized `mint` for `proceeds`: tokens go to `dest`,
    /// proceeds come from `source` (owned by the authority).
    pub fn record_recovery(
        &mut self,
        mint: &Pubkey,
        dest: &Pubkey,
        source: &Pubkey,
        amount: u64,
        proceeds: u64,
    ) -> TxResult {
        let asset = self.asset_state(mint);
        let mut i = bix(
            acc::RecordRecovery {
                authority: self.authority.pubkey(),
                pool: self.pool,
                asset: self.asset_pda(mint),
                mint: *mint,
                recovery_vault: asset.recovery_vault,
                destination: *dest,
                stable_mint: self.usdc,
                cash_vault: self.cash,
                source: *source,
                token_program: asset.token_program,
                stable_token_program: self.stable_program,
                instructions: IX_SYSVAR,
            },
            ix::RecordRecovery { amount, proceeds },
        );
        if asset.feed_id != [0; 32] {
            i.accounts
                .push(AccountMeta::new_readonly(self.prices[mint], false));
        }
        self.exec(vec![i], vec![self.authority.insecure_clone()])
    }

    /// Permissionless mark-down of `mint`'s seized collateral at the current price.
    pub fn mark_recovery(&mut self, mint: &Pubkey) -> TxResult {
        let asset = self.asset_state(mint);
        let mut i = bix(
            acc::MarkRecovery {
                pool: self.pool,
                asset: self.asset_pda(mint),
            },
            ix::MarkRecovery {},
        );
        if asset.feed_id != [0; 32] {
            i.accounts
                .push(AccountMeta::new_readonly(self.prices[mint], false));
        }
        self.exec(vec![i], vec![])
    }

    // ---------- governance ----------

    pub fn queue_change_ix(
        &self,
        signer: &Pubkey,
        target: &Pubkey,
        kind: ChangeKind,
        value: u64,
    ) -> (Instruction, Pubkey) {
        let id = self.pool_state().change_count;
        let change = pda(&[b"change", self.pool.as_ref(), &id.to_le_bytes()]);
        let i = bix(
            acc::QueueChange {
                authority: *signer,
                pool: self.pool,
                target: *target,
                change,
                instructions: IX_SYSVAR,
                system_program: anchor_lang::system_program::ID,
            },
            ix::QueueChange { kind, value },
        );
        (i, change)
    }

    pub fn queue_change(
        &mut self,
        signer: &Keypair,
        target: &Pubkey,
        kind: ChangeKind,
        value: u64,
    ) -> (TxResult, Pubkey) {
        let (i, change) = self.queue_change_ix(&signer.pubkey(), target, kind, value);
        (self.exec(vec![i], vec![signer.insecure_clone()]), change)
    }

    pub fn execute_change(&mut self, target: &Pubkey, change: &Pubkey) -> TxResult {
        let i = bix(
            acc::ExecuteChange {
                pool: self.pool,
                target: *target,
                change: *change,
            },
            ix::ExecuteChange {},
        );
        self.exec(vec![i], vec![])
    }

    pub fn cancel_change(&mut self, signer: &Keypair, change: &Pubkey) -> TxResult {
        let i = bix(
            acc::CancelChange {
                authority: signer.pubkey(),
                pool: self.pool,
                change: *change,
                instructions: IX_SYSVAR,
            },
            ix::CancelChange {},
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    /// `remove_role`: 0 clears the guardian, 1 the Harbormaster (council only, immediate).
    pub fn remove_role(&mut self, signer: &Keypair, role: u8) -> TxResult {
        let i = bix(
            acc::RemoveRole {
                authority: signer.pubkey(),
                pool: self.pool,
                instructions: IX_SYSVAR,
            },
            ix::RemoveRole { role },
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn set_paused_ix(&self, signer: &Pubkey, deposits: bool, draws: bool) -> Instruction {
        bix(
            acc::SetPaused {
                signer: *signer,
                pool: self.pool,
                instructions: IX_SYSVAR,
            },
            ix::SetPaused { deposits, draws },
        )
    }

    pub fn set_paused(&mut self, signer: &Keypair, deposits: bool, draws: bool) -> TxResult {
        let i = self.set_paused_ix(&signer.pubkey(), deposits, draws);
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn withdraw_fees(&mut self, signer: &Keypair, dest: &Pubkey, amount: u64) -> TxResult {
        let i = bix(
            acc::WithdrawFees {
                authority: signer.pubkey(),
                pool: self.pool,
                stable_mint: self.usdc,
                cash_vault: self.cash,
                destination: *dest,
                instructions: IX_SYSVAR,
                stable_token_program: self.stable_program,
            },
            ix::WithdrawFees { amount },
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    /// Load Metaplex Token Metadata (dumped from devnet, shared with the v1 tests) into the SVM.
    pub fn load_token_metadata(&mut self) {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../bollard/tests/fixtures/mpl_token_metadata.so"
        );
        let elf = std::fs::read(path).unwrap_or_else(|e| {
            panic!(
                "{path}: {e}. Fetch it with: solana program dump \
                 metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s {path} --url devnet"
            )
        });
        self.svm.add_program(TOKEN_METADATA_ID, &elf).unwrap();
    }

    pub fn metadata_pda(mint: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(
            &[METADATA_SEED, TOKEN_METADATA_ID.as_ref(), mint.as_ref()],
            &TOKEN_METADATA_ID,
        )
        .0
    }

    pub fn set_share_metadata_ix(
        &self,
        signer: &Pubkey,
        tranche: u8,
        mint: &Pubkey,
        name: &str,
        symbol: &str,
        uri: &str,
    ) -> Instruction {
        bix(
            acc::SetShareMetadata {
                authority: *signer,
                pool: self.pool,
                share_mint: *mint,
                metadata: Self::metadata_pda(mint),
                instructions: IX_SYSVAR,
                token_metadata_program: TOKEN_METADATA_ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::SetShareMetadata {
                tranche,
                name: name.to_string(),
                symbol: symbol.to_string(),
                uri: uri.to_string(),
            },
        )
    }

    pub fn set_share_metadata(
        &mut self,
        signer: &Keypair,
        tranche: u8,
        name: &str,
        symbol: &str,
        uri: &str,
    ) -> TxResult {
        let mint = self.share_mint(tranche);
        let i = self.set_share_metadata_ix(&signer.pubkey(), tranche, &mint, name, symbol, uri);
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    /// Decode the start of a Metaplex `MetadataV1` account:
    /// (update_authority, mint, name, symbol, uri), trailing NUL padding trimmed.
    pub fn token_metadata(&self, mint: &Pubkey) -> (Pubkey, Pubkey, String, String, String) {
        let a = self
            .svm
            .get_account(&Self::metadata_pda(mint))
            .expect("metadata account exists");
        assert_eq!(a.owner, TOKEN_METADATA_ID);
        let d = &a.data;
        assert_eq!(d[0], 4, "Key::MetadataV1");
        let update_authority = Pubkey::new_from_array(d[1..33].try_into().unwrap());
        let mint = Pubkey::new_from_array(d[33..65].try_into().unwrap());
        let mut at = 65;
        let mut next = || {
            let len = u32::from_le_bytes(d[at..at + 4].try_into().unwrap()) as usize;
            let s = String::from_utf8(d[at + 4..at + 4 + len].to_vec()).unwrap();
            at += 4 + len;
            s.trim_end_matches('\0').to_string()
        };
        let (name, symbol, uri) = (next(), next(), next());
        (update_authority, mint, name, symbol, uri)
    }

    // ---------- scenarios ----------

    /// Fund the pool: one lender deposits Fender first, then Senior.
    pub fn fund(&mut self, fender: u64, senior: u64) -> (Keypair, Pubkey) {
        let (lender, l_usdc) = self.user(fender + senior);
        assert_ok(self.deposit(&lender, &l_usdc, 1, fender));
        if senior > 0 {
            assert_ok(self.deposit(&lender, &l_usdc, 0, senior));
        }
        (lender, l_usdc)
    }

    /// Open, wait out the timelock, activate, post `collateral` (stable) and attest 10,000 equity.
    pub fn active_line(&mut self, collateral: u64, f: impl FnOnce(&mut LineTerms)) -> LineCtx {
        let l = self.open_line_with(collateral + 10_000 * USDC, f);
        self.warp(LOOSEN_TIMELOCK);
        assert_ok(self.activate(&l.line));
        if collateral > 0 {
            assert_ok(self.post_collateral(&l.borrower, &l.borrower_usdc, &l.line, collateral));
        }
        assert_ok(self.attest(&l.line, 10_000 * USDC));
        l
    }
}

/// SPL Memo instruction carrying `data` (no signer accounts).
pub fn memo_ix(program: &Pubkey, data: &[u8]) -> Instruction {
    Instruction {
        program_id: *program,
        accounts: vec![],
        data: data.to_vec(),
    }
}

/// Simple interest exactly as the program computes it.
pub fn interest(principal: u64, rate_bps: u16, dt: i64) -> u64 {
    bollard_v2::math::accrued(principal, rate_bps, dt).unwrap()
}

/// ProgramData address of the Bollard v2 program under the upgradeable loader.
pub fn program_data_address() -> Pubkey {
    Pubkey::find_program_address(
        &[bollard_v2::ID.as_ref()],
        &bollard_v2::BPF_UPGRADEABLE_LOADER_ID,
    )
    .0
}

/// Set (or clear) the upgrade authority in the ProgramData account LiteSVM
/// created for the program: bincode `ProgramData { slot, Option<Pubkey> }`.
pub fn set_upgrade_authority(svm: &mut LiteSVM, authority: Option<Pubkey>) {
    let addr = program_data_address();
    let mut a = svm.get_account(&addr).expect("program data");
    match authority {
        Some(k) => {
            a.data[12] = 1;
            a.data[13..45].copy_from_slice(k.as_ref());
        }
        None => {
            a.data[12] = 0;
            a.data[13..45].fill(0);
        }
    }
    svm.set_account(addr, a).unwrap();
}
