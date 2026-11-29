import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { CouncilView } from "@/components/app/views/council";
import { CouncilViewV2 } from "@/components/app/v2/views/council";
import { PoolRoute } from "@/components/app/v2/pool-route";

export const metadata: Metadata = { title: "Council", description: "Risk Council and Harbormaster actions on the Bollard devnet pool." };

export default function CouncilPage() {
  return (
    <Suspense fallback={<RouteFallback title="Council" kind="console" />}>
      <PoolRoute title="Council" v1={<CouncilView />} v2={<CouncilViewV2 />} />
    </Suspense>
  );
}
