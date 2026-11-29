/** Line states in on-chain enum order (`LineState` discriminants 0–6). */
export const LINE_STATES = [
  "approved",
  "active",
  "frozen",
  "called",
  "delinquent",
  "defaulted",
  "closed",
] as const;
export type LineStateKey = (typeof LINE_STATES)[number];

/** Freeze reasons in on-chain enum order (`FreezeReason` discriminants 0–3). */
export const FREEZE_REASONS = ["none", "staleData", "harbormaster", "council"] as const;
export type FreezeReasonKey = (typeof FREEZE_REASONS)[number];

/** PendingChange kinds in on-chain enum order. */
export const CHANGE_KINDS = ["raiseLimit", "restoreFactor"] as const;
export type ChangeKindKey = (typeof CHANGE_KINDS)[number];

/**
 * Anything that names an enum variant: the object Anchor decodes (`{ active: {} }`),
 * the variant key (`"active"`, `"Active"`), or the discriminant (`1`).
 */
export type EnumLike = string | number | Record<string, unknown>;

function variantKey<K extends string>(value: EnumLike, keys: readonly K[], what: string): K {
  if (typeof value === "number") {
    const k = keys[value];
    if (k !== undefined) return k;
  } else if (typeof value === "string") {
    const norm = value.charAt(0).toLowerCase() + value.slice(1);
    const k = keys.find((x) => x === norm || x.toLowerCase() === value.toLowerCase());
    if (k !== undefined) return k;
  } else if (value && typeof value === "object") {
    const first = Object.keys(value)[0];
    if (first !== undefined) return variantKey(first, keys, what);
  }
  throw new Error(`Unknown ${what}: ${JSON.stringify(value)}`);
}

export function lineStateKey(state: EnumLike): LineStateKey {
  return variantKey(state, LINE_STATES, "line state");
}

export function freezeReasonKey(reason: EnumLike): FreezeReasonKey {
  return variantKey(reason, FREEZE_REASONS, "freeze reason");
}

export function changeKindKey(kind: EnumLike): ChangeKindKey {
  return variantKey(kind, CHANGE_KINDS, "change kind");
}

const LINE_STATE_LABELS: Record<LineStateKey, string> = {
  approved: "Approved",
  active: "Active",
  frozen: "Frozen",
  called: "Called",
  delinquent: "Delinquent",
  defaulted: "Defaulted",
  closed: "Closed",
};

const FREEZE_REASON_LABELS: Record<FreezeReasonKey, string> = {
  none: "None",
  staleData: "Stale data",
  harbormaster: "Harbormaster",
  council: "Risk Council",
};

const CHANGE_KIND_LABELS: Record<ChangeKindKey, string> = {
  raiseLimit: "Raise limit",
  restoreFactor: "Restore available factor",
};

/** Display label for a line state ("Active", "Called", ...). */
export function lineStateLabel(state: EnumLike): string {
  return LINE_STATE_LABELS[lineStateKey(state)];
}

/** Display label for why a line is frozen ("Stale data", ...). */
export function freezeReasonLabel(reason: EnumLike): string {
  return FREEZE_REASON_LABELS[freezeReasonKey(reason)];
}

export function changeKindLabel(kind: EnumLike): string {
  return CHANGE_KIND_LABELS[changeKindKey(kind)];
}

/** `Defaulted` and `Closed` lines are finished: no draws, attestations or tightening. */
export function isClosedOut(state: EnumLike): boolean {
  const k = lineStateKey(state);
  return k === "defaulted" || k === "closed";
}

/** Encode a line label as the program stores it: UTF-8, zero padded to 32 bytes. */
export function encodeLabel(label: string): number[] {
  const bytes = new TextEncoder().encode(label);
  if (bytes.length > 32) throw new RangeError(`Label is ${bytes.length} bytes; max 32`);
  const out = new Array<number>(32).fill(0);
  bytes.forEach((b, i) => (out[i] = b));
  return out;
}

/** Decode a stored line label (trailing zero bytes removed). */
export function decodeLabel(bytes: ArrayLike<number>): string {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return new TextDecoder().decode(Uint8Array.from(Array.prototype.slice.call(bytes, 0, end)));
}
