//! LiteSVM harness for the Bollard program. Loads the SBF build from
//! `target/deploy/bollard.so`, so run `anchor build` before `cargo test`.
#![allow(dead_code)]

pub mod sha256;

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{instruction::Instruction, system_instruction},
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::{
    associated_token::{self, get_associated_token_address, spl_associated_token_account},
    token::{self, spl_token},
};
use bollard::{
    accounts as acc, error::BollardError, instruction as ix, ChangeKind, InitPoolParams, Line,
    OpenLineParams, PendingChange, Pool, IX_SYSVAR, MEMO_PROGRAM_ID, METADATA_SEED,
    TOKEN_METADATA_ID,
};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

pub type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

/// 1 USDC in base units (6 decimals).
pub const USDC: u64 = 1_000_000;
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

pub fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &bollard::ID).0
}

pub fn label(s: &str) -> [u8; 32] {
    let mut l = [0u8; 32];
    l[..s.len()].copy_from_slice(s.as_bytes());
    l
}

fn bix<A: ToAccountMetas, D: InstructionData>(accounts: A, data: D) -> Instruction {
    Instruction {
        program_id: bollard::ID,
        accounts: accounts.to_account_metas(None),
        data: data.data(),
    }
}

/// Assert that a transaction failed with the given Bollard error.
pub fn assert_err(res: TxResult, e: BollardError) {
    let code: u32 = e.into();
    match res {
        Ok(_) => panic!("expected error {code}, transaction succeeded"),
        Err(f) => {
            let got = format!("{:?}", f.err);
            assert!(
                got.contains(&format!("Custom({code})")),
                "expected Custom({code}), got {got}\nlogs: {:#?}",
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
    pub vault: Pubkey,
    pub borrower: Keypair,
    pub borrower_usdc: Pubkey,
    pub wallet: Keypair,
    pub wallet_usdc: Pubkey,
}

pub struct Env {
    pub svm: LiteSVM,
    /// Fee payer and test-USDC mint authority.
    pub payer: Keypair,
    pub authority: Keypair,
    pub guardian: Keypair,
    pub harbor: Keypair,
    pub usdc: Pubkey,
    pub pool: Pubkey,
    pub cash: Pubkey,
    pub senior: Pubkey,
    pub fender: Pubkey,
}

impl Env {
    /// Fresh SVM with test USDC and an initialized pool.
    pub fn new() -> Self {
        let mut env = Self::bare();
        assert_ok(env.init_pool(env.usdc));
        env
    }

    /// Fresh SVM with test USDC, no pool yet.
    pub fn bare() -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program(
            bollard::ID,
            include_bytes!("../../../../target/deploy/bollard.so"),
        )
        .unwrap();
        let mut clock: Clock = svm.get_sysvar();
        clock.unix_timestamp = T0;
        svm.set_sysvar(&clock);

        let payer = Keypair::new();
        let authority = Keypair::new();
        let guardian = Keypair::new();
        let harbor = Keypair::new();
        for k in [&payer, &authority, &guardian, &harbor] {
            svm.airdrop(&k.pubkey(), 100_000_000_000).unwrap();
        }
        let mut env = Env {
            svm,
            payer,
            authority,
            guardian,
            harbor,
            usdc: Pubkey::default(),
            pool: Pubkey::default(),
            cash: Pubkey::default(),
            senior: Pubkey::default(),
            fender: Pubkey::default(),
        };
        env.usdc = env.create_mint(6);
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

    pub fn ata(&mut self, owner: &Pubkey, mint: &Pubkey) -> Pubkey {
        let ix = spl_associated_token_account::instruction::create_associated_token_account(
            &self.payer.pubkey(),
            owner,
            mint,
            &token::ID,
        );
        assert_ok(self.exec(vec![ix], vec![]));
        get_associated_token_address(owner, mint)
    }

    pub fn mint_usdc(&mut self, to: &Pubkey, amount: u64) {
        let ix = spl_token::instruction::mint_to(
            &token::ID,
            &self.usdc,
            to,
            &self.payer.pubkey(),
            &[],
            amount,
        )
        .unwrap();
        assert_ok(self.exec(vec![ix], vec![]));
    }

    /// New funded wallet with a USDC ATA holding `usdc` base units.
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

    pub fn pool_state(&self) -> Pool {
        let a = self.svm.get_account(&self.pool).unwrap();
        Pool::try_deserialize(&mut &a.data[..]).unwrap()
    }

    pub fn line_state(&self, line: &Pubkey) -> Line {
        let a = self.svm.get_account(line).unwrap();
        Line::try_deserialize(&mut &a.data[..]).unwrap()
    }

    pub fn change_state(&self, change: &Pubkey) -> PendingChange {
        let a = self.svm.get_account(change).unwrap();
        PendingChange::try_deserialize(&mut &a.data[..]).unwrap()
    }

    /// (pool_value, senior_value, fender_value) computed exactly as the program does.
    pub fn values(&self) -> (u64, u64, u64) {
        let p = self.pool_state();
        let pv = bollard::math::pool_value(
            self.balance(&self.cash),
            p.fees_owed,
            p.total_principal_out,
            p.interest_receivable,
            p.expected_loss,
        );
        let (s, f) = bollard::math::split(pv, p.senior_claim);
        (pv, s, f)
    }

    // ---------- instructions ----------

    pub fn init_pool(&mut self, usdc: Pubkey) -> TxResult {
        let pool = pda(&[b"pool", usdc.as_ref()]);
        self.pool = pool;
        self.cash = pda(&[b"cash", pool.as_ref()]);
        self.senior = pda(&[b"senior", pool.as_ref()]);
        self.fender = pda(&[b"fender", pool.as_ref()]);
        let i = bix(
            acc::InitializePool {
                authority: self.authority.pubkey(),
                usdc_mint: usdc,
                pool,
                cash_vault: self.cash,
                senior_mint: self.senior,
                fender_mint: self.fender,
                instructions: IX_SYSVAR,
                token_program: token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::InitializePool {
                params: InitPoolParams {
                    guardian: self.guardian.pubkey(),
                    harbormaster: self.harbor.pubkey(),
                    senior_target_bps: SENIOR_TARGET_BPS,
                    protocol_fee_bps: PROTOCOL_FEE_BPS,
                    buffer_bps: BUFFER_BPS,
                    min_fender_bps: MIN_FENDER_BPS,
                    max_attestation_age: MAX_ATTESTATION_AGE,
                    loosen_timelock: LOOSEN_TIMELOCK,
                    cure_window: CURE_WINDOW,
                },
            },
        );
        self.exec(vec![i], vec![self.authority.insecure_clone()])
    }

    pub fn deposit_ix(
        &self,
        lender: &Pubkey,
        lender_usdc: &Pubkey,
        tranche: u8,
        amount: u64,
    ) -> Instruction {
        let share_mint = if tranche == 0 {
            self.senior
        } else {
            self.fender
        };
        bix(
            acc::Deposit {
                lender: *lender,
                pool: self.pool,
                cash_vault: self.cash,
                share_mint,
                lender_usdc: *lender_usdc,
                lender_shares: get_associated_token_address(lender, &share_mint),
                token_program: token::ID,
                associated_token_program: associated_token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::Deposit { tranche, amount },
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

    pub fn redeem(
        &mut self,
        lender: &Keypair,
        lender_usdc: &Pubkey,
        tranche: u8,
        shares: u64,
    ) -> TxResult {
        let share_mint = if tranche == 0 {
            self.senior
        } else {
            self.fender
        };
        let i = bix(
            acc::Redeem {
                lender: lender.pubkey(),
                pool: self.pool,
                cash_vault: self.cash,
                senior_mint: self.senior,
                fender_mint: self.fender,
                lender_shares: get_associated_token_address(&lender.pubkey(), &share_mint),
                lender_usdc: *lender_usdc,
                token_program: token::ID,
            },
            ix::Redeem { tranche, shares },
        );
        self.exec(vec![i], vec![lender.insecure_clone()])
    }

    pub fn shares_of(&self, owner: &Pubkey, tranche: u8) -> u64 {
        let mint = if tranche == 0 {
            self.senior
        } else {
            self.fender
        };
        self.balance(&get_associated_token_address(owner, &mint))
    }

    /// Default line terms: SWL 1,000 USDC, 11% APR, 35% min / 30% call collateral,
    /// 5,000 USDC equity covenant, one-year maturity.
    pub fn line_params(&self, borrower: Pubkey, draw_wallet: Pubkey) -> OpenLineParams {
        OpenLineParams {
            borrower,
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

    pub fn open_line_ix(&self, params: OpenLineParams) -> (Instruction, Pubkey, Pubkey) {
        let id = self.pool_state().line_count;
        let line = pda(&[b"line", self.pool.as_ref(), &id.to_le_bytes()]);
        let vault = pda(&[b"collateral", line.as_ref()]);
        let i = bix(
            acc::OpenLine {
                authority: self.authority.pubkey(),
                pool: self.pool,
                usdc_mint: self.usdc,
                line,
                collateral_vault: vault,
                instructions: IX_SYSVAR,
                token_program: token::ID,
                system_program: anchor_lang::system_program::ID,
            },
            ix::OpenLine { params },
        );
        (i, line, vault)
    }

    /// Open a line for a new borrower (with `borrower_usdc` in its wallet) and a separate draw wallet.
    pub fn open_line_with(
        &mut self,
        borrower_usdc: u64,
        f: impl FnOnce(&mut OpenLineParams),
    ) -> LineCtx {
        let (borrower, b_usdc) = self.user(borrower_usdc);
        let (wallet, w_usdc) = self.user(0);
        let mut params = self.line_params(borrower.pubkey(), wallet.pubkey());
        f(&mut params);
        let (i, line, vault) = self.open_line_ix(params);
        assert_ok(self.exec(vec![i], vec![self.authority.insecure_clone()]));
        LineCtx {
            line,
            vault,
            borrower,
            borrower_usdc: b_usdc,
            wallet,
            wallet_usdc: w_usdc,
        }
    }

    pub fn activate(&mut self, line: &Pubkey) -> TxResult {
        let i = bix(acc::ActivateLine { line: *line }, ix::ActivateLine {});
        self.exec(vec![i], vec![])
    }

    pub fn post_collateral(
        &mut self,
        payer: &Keypair,
        source: &Pubkey,
        line: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = bix(
            acc::PostCollateral {
                payer: payer.pubkey(),
                pool: self.pool,
                line: *line,
                collateral_vault: pda(&[b"collateral", line.as_ref()]),
                source: *source,
                token_program: token::ID,
            },
            ix::PostCollateral { amount },
        );
        self.exec(vec![i], vec![payer.insecure_clone()])
    }

    pub fn withdraw_collateral(
        &mut self,
        borrower: &Keypair,
        dest: &Pubkey,
        line: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = bix(
            acc::WithdrawCollateral {
                borrower: borrower.pubkey(),
                pool: self.pool,
                cash_vault: self.cash,
                line: *line,
                collateral_vault: pda(&[b"collateral", line.as_ref()]),
                destination: *dest,
                token_program: token::ID,
            },
            ix::WithdrawCollateral { amount },
        );
        self.exec(vec![i], vec![borrower.insecure_clone()])
    }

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
            "{{\"v\":1,\"line\":\"{line}\",\"equity\":\"{equity}\",\"ts\":{}}}",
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

    pub fn draw(
        &mut self,
        borrower: &Keypair,
        line: &Pubkey,
        dest: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = bix(
            acc::Draw {
                borrower: borrower.pubkey(),
                pool: self.pool,
                cash_vault: self.cash,
                line: *line,
                destination: *dest,
                token_program: token::ID,
            },
            ix::Draw { amount },
        );
        self.exec(vec![i], vec![borrower.insecure_clone()])
    }

    pub fn repay(
        &mut self,
        payer: &Keypair,
        source: &Pubkey,
        line: &Pubkey,
        amount: u64,
    ) -> TxResult {
        let i = bix(
            acc::Repay {
                payer: payer.pubkey(),
                pool: self.pool,
                cash_vault: self.cash,
                line: *line,
                source: *source,
                token_program: token::ID,
            },
            ix::Repay { amount },
        );
        self.exec(vec![i], vec![payer.insecure_clone()])
    }

    pub fn tighten(&mut self, signer: &Keypair, line: &Pubkey, action: u8, value: u16) -> TxResult {
        let i = bix(
            acc::Tighten {
                signer: signer.pubkey(),
                pool: self.pool,
                line: *line,
                instructions: IX_SYSVAR,
            },
            ix::Tighten { action, value },
        );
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

    pub fn crank(&mut self, line: &Pubkey) -> TxResult {
        let i = bix(
            acc::Crank {
                pool: self.pool,
                line: *line,
            },
            ix::Crank {},
        );
        self.exec(vec![i], vec![])
    }

    pub fn declare_default(&mut self, signer: &Keypair, line: &Pubkey) -> TxResult {
        let i = bix(
            acc::DeclareDefault {
                authority: signer.pubkey(),
                pool: self.pool,
                cash_vault: self.cash,
                line: *line,
                collateral_vault: pda(&[b"collateral", line.as_ref()]),
                instructions: IX_SYSVAR,
                token_program: token::ID,
            },
            ix::DeclareDefault {},
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    pub fn queue_change_ix(
        &self,
        signer: &Pubkey,
        line: &Pubkey,
        kind: ChangeKind,
        value: u64,
    ) -> (Instruction, Pubkey) {
        let id = self.pool_state().change_count;
        let change = pda(&[b"change", self.pool.as_ref(), &id.to_le_bytes()]);
        let i = bix(
            acc::QueueChange {
                authority: *signer,
                pool: self.pool,
                line: *line,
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
        line: &Pubkey,
        kind: ChangeKind,
        value: u64,
    ) -> (TxResult, Pubkey) {
        let (i, change) = self.queue_change_ix(&signer.pubkey(), line, kind, value);
        (self.exec(vec![i], vec![signer.insecure_clone()]), change)
    }

    pub fn execute_change(&mut self, line: &Pubkey, change: &Pubkey) -> TxResult {
        let i = bix(
            acc::ExecuteChange {
                pool: self.pool,
                line: *line,
                change: *change,
            },
            ix::ExecuteChange {},
        );
        self.exec(vec![i], vec![])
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
                cash_vault: self.cash,
                destination: *dest,
                instructions: IX_SYSVAR,
                token_program: token::ID,
            },
            ix::WithdrawFees { amount },
        );
        self.exec(vec![i], vec![signer.insecure_clone()])
    }

    /// Load Metaplex Token Metadata (dumped from devnet) into the SVM.
    pub fn load_token_metadata(&mut self) {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/mpl_token_metadata.so"
        );
        let elf = std::fs::read(path).unwrap_or_else(|e| {
            panic!(
                "{path}: {e}. Fetch it with: solana program dump \
                 metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s {path} --url devnet"
            )
        });
        self.svm.add_program(TOKEN_METADATA_ID, &elf).unwrap();
    }

    pub fn share_mint(&self, tranche: u8) -> Pubkey {
        if tranche == 0 {
            self.senior
        } else {
            self.fender
        }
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

    /// Open, wait out the timelock, activate, post `collateral` and attest 10,000 USDC equity.
    pub fn active_line(&mut self, collateral: u64, f: impl FnOnce(&mut OpenLineParams)) -> LineCtx {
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
    bollard::math::accrued(principal, rate_bps, dt).unwrap()
}
