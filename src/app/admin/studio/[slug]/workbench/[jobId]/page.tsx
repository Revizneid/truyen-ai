import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ChapterWorkbenchClient } from "@/components/studio/ChapterWorkbenchClient";
import { loadStudioWorkbenchData } from "@/lib/studio-server";

async function WorkbenchContent({
  params,
}: {
  params: Promise<{ slug: string; jobId: string }>;
}) {
  const { slug, jobId } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const parsedJobId = Number(jobId);

  const data = await loadStudioWorkbenchData(decodedSlug, parsedJobId);
  if (!data) {
    notFound();
  }

  return (
    <ChapterWorkbenchClient
      draft={data.draft}
      context={data.context}
      provider={data.provider}
      recentSummaries={data.recentSummaries}
    />
  );
}

export default function StudioWorkbenchPage({
  params,
}: {
  params: Promise<{ slug: string; jobId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-12 text-center text-xs text-muted">
          Đang tải Chapter Workbench...
        </div>
      }
    >
      <WorkbenchContent params={params} />
    </Suspense>
  );
}

