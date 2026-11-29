/**
 * Pyth `PriceUpdateV2` parsing, by hand like the program (`oracle.rs`), and the
 * exact checks `read_price` applies before an oracle-priced asset is valued.
 *
 * Layout (Anchor account owned by the Pyth receiver):
 * `[0..8]` discriminator, `[8..40]` write authority, `[40]` verification level
 * (Borsh enum: 0 = Partial { num_signatures: u8 }, 1 = Full), then the price
 * message: feed id [32], price i64, conf u64, exponent i32, publish_time i64,
 * prev_publish_time i64, ema_price i64, ema_conf u64, then posted_slot u64.
 */
import { PublicKey } from "@solana/web3.js";
import { bytesEqual, readI32, readI64, readPubkey, readU64 } from "./bytes";
import { BPS, PRICE_UPDATE_V2_DISCRIMINATOR, PYTH_RECEIVER_PROGRAM_ID, feedIdToHex } from "./constants";

const ZERO = BigInt(0);

export interface PriceUpdateV2 {
  writeAuthority: PublicKey;
  /** "full" (what the program requires) or "partial". */
  verification: "full" | "partial";
  feedId: Uint8Array;
  feedIdHex: string;
  /** Raw integer price; the price is `price × 10^expo`. */
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: number;
  prevPublishTime: number;
  emaPrice: bigint;
  emaConf: bigint;
  postedSlot: bigint;
}

/** Parse a `PriceUpdateV2` account's data (null if it is not one). Does not check the owner. */
export function parsePriceUpdateV2(data: Uint8Array): PriceUpdateV2 | null {
  if (data.length < 133 || !bytesEqual(data.subarray(0, 8), PRICE_UPDATE_V2_DISCRIMINATOR)) return null;
  const level = data[40];
  if (level !== 0 && level !== 1) return null;
  const at = level === 1 ? 41 : 42;
  // Price message (84 bytes) then posted_slot (8): 133 bytes in all for Full verification.
  if (data.length < at + 92) return null;
  const feedId = data.slice(at, at + 32);
  return {
    writeAuthority: readPubkey(data, 8),
    verification: level === 1 ? "full" : "partial",
    feedId,
    feedIdHex: feedIdToHex(feedId),
    price: readI64(data, at + 32),
    conf: readU64(data, at + 40),
    expo: readI32(data, at + 48),
    publishTime: Number(readI64(data, at + 52)),
    prevPublishTime: Number(readI64(data, at + 60)),
    emaPrice: readI64(data, at + 68),
    emaConf: readU64(data, at + 76),
    postedSlot: readU64(data, at + 84),
  };
}

/** A price the program accepted: `price × 10^expo` stable per whole asset token. */
export interface OraclePrice {
  price: bigint;
  expo: number;
  publishTime: number;
  conf: bigint;
}

export type PriceError = "InvalidPriceAccount" | "WrongPriceFeed" | "StalePrice" | "PriceConfidenceTooWide";
export type PriceCheck = ({ ok: true } & OraclePrice) | { ok: false; error: PriceError; update: PriceUpdateV2 | null };

/**
 * Mirror of `oracle::read_price`, in the program's order: owner = Pyth receiver,
 * discriminator and Full verification, feed id, price > 0, `now − publish_time ≤
 * max_price_age`, `conf × 10_000 ≤ price × max_conf_bps`. Any write authority is accepted.
 */
export function checkPrice(
  account: { owner: PublicKey; data: Uint8Array },
  feedId: ArrayLike<number>,
  pool: { maxPriceAge: number; maxConfBps: number },
  now: number,
): PriceCheck {
  if (!account.owner.equals(PYTH_RECEIVER_PROGRAM_ID)) return { ok: false, error: "InvalidPriceAccount", update: null };
  const u = parsePriceUpdateV2(account.data);
  if (!u || u.verification !== "full") return { ok: false, error: "InvalidPriceAccount", update: u };
  if (!bytesEqual(u.feedId, feedId)) return { ok: false, error: "WrongPriceFeed", update: u };
  if (u.price <= ZERO) return { ok: false, error: "InvalidPriceAccount", update: u };
  if (now - u.publishTime > pool.maxPriceAge) return { ok: false, error: "StalePrice", update: u };
  if (u.conf * BigInt(BPS) > u.price * BigInt(pool.maxConfBps)) {
    return { ok: false, error: "PriceConfidenceTooWide", update: u };
  }
  return { ok: true, price: u.price, expo: u.expo, publishTime: u.publishTime, conf: u.conf };
}

/** `price × 10^expo` as a float, for display only (never for checks). */
export function priceToNumber(p: { price: bigint; expo: number }): number {
  return Number(p.price) * Math.pow(10, p.expo);
}
