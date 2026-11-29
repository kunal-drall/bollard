/**
 * Token ACL (`TACLkU6C…52TP`) and its reference allow/block-list gate
 * (`GATEzzqx…WiULz`): PDAs and the instructions a client needs for a gated
 * Fender (docs/dev/v2-program-notes.md "Gated Fender"). Encodings follow
 * token-acl c6941ce and the gate at 86ee7ba, as exercised against the devnet
 * binaries by `programs/bollard_v2/tests/common/ext.rs`.
 */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { ByteWriter, toIxData } from "./bytes";
import { ACL_GATE_PROGRAM_ID, TOKEN_ACL_PROGRAM_ID } from "./constants";

const utf8 = (s: string) => new TextEncoder().encode(s);

/** Gate list modes (`CreateList` argument). Bollard uses Allow. */
export const GATE_LIST_MODE = { ALLOW: 0 } as const;

/** Token ACL MintConfig (holds the gated mint's freeze authority): `["MINT_CONFIG", mint]`. */
export function aclMintConfigPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([utf8("MINT_CONFIG"), mint.toBytes()], TOKEN_ACL_PROGRAM_ID)[0];
}

/** Transient flag account Token ACL creates during a permissionless thaw: `["FLAG_ACCOUNT", token_account]`. */
export function aclFlagPda(tokenAccount: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([utf8("FLAG_ACCOUNT"), tokenAccount.toBytes()], TOKEN_ACL_PROGRAM_ID)[0];
}

/** Gate list: `["list_config", authority, seed]` (seed is any 32 bytes). */
export function gateListPda(authority: PublicKey, seed: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [utf8("list_config"), authority.toBytes(), seed.toBytes()],
    ACL_GATE_PROGRAM_ID,
  )[0];
}

/** A wallet's entry in a gate list: `["wallet_entry", list, wallet]`. */
export function gateWalletEntryPda(list: PublicKey, wallet: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([utf8("wallet_entry"), list.toBytes(), wallet.toBytes()], ACL_GATE_PROGRAM_ID)[0];
}

/** The gate's thaw extra-metas for a mint (written by `gate_fender`): `["thaw_extra_account_metas", mint]`. */
export function gateThawExtraMetasPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([utf8("thaw_extra_account_metas"), mint.toBytes()], ACL_GATE_PROGRAM_ID)[0];
}

/** Gate `CreateList(mode, seed)`: `authority` owns the list and manages its wallets. */
export function gateCreateListIx(a: {
  authority: PublicKey;
  payer: PublicKey;
  seed: PublicKey;
  mode?: number;
}): TransactionInstruction {
  const list = gateListPda(a.authority, a.seed);
  return new TransactionInstruction({
    programId: ACL_GATE_PROGRAM_ID,
    keys: [
      { pubkey: a.authority, isSigner: true, isWritable: false },
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: list, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: new ByteWriter().u8(1).u8(a.mode ?? GATE_LIST_MODE.ALLOW).pubkey(a.seed).toIxData(),
  });
}

/** Gate `AddWallet`: puts `wallet` on `list` (signed by the list authority). */
export function gateAddWalletIx(a: {
  authority: PublicKey;
  payer: PublicKey;
  list: PublicKey;
  wallet: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: ACL_GATE_PROGRAM_ID,
    keys: [
      { pubkey: a.authority, isSigner: true, isWritable: false },
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.list, isSigner: false, isWritable: true },
      { pubkey: a.wallet, isSigner: false, isWritable: false },
      { pubkey: gateWalletEntryPda(a.list, a.wallet), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: toIxData(Uint8Array.of(2)),
  });
}

/**
 * Token ACL `ThawPermissionlessIdempotent` (9) of `owner`'s Token-2022 account for
 * `mint`, approved by the gate when `owner` is on every list in `lists` (the lists
 * `gate_fender` configured). `payer` signs and pays the transient flag account.
 */
export function aclThawPermissionlessIx(a: {
  payer: PublicKey;
  mint: PublicKey;
  owner: PublicKey;
  lists: PublicKey[];
  tokenAccount?: PublicKey;
}): TransactionInstruction {
  const tokenAccount =
    a.tokenAccount ?? getAssociatedTokenAddressSync(a.mint, a.owner, true, TOKEN_2022_PROGRAM_ID);
  const keys = [
    { pubkey: a.payer, isSigner: true, isWritable: true },
    { pubkey: a.mint, isSigner: false, isWritable: false },
    { pubkey: tokenAccount, isSigner: false, isWritable: true },
    { pubkey: aclFlagPda(tokenAccount), isSigner: false, isWritable: true },
    { pubkey: a.owner, isSigner: false, isWritable: false },
    { pubkey: aclMintConfigPda(a.mint), isSigner: false, isWritable: false },
    { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: ACL_GATE_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: gateThawExtraMetasPda(a.mint), isSigner: false, isWritable: false },
  ];
  for (const list of a.lists) {
    keys.push({ pubkey: list, isSigner: false, isWritable: false });
    keys.push({ pubkey: gateWalletEntryPda(list, a.owner), isSigner: false, isWritable: false });
  }
  return new TransactionInstruction({ programId: TOKEN_ACL_PROGRAM_ID, keys, data: toIxData(Uint8Array.of(9)) });
}

/**
 * What a client sends before a wallet's first gated-Fender deposit (or `unlock_fender`):
 * create the owner's Token-2022 Fender ATA (frozen by default) and thaw it through Token ACL.
 * About 38,000 CU for one list.
 */
export function fenderThawIxs(a: {
  payer: PublicKey;
  owner: PublicKey;
  fenderMint: PublicKey;
  lists: PublicKey[];
}): TransactionInstruction[] {
  const ata = getAssociatedTokenAddressSync(a.fenderMint, a.owner, true, TOKEN_2022_PROGRAM_ID);
  return [
    createAssociatedTokenAccountIdempotentInstruction(
      a.payer,
      ata,
      a.owner,
      a.fenderMint,
      TOKEN_2022_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID,
    ),
    aclThawPermissionlessIx({ payer: a.payer, mint: a.fenderMint, owner: a.owner, lists: a.lists, tokenAccount: ata }),
  ];
}

/** Token account state byte (offset 108): 0 uninitialized, 1 initialized, 2 frozen. */
export function tokenAccountState(data: Uint8Array): number | null {
  return data.length > 108 ? data[108]! : null;
}

/** True when a token account (either program) is frozen; `deposit` then fails with `ShareAccountFrozen`. */
export function isFrozenTokenAccount(data: Uint8Array): boolean {
  return tokenAccountState(data) === 2;
}
