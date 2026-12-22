import { Suspense } from "react";
import { StudioMapClient } from "@/components/studio/StudioMapClient";
import type { StudioMapFilter } from "@/lib/studio-map";
import { loadStudioMapPageData } from "@/lib/studio-server";

const VALID_FILTERS = new Set<StudioMapFilter>([
  "all",
  "ongoing",
  "qa_pending",
  "completed",
]);

async function StudioMapContent({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const data = await loadStudioMapPageData();
  const rawFilter = (await searchParams).filter as StudioMapFilter | undefined;
  const initialFilter: StudioMapFilter =
    rawFilter && VALID_FILTERS.has(rawFilter) ? rawFilter : "all";

  return (
    <StudioMapClient
      cards={data.cards}
      nextActions={data.nextActions}
      totals={data.totals}
      genres={data.genres}
      dbConnected={data.dbConnected}
      initialFilter={initialFilter}
    />
  );
}

export default function StudioMapPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải bản đồ Studio...
        </div>
      }
    >
      <StudioMapContent searchParams={searchParams} />
    </Suspense>
  );
}

