import { Suspense } from "react";
import { notFound } from "next/navigation";
import { StudioPlanWorkspace } from "@/components/studio/StudioPlanWorkspace";
import { loadStudioNovelWorkspaceData } from "@/lib/studio-server";

async function PlanContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const data = await loadStudioNovelWorkspaceData(decoded);
  if (!data) notFound();

  return (
    <StudioPlanWorkspace
      novel={data.novel}
      genres={data.genres}
      plannedChapters={data.pipeline?.plannedChapters ?? 0}
      preferredProvider={data.pipeline?.provider ?? "gemini"}
      productionMode={data.pipeline?.productionMode ?? "economy"}
      initialBlueprints={data.blueprints}
      initialJobs={data.jobs}
      dbConnected={data.dbConnected}
    />
  );
}

export default function StudioPlanPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải kế hoạch Arc & Beat Sheet...
        </div>
      }
    >
      <PlanContent params={params} />
    </Suspense>
  );
}

