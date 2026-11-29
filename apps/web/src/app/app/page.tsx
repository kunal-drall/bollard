import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { OverviewView } from "@/components/app/views/overview";

export const metadata: Metadata = { title: "Overview" };

export default function AppOverviewPage() {
  return (
    <Suspense fallback={<RouteFallback title="Pool" kind="overview" />}>
      <OverviewView />
    </Suspense>
  );
}
