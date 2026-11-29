import { useMemo } from "react";
import { lineFigures, poolFigures, type LineFigures, type LineView, type PoolBundle } from "./models";
import { clusterNow } from "./store";

export interface LineRowData {
  view: LineView;
  fig: LineFigures;
}

/**
 * Pool figures accrued to cluster time. Recomputed when a fresh read lands
 * (every poll), not every second: accrual between polls is below a cent.
 */
export function usePoolFigures(pool: PoolBundle | undefined) {
  return useMemo(() => (pool ? poolFigures(pool, clusterNow()) : undefined), [pool]);
}

export function useLineRows(lines: LineView[] | undefined, pool: PoolBundle | undefined): LineRowData[] | undefined {
  return useMemo(() => {
    if (!lines || !pool) return undefined;
    const now = clusterNow();
    return lines.map((view) => ({ view, fig: lineFigures(view, pool, now) }));
  }, [lines, pool]);
}
