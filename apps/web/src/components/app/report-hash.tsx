"use client";

import Link from "next/link";
import { useAttestationTx } from "@/lib/app/attestation";
import type { LineView } from "@/lib/app/models";
import { shortHash } from "@/lib/app/format";
import { appPath } from "@/components/brand/links";
import { ExplorerLink } from "./primitives";

/**
 * The line's last report hash, linked to the attestation transaction on
 * Explorer (where the Memo with the report JSON is visible), with the hash check.
 */
export function ReportHash({ view, full }: { view: LineView; full?: boolean }) {
  const tx = useAttestationTx(view);
  if (!view.reportHash) return <span className="num text-[0.75rem] text-steel">None yet</span>;
  const text = full ? view.reportHash : shortHash(view.reportHash, 5);
  if (tx.data) {
    return (
      <span className="inline-flex min-w-0 flex-col gap-0.5">
        <ExplorerLink sig={tx.data.signature} className="text-[0.75rem] break-all">
          {text}
        </ExplorerLink>
        <span className={tx.data.verified ? "font-mono text-[0.6rem] uppercase tracking-[0.08em] text-ok" : "font-mono text-[0.6rem] uppercase tracking-[0.08em] text-breach"}>
          {tx.data.verified ? "Memo matches hash" : "Memo does not match"}
        </span>
      </span>
    );
  }
  if (tx.status === "loading") return <span className="num text-[0.75rem] break-all text-steel">{text}</span>;
  return (
    <Link href={appPath(`/lines/${view.id}`)} className="num text-[0.75rem] break-all text-rope-ink underline decoration-rope/30 underline-offset-[3px]">
      {text}
    </Link>
  );
}
