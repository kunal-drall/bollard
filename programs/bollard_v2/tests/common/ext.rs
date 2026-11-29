//! Helpers for the external programs Bollard v2 integrates with, loaded from
//! devnet dumps in `tests/fixtures`:
//!
//! - `solana_attestation_service.so` (SAS `22zoJMtd…4BdG`, 135,680 bytes)
//! - `token_acl.so` (Token ACL `TACLkU6C…52TP`, 155,992 bytes)
//! - `token_acl_gate.so` (reference allow/block-list gate `GATEzzqx…WiULz`, 72,160 bytes)
//!
//! Refresh with `solana program dump <id> <file> --url devnet`.

use super::*;
use bollard_v2::{ACL_GATE_ID, SAS_PROGRAM_ID, TOKEN_ACL_ID};

fn fixture(name: &str) -> Vec<u8> {
    let path = format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&path).unwrap_or_else(|e| panic!("{path}: {e}"))
}

fn bytes_vec(v: &[u8]) -> Vec<u8> {
    let mut out = (v.len() as u32).to_le_bytes().to_vec();
    out.extend_from_slice(v);
    out
}

pub fn sas_credential_pda(authority: &Pubkey, name: &str) -> Pubkey {
    Pubkey::find_program_address(
        &[b"credential", authority.as_ref(), name.as_bytes()],
        &SAS_PROGRAM_ID,
    )
    .0
}

pub fn sas_schema_pda(credential: &Pubkey, name: &str) -> Pubkey {
    Pubkey::find_program_address(
        &[b"schema", credential.as_ref(), name.as_bytes(), &[1]],
        &SAS_PROGRAM_ID,
    )
    .0
}

pub fn sas_attestation_pda(credential: &Pubkey, schema: &Pubkey, nonce: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[
            b"attestation",
            credential.as_ref(),
            schema.as_ref(),
            nonce.as_ref(),
        ],
        &SAS_PROGRAM_ID,
    )
    .0
}

pub fn gate_list_pda(authority: &Pubkey, seed: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[b"list_config", authority.as_ref(), seed.as_ref()],
        &ACL_GATE_ID,
    )
    .0
}

pub fn gate_wallet_entry_pda(list: &Pubkey, wallet: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"wallet_entry", list.as_ref(), wallet.as_ref()], &ACL_GATE_ID).0
}

pub fn acl_mint_config_pda(mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"MINT_CONFIG", mint.as_ref()], &TOKEN_ACL_ID).0
}

pub fn acl_flag_pda(token_account: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"FLAG_ACCOUNT", token_account.as_ref()], &TOKEN_ACL_ID).0
}

pub fn gate_thaw_metas_pda(mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"thaw_extra_account_metas", mint.as_ref()], &ACL_GATE_ID).0
}

/// A devnet-style demo issuer: one SAS credential with a "verified lender" and a
/// "professional investor" schema, signed by `issuer`.
pub struct DemoIssuer {
    pub issuer: Keypair,
    pub credential: Pubkey,
    pub lender_schema: Pubkey,
    pub professional_schema: Pubkey,
}

impl Env {
    pub fn load_sas(&mut self) {
        self.svm
            .add_program(SAS_PROGRAM_ID, &fixture("solana_attestation_service.so"))
            .unwrap();
    }

    pub fn load_token_acl(&mut self) {
        self.svm
            .add_program(TOKEN_ACL_ID, &fixture("token_acl.so"))
            .unwrap();
        self.svm
            .add_program(ACL_GATE_ID, &fixture("token_acl_gate.so"))
            .unwrap();
    }

    /// Create the labelled demo credential and its two schemas on the real SAS program.
    pub fn demo_issuer(&mut self) -> DemoIssuer {
        self.load_sas();
        let issuer = Keypair::new();
        self.svm.airdrop(&issuer.pubkey(), 10_000_000_000).unwrap();
        let name = "Bollard demo issuer (not KYC)";
        let credential = sas_credential_pda(&issuer.pubkey(), name);
        let mut data = vec![0u8];
        data.extend(bytes_vec(name.as_bytes()));
        data.extend(1u32.to_le_bytes());
        data.extend_from_slice(issuer.pubkey().as_ref());
        let create = Instruction {
            program_id: SAS_PROGRAM_ID,
            accounts: vec![
                AccountMeta::new(self.payer.pubkey(), true),
                AccountMeta::new(credential, false),
                AccountMeta::new_readonly(issuer.pubkey(), true),
                AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
            ],
            data,
        };
        assert_ok(self.exec(vec![create], vec![issuer.insecure_clone()]));
        let schema = |env: &mut Env, name: &str| {
            let pda = sas_schema_pda(&credential, name);
            let mut data = vec![1u8];
            data.extend(bytes_vec(name.as_bytes()));
            data.extend(bytes_vec(b"Devnet demo credential for Bollard pools. Not KYC."));
            data.extend(bytes_vec(&[10])); // layout: one Bool
            data.extend(1u32.to_le_bytes());
            data.extend(bytes_vec(b"verified"));
            let i = Instruction {
                program_id: SAS_PROGRAM_ID,
                accounts: vec![
                    AccountMeta::new(env.payer.pubkey(), true),
                    AccountMeta::new_readonly(issuer.pubkey(), true),
                    AccountMeta::new_readonly(credential, false),
                    AccountMeta::new(pda, false),
                    AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
                ],
                data,
            };
            assert_ok(env.exec(vec![i], vec![issuer.insecure_clone()]));
            pda
        };
        let lender_schema = schema(self, "verified-lender");
        let professional_schema = schema(self, "professional-investor");
        DemoIssuer {
            issuer,
            credential,
            lender_schema,
            professional_schema,
        }
    }

    /// Attest `subject` (the nonce) under `schema`, expiring at `expiry` (0 = never).
    pub fn attest_credential(
        &mut self,
        d: &DemoIssuer,
        schema: &Pubkey,
        subject: &Pubkey,
        expiry: i64,
    ) -> Pubkey {
        let pda = sas_attestation_pda(&d.credential, schema, subject);
        let mut data = vec![6u8];
        data.extend_from_slice(subject.as_ref());
        data.extend(bytes_vec(&[1]));
        data.extend(expiry.to_le_bytes());
        let i = Instruction {
            program_id: SAS_PROGRAM_ID,
            accounts: vec![
                AccountMeta::new(self.payer.pubkey(), true),
                AccountMeta::new_readonly(d.issuer.pubkey(), true),
                AccountMeta::new_readonly(d.credential, false),
                AccountMeta::new_readonly(*schema, false),
                AccountMeta::new(pda, false),
                AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
            ],
            data,
        };
        assert_ok(self.exec(vec![i], vec![d.issuer.insecure_clone()]));
        pda
    }

    /// Revoke an attestation (SAS `CloseAttestation`).
    pub fn revoke_credential(&mut self, d: &DemoIssuer, attestation: &Pubkey) {
        let event_authority =
            Pubkey::find_program_address(&[b"__event_authority"], &SAS_PROGRAM_ID).0;
        let i = Instruction {
            program_id: SAS_PROGRAM_ID,
            accounts: vec![
                AccountMeta::new(self.payer.pubkey(), true),
                AccountMeta::new_readonly(d.issuer.pubkey(), true),
                AccountMeta::new_readonly(d.credential, false),
                AccountMeta::new(*attestation, false),
                AccountMeta::new_readonly(event_authority, false),
                AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
                AccountMeta::new_readonly(SAS_PROGRAM_ID, false),
            ],
            data: vec![7],
        };
        assert_ok(self.exec(vec![i], vec![d.issuer.insecure_clone()]));
    }

    /// Deposit with a credential attestation account.
    pub fn deposit_attested(
        &mut self,
        lender: &Keypair,
        lender_usdc: &Pubkey,
        tranche: u8,
        amount: u64,
        attestation: Option<Pubkey>,
    ) -> TxResult {
        let i = self.deposit_ix_with(&lender.pubkey(), lender_usdc, tranche, amount, 0, attestation);
        self.exec(vec![i], vec![lender.insecure_clone()])
    }

    // ---------- Token ACL gate ----------

    /// Create an Allow-mode list in the reference gate, owned by `authority`.
    pub fn gate_create_list(&mut self, authority: &Keypair) -> Pubkey {
        let seed = Keypair::new().pubkey();
        let list = gate_list_pda(&authority.pubkey(), &seed);
        let mut data = vec![1u8, 0]; // CreateList, mode Allow
        data.extend_from_slice(seed.as_ref());
        let i = Instruction {
            program_id: ACL_GATE_ID,
            accounts: vec![
                AccountMeta::new_readonly(authority.pubkey(), true),
                AccountMeta::new(self.payer.pubkey(), true),
                AccountMeta::new(list, false),
                AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
            ],
            data,
        };
        assert_ok(self.exec(vec![i], vec![authority.insecure_clone()]));
        list
    }

    pub fn gate_add_wallet(&mut self, authority: &Keypair, list: &Pubkey, wallet: &Pubkey) {
        let i = Instruction {
            program_id: ACL_GATE_ID,
            accounts: vec![
                AccountMeta::new_readonly(authority.pubkey(), true),
                AccountMeta::new(self.payer.pubkey(), true),
                AccountMeta::new(*list, false),
                AccountMeta::new_readonly(*wallet, false),
                AccountMeta::new(gate_wallet_entry_pda(list, wallet), false),
                AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
            ],
            data: vec![2],
        };
        assert_ok(self.exec(vec![i], vec![authority.insecure_clone()]));
    }

    pub fn gate_fender_ix(&self, signer: &Pubkey, lists: &[Pubkey]) -> Instruction {
        let mut i = Instruction {
            program_id: bollard_v2::ID,
            accounts: acc::GateFender {
                authority: *signer,
                pool: self.pool,
                fender_mint: self.fender,
                mint_config: acl_mint_config_pda(&self.fender),
                extra_metas: gate_thaw_metas_pda(&self.fender),
                token_acl_program: TOKEN_ACL_ID,
                gate_program: ACL_GATE_ID,
                token_program: token_2022::ID,
                instructions: IX_SYSVAR,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: ix::GateFender {}.data(),
        };
        i.accounts
            .extend(lists.iter().map(|l| AccountMeta::new_readonly(*l, false)));
        i
    }

    pub fn gate_fender(&mut self, lists: &[Pubkey]) -> TxResult {
        let i = self.gate_fender_ix(&self.authority.pubkey(), lists);
        self.exec(vec![i], vec![self.authority.insecure_clone()])
    }

    /// What a client does before a wallet's first Fender deposit in a gated pool:
    /// create its Token-2022 Fender ATA (frozen by default) and thaw it through
    /// Token ACL `ThawPermissionless`, which asks the gate whether the owner is on `list`.
    pub fn thaw_fender_ixs(&self, owner: &Pubkey, list: &Pubkey) -> Vec<Instruction> {
        let ata = get_associated_token_address_with_program_id(owner, &self.fender, &token_2022::ID);
        let create = spl_associated_token_account::instruction::create_associated_token_account_idempotent(
            &self.payer.pubkey(),
            owner,
            &self.fender,
            &token_2022::ID,
        );
        let thaw = Instruction {
            program_id: TOKEN_ACL_ID,
            accounts: vec![
                AccountMeta::new(*owner, true),
                AccountMeta::new_readonly(self.fender, false),
                AccountMeta::new(ata, false),
                AccountMeta::new(acl_flag_pda(&ata), false),
                AccountMeta::new_readonly(*owner, false),
                AccountMeta::new_readonly(acl_mint_config_pda(&self.fender), false),
                AccountMeta::new_readonly(token_2022::ID, false),
                AccountMeta::new_readonly(anchor_lang::system_program::ID, false),
                AccountMeta::new_readonly(ACL_GATE_ID, false),
                AccountMeta::new_readonly(gate_thaw_metas_pda(&self.fender), false),
                AccountMeta::new_readonly(*list, false),
                AccountMeta::new_readonly(gate_wallet_entry_pda(list, owner), false),
            ],
            data: vec![9], // ThawPermissionlessIdempotent
        };
        vec![create, thaw]
    }

    pub fn thaw_fender(&mut self, owner: &Keypair, list: &Pubkey) -> TxResult {
        let ixs = self.thaw_fender_ixs(&owner.pubkey(), list);
        self.exec(ixs, vec![owner.insecure_clone()])
    }

    /// Token account state byte (1 = Initialized, 2 = Frozen).
    pub fn token_state(&self, account: &Pubkey) -> u8 {
        self.svm.get_account(account).unwrap().data[108]
    }
}
