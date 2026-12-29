import { Suspense } from "react";
import { notFound } from "next/navigation";
import { MangaStoryboardEditor } from "@/components/studio/MangaStoryboardEditor";
import { loadStudioMangaEpisodeData } from "@/lib/studio-server";

async function MangaEpisodeContent({
  params,
}: {
  params: Promise<{ slug: string; episodeId: string }>;
}) {
  const { slug, episodeId } = await params;
  const decoded = decodeURIComponent(slug);
  const id = Number(episodeId);
  const data = await loadStudioMangaEpisodeData(decoded, id);
  if (!data) notFound();

  return (
    <MangaStoryboardEditor
      novelSlug={data.novelSlug}
      novelTitle={data.novelTitle}
      initialEpisode={data.episode}
      initialPanels={data.panels}
      sourceChapters={data.sourceChapters}
      characterSheets={data.characterSheets}
      mangaConfig={data.mangaConfig}
      dbConnected={data.dbConnected}
    />
  );
}

export default function StudioMangaEpisodePage({
  params,
}: {
  params: Promise<{ slug: string; episodeId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-12 text-center text-xs text-muted">
          Đang tải Storyboard Editor...
        </div>
      }
    >
      <MangaEpisodeContent params={params} />
    </Suspense>
  );
}

