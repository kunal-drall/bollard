import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { LendView } from "@/components/app/views/lend";
import { LendViewV2 } from "@/components/app/v2/views/lend";
import { PoolRoute } from "@/components/app/v2/pool-route";

export const metadata: Metadata = { title: "Lend", description: "Deposit test USDC into Senior or Fender on Solana devnet." };

export default function LendPage() {
  return (
    <Suspense fallback={<RouteFallback title="Lend" kind="console" />}>
      <PoolRoute title="Lend" v1={<LendView />} v2={<LendViewV2 />} />
    </Suspense>
  );
}
