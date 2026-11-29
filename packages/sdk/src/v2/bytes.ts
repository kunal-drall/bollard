/**
 * Little-endian byte helpers for hand-encoded instructions (SAS, Token ACL, gate)
 * and hand-parsed accounts (Pyth PriceUpdateV2, SAS Attestation). Browser-safe:
 * no Node `Buffer` needed, no bigint literals (the web app targets ES2017).
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";

/** The `data` type `TransactionInstruction` takes (web3.js types it as Buffer). */
export type IxData = ConstructorParameters<typeof TransactionInstruction>[0]["data"];

const G = globalThis as unknown as { Buffer?: { from(u: Uint8Array): Uint8Array } };

/** Instruction data from bytes: a Buffer under Node, the Uint8Array in a browser. */
export function toIxData(bytes: Uint8Array): NonNullable<IxData> {
  return (G.Buffer ? G.Buffer.from(bytes) : bytes) as unknown as NonNullable<IxData>;
}

/** Growable little-endian writer. */
export class ByteWriter {
  private parts: number[] = [];

  u8(v: number): this {
    this.parts.push(v & 0xff);
    return this;
  }

  u16(v: number): this {
    return this.u8(v).u8(v >>> 8);
  }

  u32(v: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    return this.raw(b);
  }

  i64(v: bigint | number): this {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigInt64(0, BigInt(v), true);
    return this.raw(b);
  }

  u64(v: bigint | number): this {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(v), true);
    return this.raw(b);
  }

  raw(bytes: ArrayLike<number>): this {
    for (let i = 0; i < bytes.length; i++) this.parts.push(bytes[i]! & 0xff);
    return this;
  }

  pubkey(k: PublicKey): this {
    return this.raw(k.toBytes());
  }

  /** Borsh `Vec<u8>`: u32 length, then the bytes. */
  bytes(bytes: ArrayLike<number>): this {
    return this.u32(bytes.length).raw(bytes);
  }

  /** Borsh `String`: u32 byte length, then UTF-8. */
  string(s: string): this {
    return this.bytes(new TextEncoder().encode(s));
  }

  toBytes(): Uint8Array {
    return Uint8Array.from(this.parts);
  }

  toIxData(): NonNullable<IxData> {
    return toIxData(this.toBytes());
  }
}

/** Little-endian reads from account data (Buffer or Uint8Array). */
export function view(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

export function readU32(data: Uint8Array, at: number): number {
  return view(data).getUint32(at, true);
}

export function readI32(data: Uint8Array, at: number): number {
  return view(data).getInt32(at, true);
}

export function readI64(data: Uint8Array, at: number): bigint {
  return view(data).getBigInt64(at, true);
}

export function readU64(data: Uint8Array, at: number): bigint {
  return view(data).getBigUint64(at, true);
}

export function readPubkey(data: Uint8Array, at: number): PublicKey {
  return new PublicKey(data.subarray(at, at + 32));
}

export function bytesEqual(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
