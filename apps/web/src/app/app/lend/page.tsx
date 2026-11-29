import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { LendView } from "@/components/app/views/lend";

export const metadata: Metadata = { title: "Lend", description: "Deposit test USDC into Senior or Fender on Solana devnet." };

export default function LendPage() {
  return (
    <Suspense fallback={<RouteFallback title="Lend" kind="console" />}>
      <LendView />
    </Suspense>
  );
}
