import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { BorrowView } from "@/components/app/views/borrow";
import { BorrowViewV2 } from "@/components/app/v2/views/borrow";
import { PoolRoute } from "@/components/app/v2/pool-route";

export const metadata: Metadata = { title: "Borrow", description: "A desk's credit line console: limits, collateral, attestation and every draw check, live." };

export default function BorrowPage() {
  return (
    <Suspense fallback={<RouteFallback title="Borrow" kind="console" />}>
      <PoolRoute title="Borrow" v1={<BorrowView />} v2={<BorrowViewV2 />} />
    </Suspense>
  );
}
