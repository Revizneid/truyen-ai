import { Suspense } from "react";
import { notFound } from "next/navigation";
import { StudioAuditWorkspace } from "@/components/studio/StudioAuditWorkspace";
import { listAuditRunsDb } from "@/lib/audit-repo";
import { loadStudioNovelWorkspaceData } from "@/lib/studio-server";

async function AuditContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const [data, initialRuns] = await Promise.all([
    loadStudioNovelWorkspaceData(decoded),
    listAuditRunsDb(decoded).catch(() => []),
  ]);
  if (!data) notFound();

  return (
    <StudioAuditWorkspace
      novelSlug={data.novel.slug}
      novelTitle={data.novel.title}
      latestChapter={data.novel.chapters.reduce((m, c) => Math.max(m, c.number), 0)}
      chaptersCount={data.novel.chapters.length}
      arcs={data.arcs}
      provider={data.pipeline?.provider ?? "gemini"}
      initialRuns={initialRuns}
      dbConnected={data.dbConnected}
    />
  );
}

export default function StudioAuditPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải công cụ Rà soát Logic...
        </div>
      }
    >
      <AuditContent params={params} />
    </Suspense>
  );
}

