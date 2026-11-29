// @bollard/sdk: shared client code for the Bollard program (see SPEC.md "SDK").
import * as poolMath from "./math";

export * from "./constants";
export * from "./pda";
export * from "./labels";
export * from "./program";
export * from "./config";
export * from "./report";

/** Mirrors the program's math exactly (floored division, accrual rules). */
export { poolMath };
export type {
  PoolNumbers,
  LineNumbers,
  PoolSnapshot,
  DrawCheck,
  DrawCheckKey,
  CrankAction,
  Preview,
} from "./math";
export { toPoolNumbers, toLineNumbers, PoolMathError } from "./math";

/**
 * bollard_v2 (`ARYXsv8s…cmv1`): every v2 helper lives under this namespace so nothing
 * above changes for the live v1 app. Also importable as "@bollard/sdk/v2".
 */
export * as v2 from "./v2";
export { PROGRAM_ID_V2, DEVNET_V2 } from "./v2";
