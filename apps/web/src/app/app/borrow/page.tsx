import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { BorrowView } from "@/components/app/views/borrow";

export const metadata: Metadata = { title: "Borrow", description: "A desk's credit line console: limits, collateral, attestation and every draw check, live." };

export default function BorrowPage() {
  return (
    <Suspense fallback={<RouteFallback title="Borrow" kind="console" />}>
      <BorrowView />
    </Suspense>
  );
}
