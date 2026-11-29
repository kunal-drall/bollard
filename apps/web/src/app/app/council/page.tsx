import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { CouncilView } from "@/components/app/views/council";

export const metadata: Metadata = { title: "Council", description: "Risk Council and Harbormaster actions on the Bollard devnet pool." };

export default function CouncilPage() {
  return (
    <Suspense fallback={<RouteFallback title="Council" kind="console" />}>
      <CouncilView />
    </Suspense>
  );
}
