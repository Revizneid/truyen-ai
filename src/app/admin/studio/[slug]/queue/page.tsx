import { Suspense } from "react";
import { notFound } from "next/navigation";
import { StudioQueueWorkspace } from "@/components/studio/StudioQueueWorkspace";
import {
  loadStudioNovelWorkspaceData,
  loadStudioQueueSchedule,
} from "@/lib/studio-server";

async function QueueContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const [data, scheduleDays] = await Promise.all([
    loadStudioNovelWorkspaceData(decoded),
    loadStudioQueueSchedule(decoded),
  ]);
  if (!data) notFound();

  return (
    <StudioQueueWorkspace
      novel={data.novel}
      initialJobs={data.jobs}
      provider={data.pipeline?.provider ?? "gemini"}
      publishTimeLocal={data.pipeline?.publishTimeLocal ?? "20:00"}
      dbConnected={data.dbConnected}
      scheduleDays={scheduleDays}
    />
  );
}

export default function StudioQueuePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải hàng đợi sản xuất...
        </div>
      }
    >
      <QueueContent params={params} />
    </Suspense>
  );
}

