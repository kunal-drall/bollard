import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { LookthroughView } from "@/components/app/views/lookthrough";
import { LookthroughViewV2 } from "@/components/app/v2/views/lookthrough";
import { PoolRoute } from "@/components/app/v2/pool-route";

export const metadata: Metadata = { title: "Lookthrough", description: "Every Bollard credit line's live risk, read from Solana devnet." };

export default function LookthroughPage() {
  return (
    <Suspense fallback={<RouteFallback title="Lookthrough" kind="overview" />}>
      <PoolRoute title="Lookthrough" v1={<LookthroughView />} v2={<LookthroughViewV2 />} />
    </Suspense>
  );
}
