"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { StateChip } from "@/components/ui/state-chip";
import { useMarket, type Market } from "@/lib/app/hooks";
import { fmtUsdc, shortAddr } from "@/lib/app/format";
import { Page, PageHeader, ReadStamp } from "../page-frame";
import { ConnectPrompt, MarketGate, StatePlate } from "../states";
import { ConsoleSkeleton } from "../skeletons";
import { LineConsole } from "../line-console";
import { stateName } from "../lines-table";
import { Notice, cx } from "../primitives";
import type { LineView } from "@/lib/app/models";

export function BorrowView() {
  const market = useMarket();
  return (
    <Page>
      <PageHeader
        title="Borrow"
        aside={<ReadStamp updatedAt={market.linesState.updatedAt} stale={!!market.linesState.error} fetching={market.linesState.fetching} />}
      >
        The console for a desk&apos;s credit lines. A draw has to pass nine on-chain checks in order; each one is shown
        live, with the numbers it compares.
      </PageHeader>
      <MarketGate market={market} skeleton={<ConsoleSkeleton />}>
        {() => <BorrowBody market={market} />}
      </MarketGate>
    </Page>
  );
}

function BorrowBody({ market }: { market: Market }) {
  const pool = market.pool!;
  const { publicKey } = useWallet();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const lines = market.lines;
  // The previewed desk lives in the URL (?desk=<line id>) so it can be linked and shared.
  const deskParam = search.get("desk");
  const previewKey = deskParam !== null ? (lines?.find((l) => String(l.id) === deskParam)?.key ?? null) : null;
  const setPreviewKey = (key: string | null) => {
    const q = new URLSearchParams(search.toString());
    const line = key ? lines?.find((l) => l.key === key) : undefined;
    if (line) q.set("desk", String(line.id));
    else q.delete("desk");
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  if (!lines) {
    return market.linesState.status === "error" ? (
      <StatePlate tone="breach" title="Lines could not be read">
        <p>The devnet RPC refused the request. The page retries on its own.</p>
      </StatePlate>
    ) : (
      <ConsoleSkeleton />
    );
  }

  const mine = publicKey ? lines.filter((l) => l.borrower.equals(publicKey)) : [];
  if (mine.length) {
    return (
      <div className="flex flex-col gap-12">
        {mine.map((l) => (
          <LineConsole key={l.key} view={l} pool={pool} />
        ))}
      </div>
    );
  }

  const previewed = lines.find((l) => l.key === previewKey) ?? null;
  return (
    <div className="flex flex-col gap-8">
      {!publicKey ? (
        <ConnectPrompt title="Connect the desk's borrower wallet">
          <p>
            This console shows the lines whose borrower is the connected wallet. Without one, you can still open a demo
            desk below in read-only mode.
          </p>
        </ConnectPrompt>
      ) : (
        <StatePlate title="This wallet has no credit lines">
          <p>
            No line on this pool names <span className="num text-ink">{shortAddr(publicKey)}</span> as its borrower. The
            Risk Council opens lines for vetted desks; on devnet, the demo desks&apos; keys stay with the seed script.
          </p>
          <p>Open a demo desk below to see its console. Anyone can repay or post collateral for a line; drawing needs the borrower&apos;s key.</p>
        </StatePlate>
      )}

      {lines.length ? (
        <DeskPicker lines={lines} selected={previewKey} onSelect={setPreviewKey} />
      ) : (
        <p className="text-[0.88rem] text-steel">There are no lines on this pool yet.</p>
      )}

      {previewed ? (
        <div className="flex flex-col gap-4">
          <Notice tone="rope" title={`Previewing ${previewed.label}`}>
            Read-only for drawing and withdrawing: those need the desk&apos;s borrower key ({shortAddr(previewed.borrower)}). Repaying and
            posting collateral work from any wallet with test USDC.
          </Notice>
          <LineConsole view={previewed} pool={pool} readOnlyReason="Previewing a demo desk: only its borrower key can draw or withdraw." />
        </div>
      ) : null}
    </div>
  );
}

function DeskPicker({ lines, selected, onSelect }: { lines: LineView[]; selected: string | null; onSelect: (k: string | null) => void }) {
  return (
    <fieldset>
      <legend className="label mb-3">Preview a devnet demo desk</legend>
      <div className="grid gap-px border border-seam bg-seam sm:grid-cols-2 lg:grid-cols-3">
        {lines.map((l) => {
          const on = selected === l.key;
          return (
            <button
              key={l.key}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(on ? null : l.key)}
              className={cx(
                "flex flex-col items-start gap-2 bg-slab p-4 text-left transition-colors",
                on ? "shadow-[inset_0_0_0_2px_var(--rope)]" : "hover:bg-concrete/60",
              )}
            >
              <span className="flex w-full items-center justify-between gap-3">
                <span className="text-[1rem] font-medium">{l.label}</span>
                <StateChip state={stateName(l)} />
              </span>
              <span className="num text-[0.74rem] text-steel">
                SWL {fmtUsdc(l.numbers.limit, 0)}, drawn {fmtUsdc(l.numbers.principal, 0)}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
