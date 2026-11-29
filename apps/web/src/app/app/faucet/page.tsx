import { Suspense } from "react";
import type { Metadata } from "next";
import { RouteFallback } from "@/components/app/skeletons";
import { FaucetView } from "@/components/app/views/faucet";

export const metadata: Metadata = { title: "Test USDC", description: "Get Bollard's devnet test USDC and devnet SOL." };

export default function FaucetPage() {
  return (
    <Suspense fallback={<RouteFallback title="Test USDC" kind="console" />}>
      <FaucetView />
    </Suspense>
  );
}
