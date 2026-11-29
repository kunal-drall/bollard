"use client";

import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { choiceFor, withPool, type PoolChoice } from "./pools";

/**
 * The pool chosen in the URL. `choice` is null when `?pool=` names a pool this
 * build does not know (for example a v2 pool before the v2 config lists it).
 * Call only under a Suspense boundary (it reads search params).
 */
export function usePoolChoice(): { requested: string | null; choice: PoolChoice | null; href: (path: string) => string } {
  const search = useSearchParams();
  const requested = search.get("pool");
  const choice = choiceFor(requested);
  const key = choice?.key ?? requested ?? "";
  const href = useCallback((path: string) => (key ? withPool(path, key) : path), [key]);
  return { requested, choice, href };
}
