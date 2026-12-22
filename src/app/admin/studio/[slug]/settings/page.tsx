import { Suspense } from "react";
import { notFound } from "next/navigation";
import { StudioSettingsWorkspace } from "@/components/studio/StudioSettingsWorkspace";
import {
  loadStudioNovelWorkspaceData,
  loadStudioQueueSchedule,
} from "@/lib/studio-server";

async function SettingsContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const [data, scheduleDays] = await Promise.all([
    loadStudioNovelWorkspaceData(decoded),
    loadStudioQueueSchedule(decoded),
  ]);
  if (!data) notFound();

  return (
    <StudioSettingsWorkspace
      novelSlug={data.novel.slug}
      initialPipeline={data.pipeline}
      initialScheduleDays={scheduleDays}
      dbConnected={data.dbConnected}
    />
  );
}

export default function StudioSettingsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải cài đặt Nhà máy...
        </div>
      }
    >
      <SettingsContent params={params} />
    </Suspense>
  );
}

