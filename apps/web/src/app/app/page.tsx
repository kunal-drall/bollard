import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { OverviewView } from "@/components/app/views/overview";
import { OverviewViewV2 } from "@/components/app/v2/views/overview";
import { PoolRoute } from "@/components/app/v2/pool-route";

export const metadata: Metadata = { title: "Overview" };

export default function AppOverviewPage() {
  return (
    <Suspense fallback={<RouteFallback title="Pool" kind="overview" />}>
      <PoolRoute title="Pool" v1={<OverviewView />} v2={<OverviewViewV2 />} />
    </Suspense>
  );
}
