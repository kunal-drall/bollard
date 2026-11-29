import { Skel } from "./primitives";

/** Loading shapes that match the real layouts, so nothing jumps when data lands. */
export function HeroSkeleton() {
  return (
    <div className="border border-seam bg-slab">
      <div className="grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4 p-6 lg:border-r lg:border-seam">
          <Skel w={90} h={10} />
          <Skel w="70%" h={48} />
          <Skel w="85%" h={12} />
          <div className="mt-2 flex flex-col gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skel key={i} w="100%" h={12} />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-4 border-t border-seam p-6 lg:border-t-0">
          <Skel w="100%" h={44} />
          <div className="grid grid-cols-2 gap-6">
            <Skel h={46} />
            <Skel h={46} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function CellsSkeleton({ n = 4 }: { n?: number }) {
  return (
    <div className="grid gap-px border border-seam bg-seam sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex flex-col gap-3 bg-slab p-4">
          <Skel w={80} h={10} />
          <Skel w="55%" h={24} />
          <Skel w="100%" h={8} />
        </div>
      ))}
    </div>
  );
}

export function RowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="border border-seam bg-slab">
      <div className="border-b border-seam px-4 py-3">
        <Skel w={120} h={12} />
      </div>
      <div className="divide-y divide-seam">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))] gap-4 px-4 py-4">
            <Skel h={14} />
            <Skel h={14} />
            <Skel h={14} />
            <Skel h={14} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <HeroSkeleton />
      <CellsSkeleton />
      <RowsSkeleton />
    </div>
  );
}

export function ConsoleSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="border border-seam bg-slab p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Skel w={160} h={22} />
          <Skel w={70} h={18} />
          <Skel w={180} h={22} />
        </div>
      </div>
      <CellsSkeleton />
      <div className="grid gap-6 lg:grid-cols-2">
        <RowsSkeleton rows={6} />
        <RowsSkeleton rows={3} />
      </div>
    </div>
  );
}

/**
 * Route-level fallback: the page frame with a loading plate. Used as the
 * Suspense fallback around each app view, so prerendering never blocks on
 * anything client-only.
 */
export function RouteFallback({ title, kind = "overview" }: { title: string; kind?: "overview" | "console" }) {
  return (
    <div className="mx-auto w-full max-w-[84rem] px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
      <div className="mb-8 border-b border-seam pb-6">
        <h1 className="display text-[clamp(2rem,4.6vw,3rem)] font-semibold text-ink">{title}</h1>
      </div>
      {kind === "overview" ? <OverviewSkeleton /> : <ConsoleSkeleton />}
    </div>
  );
}
