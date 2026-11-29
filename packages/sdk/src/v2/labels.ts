/**
 * v2 enum names and display labels. Line states and freeze reasons are the same
 * enums as v1 (re-exported from ../labels); v2 adds change kinds 2–16 and the
 * line application status.
 */
import type { EnumLike } from "../labels";

export {
  LINE_STATES,
  FREEZE_REASONS,
  lineStateKey,
  freezeReasonKey,
  lineStateLabel,
  freezeReasonLabel,
  isClosedOut,
  encodeLabel,
  decodeLabel,
  type LineStateKey,
  type FreezeReasonKey,
  type EnumLike,
} from "../labels";

/** `ChangeKind` in Borsh enum order (programs/bollard_v2/src/state.rs). */
export const CHANGE_KINDS_V2 = [
  "raiseLimit",
  "restoreFactor",
  "setMinCollateral",
  "setCallCollateral",
  "setMinEquity",
  "setMaturity",
  "setRate",
  "lowerHaircut",
  "raiseMaxShare",
  "enableAsset",
  "allowPar",
  "transferAuthority",
  "setGuardian",
  "setHarbormaster",
  "setCredential",
  "setLenderSchema",
  "setProfessionalSchema",
] as const;
export type ChangeKindV2 = (typeof CHANGE_KINDS_V2)[number];

/** Change kind index by name (the Borsh discriminant). */
export const CHANGE_KIND_V2: { [K in ChangeKindV2]: number } = Object.fromEntries(
  CHANGE_KINDS_V2.map((k, i) => [k, i]),
) as { [K in ChangeKindV2]: number };

/** What a change kind targets: a Line (0–6), a CollateralAsset (7–10) or the Pool (11–16, target = new key). */
export function changeTarget(kind: ChangeKindV2): "line" | "asset" | "pool" {
  const i = CHANGE_KIND_V2[kind];
  return i <= 6 ? "line" : i <= 10 ? "asset" : "pool";
}

/** Anchor's argument form of a change kind: `{ enableAsset: {} }`. */
export function changeKindArg(kind: ChangeKindV2): Record<string, Record<string, never>> {
  return { [kind]: {} };
}

export const APPLICATION_STATUSES = ["pending", "approved", "rejected"] as const;
export type ApplicationStatusKey = (typeof APPLICATION_STATUSES)[number];

function variantKey<K extends string>(value: EnumLike, keys: readonly K[], what: string): K {
  if (typeof value === "number") {
    const k = keys[value];
    if (k !== undefined) return k;
  } else if (typeof value === "string") {
    const k = keys.find((x) => x.toLowerCase() === value.toLowerCase());
    if (k !== undefined) return k;
  } else if (value && typeof value === "object") {
    const first = Object.keys(value)[0];
    if (first !== undefined) return variantKey(first, keys, what);
  }
  throw new Error(`Unknown ${what}: ${JSON.stringify(value)}`);
}

export function changeKindKeyV2(kind: EnumLike): ChangeKindV2 {
  return variantKey(kind, CHANGE_KINDS_V2, "change kind");
}

export function applicationStatusKey(status: EnumLike): ApplicationStatusKey {
  return variantKey(status, APPLICATION_STATUSES, "application status");
}

const CHANGE_KIND_LABELS_V2: Record<ChangeKindV2, string> = {
  raiseLimit: "Raise limit",
  restoreFactor: "Restore available factor",
  setMinCollateral: "Set minimum collateral ratio",
  setCallCollateral: "Set call collateral ratio",
  setMinEquity: "Set minimum equity",
  setMaturity: "Set maturity",
  setRate: "Set rate",
  lowerHaircut: "Lower haircut",
  raiseMaxShare: "Raise max share",
  enableAsset: "Enable collateral asset",
  allowPar: "Allow par pricing",
  transferAuthority: "Transfer Risk Council",
  setGuardian: "Set guardian",
  setHarbormaster: "Set Harbormaster",
  setCredential: "Set credential issuer",
  setLenderSchema: "Set lender schema",
  setProfessionalSchema: "Set professional schema",
};

export function changeKindLabelV2(kind: EnumLike): string {
  return CHANGE_KIND_LABELS_V2[changeKindKeyV2(kind)];
}

const APPLICATION_STATUS_LABELS: Record<ApplicationStatusKey, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

export function applicationStatusLabel(status: EnumLike): string {
  return APPLICATION_STATUS_LABELS[applicationStatusKey(status)];
}
