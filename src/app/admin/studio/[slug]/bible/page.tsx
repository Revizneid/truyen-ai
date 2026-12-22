import { Suspense } from "react";
import { notFound } from "next/navigation";
import { StudioBibleWorkspace } from "@/components/studio/StudioBibleWorkspace";
import { loadStudioNovelWorkspaceData } from "@/lib/studio-server";

async function BibleContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  const data = await loadStudioNovelWorkspaceData(decoded);
  if (!data) notFound();

  return (
    <StudioBibleWorkspace
      novelSlug={data.novel.slug}
      initialBible={data.bible}
      initialSummaries={data.summaries}
      initialBlueprints={data.blueprints}
      provider={data.pipeline?.provider ?? "gemini"}
      dbConnected={data.dbConnected}
    />
  );
}

export default function StudioBiblePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-center text-xs text-muted">
          Đang tải Story Bible & Trí nhớ...
        </div>
      }
    >
      <BibleContent params={params} />
    </Suspense>
  );
}

