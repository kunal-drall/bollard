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
