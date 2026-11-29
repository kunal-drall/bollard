/**
 * Solana Attestation Service (SAS `22zoJMtd…4BdG`) helpers: PDAs, the four
 * instructions Bollard's demo issuer uses, and a parser that applies the same
 * checks `deposit` applies to a lender's attestation.
 *
 * Encodings follow solana-foundation/solana-attestation-service (checked at
 * commit 70491fe) and `programs/bollard_v2/tests/common/ext.rs`, which runs them
 * against the devnet binary.
 */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { ByteWriter, bytesEqual, readI64, readPubkey, readU32, toIxData } from "./bytes";
import { SAS_ATTESTATION_DISCRIMINATOR, SAS_PROGRAM_ID, TRANCHE, type Tranche } from "./constants";

const utf8 = (s: string) => new TextEncoder().encode(s);

/** SAS instruction discriminators (one byte). */
export const SAS_IX = {
  CreateCredential: 0,
  CreateSchema: 1,
  CreateAttestation: 6,
  CloseAttestation: 7,
} as const;

/** SAS schema layout type codes (subset). */
export const SAS_LAYOUT = { U8: 0, U64: 3, Bool: 10, String: 12 } as const;

/** Credential (issuer): `["credential", authority, name]`. Names are seeds, so at most 32 bytes. */
export function sasCredentialPda(authority: PublicKey, name: string): PublicKey {
  const n = utf8(name);
  if (n.length > 32) throw new RangeError(`SAS credential name is ${n.length} bytes; max 32`);
  return PublicKey.findProgramAddressSync([utf8("credential"), authority.toBytes(), n], SAS_PROGRAM_ID)[0];
}

/** Schema: `["schema", credential, name, version u8]` (version 1 for a new schema). */
export function sasSchemaPda(credential: PublicKey, name: string, version = 1): PublicKey {
  return PublicKey.findProgramAddressSync(
    [utf8("schema"), credential.toBytes(), utf8(name), Uint8Array.of(version)],
    SAS_PROGRAM_ID,
  )[0];
}

/**
 * Attestation: `["attestation", credential, schema, nonce]`. Bollard requires the nonce
 * to be the depositing wallet, so this is also what `deposit` takes as `attestation`.
 */
export function sasAttestationPda(credential: PublicKey, schema: PublicKey, nonce: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [utf8("attestation"), credential.toBytes(), schema.toBytes(), nonce.toBytes()],
    SAS_PROGRAM_ID,
  )[0];
}

/** SAS event authority (used by `CloseAttestation`). */
export function sasEventAuthorityPda(): PublicKey {
  return PublicKey.findProgramAddressSync([utf8("__event_authority")], SAS_PROGRAM_ID)[0];
}

/** `CreateCredential(name, signers)`: `authority` signs and owns the credential. */
export function sasCreateCredentialIx(a: {
  payer: PublicKey;
  authority: PublicKey;
  name: string;
  signers: PublicKey[];
}): TransactionInstruction {
  const credential = sasCredentialPda(a.authority, a.name);
  const w = new ByteWriter().u8(SAS_IX.CreateCredential).string(a.name).u32(a.signers.length);
  for (const s of a.signers) w.pubkey(s);
  return new TransactionInstruction({
    programId: SAS_PROGRAM_ID,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: credential, isSigner: false, isWritable: true },
      { pubkey: a.authority, isSigner: true, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: w.toIxData(),
  });
}

/** `CreateSchema(name, description, layout, field_names)` under `credential` (version 1). */
export function sasCreateSchemaIx(a: {
  payer: PublicKey;
  authority: PublicKey;
  credential: PublicKey;
  name: string;
  description: string;
  layout: number[];
  fieldNames: string[];
}): TransactionInstruction {
  const schema = sasSchemaPda(a.credential, a.name);
  const w = new ByteWriter()
    .u8(SAS_IX.CreateSchema)
    .string(a.name)
    .string(a.description)
    .bytes(a.layout)
    .u32(a.fieldNames.length);
  for (const f of a.fieldNames) w.string(f);
  return new TransactionInstruction({
    programId: SAS_PROGRAM_ID,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.authority, isSigner: true, isWritable: false },
      { pubkey: a.credential, isSigner: false, isWritable: false },
      { pubkey: schema, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: w.toIxData(),
  });
}

/**
 * `CreateAttestation(nonce, data, expiry)`. `signer` must be an authorized signer of the
 * credential; `nonce` is the subject wallet; `expiry` 0 means it never expires.
 */
export function sasCreateAttestationIx(a: {
  payer: PublicKey;
  signer: PublicKey;
  credential: PublicKey;
  schema: PublicKey;
  nonce: PublicKey;
  data: number[];
  expiry: number | bigint;
}): TransactionInstruction {
  const attestation = sasAttestationPda(a.credential, a.schema, a.nonce);
  const data = new ByteWriter().u8(SAS_IX.CreateAttestation).pubkey(a.nonce).bytes(a.data).i64(a.expiry).toIxData();
  return new TransactionInstruction({
    programId: SAS_PROGRAM_ID,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.signer, isSigner: true, isWritable: false },
      { pubkey: a.credential, isSigner: false, isWritable: false },
      { pubkey: a.schema, isSigner: false, isWritable: false },
      { pubkey: attestation, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

/** `CloseAttestation`: revoke (the account is deleted, so `deposit` fails its owner check). */
export function sasCloseAttestationIx(a: {
  payer: PublicKey;
  signer: PublicKey;
  credential: PublicKey;
  attestation: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: SAS_PROGRAM_ID,
    keys: [
      { pubkey: a.payer, isSigner: true, isWritable: true },
      { pubkey: a.signer, isSigner: true, isWritable: false },
      { pubkey: a.credential, isSigner: false, isWritable: false },
      { pubkey: a.attestation, isSigner: false, isWritable: true },
      { pubkey: sasEventAuthorityPda(), isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SAS_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: toIxData(Uint8Array.of(SAS_IX.CloseAttestation)),
  });
}

/** Decoded SAS Credential: `[0] disc 0, [1..33] authority, name, authorized_signers`. */
export interface SasCredential {
  authority: PublicKey;
  name: string;
  signers: PublicKey[];
}

export function parseSasCredential(data: Uint8Array): SasCredential | null {
  if (data.length < 41 || data[0] !== 0) return null;
  const authority = readPubkey(data, 1);
  const nameLen = readU32(data, 33);
  let at = 37 + nameLen;
  if (data.length < at + 4) return null;
  const name = new TextDecoder().decode(data.subarray(37, at));
  const n = readU32(data, at);
  at += 4;
  const signers: PublicKey[] = [];
  for (let i = 0; i < n && at + 32 <= data.length; i++, at += 32) signers.push(readPubkey(data, at));
  return { authority, name, signers };
}

/** Decoded SAS Attestation (`program/src/state/attestation.rs`). */
export interface SasAttestation {
  nonce: PublicKey;
  credential: PublicKey;
  schema: PublicKey;
  data: Uint8Array;
  signer: PublicKey;
  /** Unix seconds; 0 = never expires. */
  expiry: number;
  tokenAccount: PublicKey;
}

export function parseSasAttestation(data: Uint8Array): SasAttestation | null {
  if (data.length < 101 || data[0] !== SAS_ATTESTATION_DISCRIMINATOR) return null;
  const len = readU32(data, 97);
  const at = 101 + len;
  if (data.length < at + 32 + 8 + 32) return null;
  return {
    nonce: readPubkey(data, 1),
    credential: readPubkey(data, 33),
    schema: readPubkey(data, 65),
    data: data.subarray(101, at),
    signer: readPubkey(data, at),
    expiry: Number(readI64(data, at + 32)),
    tokenAccount: readPubkey(data, at + 40),
  };
}

/** The pool fields the credential check reads. */
export interface CredentialPoolLike {
  credential: PublicKey;
  lenderSchema: PublicKey;
  professionalSchema: PublicKey;
}

/** The schema a depositor into `tranche` must hold (default key = no check). */
export function schemaForTranche(pool: CredentialPoolLike, tranche: Tranche): PublicKey {
  return tranche === TRANCHE.FENDER ? pool.professionalSchema : pool.lenderSchema;
}

/** The attestation `deposit` needs for `lender` in `tranche`, or null when the tranche needs none. */
export function depositAttestation(pool: CredentialPoolLike, tranche: Tranche, lender: PublicKey): PublicKey | null {
  const schema = schemaForTranche(pool, tranche);
  if (schema.equals(PublicKey.default)) return null;
  return sasAttestationPda(pool.credential, schema, lender);
}

export type CredentialCheck = { ok: true } | { ok: false; error: "InvalidCredential" | "CredentialExpired" };

/**
 * Mirror of `credential::require_credential`: passes when the tranche needs no schema;
 * otherwise `account` (owner and data of the attestation PDA, or null if it does not
 * exist) must be the lender's unexpired attestation of the pool's credential and schema.
 */
export function checkCredential(
  pool: CredentialPoolLike,
  tranche: Tranche,
  lender: PublicKey,
  account: { address: PublicKey; owner: PublicKey; data: Uint8Array } | null,
  now: number,
): CredentialCheck {
  const schema = schemaForTranche(pool, tranche);
  if (schema.equals(PublicKey.default)) return { ok: true };
  if (!account || !account.owner.equals(SAS_PROGRAM_ID)) return { ok: false, error: "InvalidCredential" };
  if (!account.address.equals(sasAttestationPda(pool.credential, schema, lender))) {
    return { ok: false, error: "InvalidCredential" };
  }
  const a = parseSasAttestation(account.data);
  if (
    !a ||
    !bytesEqual(a.nonce.toBytes(), lender.toBytes()) ||
    !a.credential.equals(pool.credential) ||
    !a.schema.equals(schema)
  ) {
    return { ok: false, error: "InvalidCredential" };
  }
  if (a.expiry !== 0 && now >= a.expiry) return { ok: false, error: "CredentialExpired" };
  return { ok: true };
}
