import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { LookthroughView } from "@/components/app/views/lookthrough";

export const metadata: Metadata = { title: "Lookthrough", description: "Every Bollard credit line's live risk, read from Solana devnet." };

export default function LookthroughPage() {
  return (
    <Suspense fallback={<RouteFallback title="Lookthrough" kind="overview" />}>
      <LookthroughView />
    </Suspense>
  );
}
