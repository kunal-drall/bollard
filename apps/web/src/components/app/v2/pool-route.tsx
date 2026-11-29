"use client";

import type { ReactNode } from "react";
import { PROGRAM_ID_STR, v2 } from "@bollard/sdk";
import { usePoolChoice } from "@/lib/app/v2/use-pool";
import { POOL_CHOICES } from "@/lib/app/v2/pools";
import { appPath } from "@/components/brand/links";
import { Page } from "../page-frame";
import { StatePlate } from "../states";
import { ExplorerLink, TextLink } from "../primitives";

/**
 * Renders the v1 view or the v2 view of a route for the pool in the URL. The v1
 * view is the unchanged v1 app, so the live demo pool keeps working as before.
 */
export function PoolRoute({ v1, v2: v2View, title }: { v1: ReactNode; v2: ReactNode; title: string }) {
  const { choice, requested } = usePoolChoice();
  if (!choice) {
    return (
      <Page>
        <h1 className="display mb-8 border-b border-seam pb-6 text-[clamp(2rem,4.6vw,3rem)] font-semibold">{title}</h1>
        <StatePlate
          title={`No pool called “${requested}” in this build`}
          action={<TextLink href={appPath("/")}>Open the default pool</TextLink>}
        >
          <p>
            The pools this app knows come from the SDK config. {POOL_CHOICES.length > 1 ? `It lists ${POOL_CHOICES.map((c) => c.key).join(", ")}.` : "Only the v1 demo pool is listed: the bollard_v2 pools appear once the v2 setup has run on devnet and its config is committed."}
          </p>
        </StatePlate>
      </Page>
    );
  }
  return <>{choice.version === 1 ? v1 : v2View}</>;
}

/** The footer's program link: v1 or bollard_v2, following the pool in the URL. */
export function FooterProgram({ fallback }: { fallback?: boolean }) {
  return fallback ? <ExplorerLink address={PROGRAM_ID_STR} /> : <LiveFooterProgram />;
}

function LiveFooterProgram() {
  const { choice } = usePoolChoice();
  if (choice?.version === 2) {
    return (
      <>
        <ExplorerLink address={v2.PROGRAM_ID_V2_STR} /> (bollard_v2)
      </>
    );
  }
  return <ExplorerLink address={PROGRAM_ID_STR} />;
}
