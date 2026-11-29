import { Suspense } from "react";
import type { Metadata } from "next";
import { LineDetailFallback, LineDetailView } from "@/components/app/views/line-detail";
import { LineDetailViewV2 } from "@/components/app/v2/views/line-detail";
import { PoolRoute } from "@/components/app/v2/pool-route";

export const metadata: Metadata = { title: "Line", description: "A Bollard credit line: parameters, covenant status and on-chain history." };

// The line id is only known at request time, so the client view reads it
// inside a Suspense boundary (required with cacheComponents).
export default function LinePage() {
  return (
    <Suspense fallback={<LineDetailFallback />}>
      <PoolRoute title="Line" v1={<LineDetailView />} v2={<LineDetailViewV2 />} />
    </Suspense>
  );
}
